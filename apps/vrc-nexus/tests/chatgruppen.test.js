// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
/* Private Gruppen (chat.js): alte und gleichzeitige Verwaltungs-Nachrichten, Wieder-Aufnahme, neues Gerät, fremder Signaturschlüssel.
 * Nur Mocks: Schein-Briefkasten im Speicher, Schlüssel nur für den Test erzeugt, keine Konten, kein Netz. */
const assert = require('assert');
const E = require('../backend/e2ee');
const { Chat } = require('../backend/chat');

const U = c => 'usr_' + c.repeat(8) + '-0000-4000-8000-000000000001';
const A = U('a'), B = U('b'), C = U('c');
const copy = x => JSON.parse(JSON.stringify(x));

function mailbox() {
    const x = { devs: {}, inbox: [], id: 1 };
    x.fail = null;   // (uid, aktion) → true = Netzfehler
    x.sent = [];
    x.noBundle = new Set();
    x.api = uid => async (a, b = {}) => {
        b = copy(b);
        if (x.fail && x.fail(uid, a)) throw Object.assign(new Error('Netz weg'), { net: true });
        if (a === 'send') x.sent.push(...b.msgs.map(m => Object.assign({ from: uid }, m)));
        const of = u => Object.entries(x.devs).filter(([, d]) => d.uid === u);
        if (a === 'publish') {
            const id = E.deviceId(b.ik_sig), d = x.devs[id] = x.devs[id] || { uid, opks: [] };
            Object.assign(d, { ik_dh: b.ik_dh, ik_sig: b.ik_sig, spk: b.spk, protos: b.protos });
            for (const o of b.opks) if (!d.opks.some(y => y.id === o.id)) d.opks.push(o);
            return { device: id, opks: d.opks.length, protos: d.protos };
        }
        if (a === 'devices') return { devices: of(b.uid).map(([device, d]) => ({ device, ik_dh: d.ik_dh, ik_sig: d.ik_sig, spk: d.spk, protos: d.protos, created: 1 })) };
        // x.noBundle: für diese Geräte gibt der Server kein Schlüssel-Paket (unbrauchbar)
        if (a === 'bundles') return { bundles: of(b.uid).filter(([id]) => !(b.skip || []).includes(id) && !x.noBundle.has(id)).map(([device, d]) => ({ device, ik_dh: d.ik_dh, ik_sig: d.ik_sig, spk: d.spk, opk: d.opks.shift() || null })) };
        if (a === 'send') { for (const m of b.msgs) x.inbox.push({ id: x.id++, to: m.dev, from: uid, from_dev: b.device, body: m.body, at: Math.floor(Date.now() / 1000) }); return { ok: b.msgs.length }; }
        if (a === 'fetch') return { msgs: copy(x.inbox.filter(m => m.to === b.device)), opks: x.devs[b.device].opks.length };
        if (a === 'ack') { x.inbox = x.inbox.filter(m => !(m.to === b.device && b.ids.includes(m.id))); return { ok: true }; }
        if (a === 'remove') { delete x.devs[b.device]; return { ok: true }; }
        return { items: [] };
    };
    /** die wartenden Zeilen eines Geräts zurückhalten → Funktion, die sie später zustellt */
    x.hold = id => { const held = x.inbox.filter(m => m.to === id); x.inbox = x.inbox.filter(m => m.to !== id); return () => x.inbox.push(...held); };
    return x;
}
function client(x, uid, mem = {}) {
    
    const app = { db: { setting: (k, d) => (k in mem ? mem[k] : d), setSetting: (k, v) => { mem[k] = String(v); } }, account: { current: () => ({ token: 't', account: { vrc_id: uid } }) }, vrc: { friendList: () => [] }, tools: { host: { notify() {} } } };
    const c = new Chat(app, { encrypt: s => s, decrypt: s => s });
    c.noSignal = true; c.call = x.api(uid);
    c.dev = async () => (await c.device()).id;
    c.sync = async () => { c.helloAt = 0; c.ownAt = Date.now(); await c.poll(); };
    c.txt = u => (c.convs()[u] || []).filter(m => !m.sys).map(m => m.text);
    c.act = (act, input) => c.action(act, input || {});
    c.group = conv => c.groups()[conv.slice(2)];
    c.mem = mem;
    return c;
}
async function trio() {
    const x = mailbox(), a = client(x, A), b = client(x, B), c = client(x, C);
    for (const y of [a, b, c]) await y.dev();
    const g = await a.act('chat_group_create', { name: 'G', members: B + ',' + C });
    await b.sync(); await c.sync();
    return { x, a, b, c, conv: g.uid, gid: g.uid.slice(2) };
}

module.exports = test => {
    test('Chat-Gruppen: eine zurückgehaltene alte Verwaltungs-Nachricht holt Entfernte nicht zurück', async () => {
        const { x, a, b, c, conv } = await trio();
        await a.act('chat_group_members', { uid: conv, name: 'Zwischenstand' });
        const later = x.hold(await b.dev());
        await a.act('chat_group_members', { uid: conv, remove: C });
        await b.sync(); await c.sync();
        later(); await b.sync();
        assert.deepStrictEqual(b.group(conv).members.sort(), [A, B].sort());
        assert.strictEqual(b.group(conv).name, 'Zwischenstand');
    });
    test('Chat-Gruppen: wieder aufgenommen ist wieder dabei (liest und schreibt), mit Hinweis', async () => {
        const { a, b, c, conv } = await trio();
        await a.act('chat_group_members', { uid: conv, remove: B }); await b.sync();
        assert.ok(b.group(conv).left);
        await a.act('chat_group_members', { uid: conv, add: B }); await b.sync();
        assert.ok(!b.group(conv).left);
        assert.ok(b.convs()[conv].some(m => m.sys && /wieder/.test(m.text)));
        await a.send(conv, 'zwei'); await b.sync(); await b.sync();
        assert.deepStrictEqual(b.txt(conv), ['zwei']);
        await b.send(conv, 'da'); await a.sync(); await a.sync();
        assert.ok(a.txt(conv).includes('da'));
        await c.sync();
    });
    test('Chat-Gruppen: Verwaltung ohne Merker (ältere Version) und Uhr in der Zukunft – nichts friert ein', async () => {
        const { a, b, conv, gid } = await trio();
        const old = (at, members, name) => a.sendPayload(B, { t: 'gctl', op: 'sync', id: 'x' + at, at, gid, name, admin: A, members });
        await old(Date.now() + 365 * 86400000, [A, B, C], 'Zukunft'); await b.sync();
        assert.ok(b.group(conv).at <= Date.now() + 5 * 60000 + 1000);
        await old(Date.now() + 6 * 60000, [A, B], 'später'); await b.sync();
        assert.deepStrictEqual([b.group(conv).name, b.group(conv).members.sort()], ['später', [A, B].sort()]);
        await old(Date.now() + 7 * 60000, [A, B, C], 'wieder'); await b.sync();
        assert.ok(b.group(conv).members.includes(C), 'ältere Versionen nehmen ohne Merker wieder auf');
    });
    test('Chat-Gruppen: selbst verlassen – eine noch unterwegs befindliche Umbenennung legt die Gruppe nicht wieder an', async () => {
        const { a, b, conv } = await trio();
        await b.act('chat_group_leave', { uid: conv });
        await a.act('chat_group_members', { uid: conv, name: 'neu' }); await b.sync();
        assert.strictEqual(b.group(conv), undefined);
        await a.sync();
        assert.ok(!a.group(conv).members.includes(B));
        await a.act('chat_group_members', { uid: conv, add: B }); await b.sync();
        assert.ok(b.group(conv), 'ausdrücklich wieder aufgenommen');
    });
    test('Chat-Gruppen: ein neu erkanntes Gerät löst neue Schlüssel aus und liest schon die nächste Nachricht', async () => {
        const { x, a, b, conv } = await trio();
        await a.send(conv, 'eins'); await b.sync();
        const sid = a.group(conv).my.sid, b2 = client(x, B), id2 = await b2.dev();
        await a.send(conv, 'zwei');
        assert.notStrictEqual(a.group(conv).my.sid, sid);
        assert.ok(x.inbox.filter(m => m.to === id2).length >= 2, 'neuer Schlüssel und die Nachricht');
    });
    test('Chat-Gruppen: derselbe Signaturschlüssel bei zwei Personen wird erkannt, nichts wird stillschweigend zugeordnet', async () => {
        const { a, b, c, conv, gid } = await trio();
        await a.send(conv, 'von A'); await c.sync(); await b.sync();
        const [key, peer] = Object.entries(c.group(conv).peers).find(([k]) => k.startsWith(A));
        await c.sendPayload(B, { t: 'gctl', op: 'key', id: 'k', at: Date.now(), gid, sid: key.split('|')[1], ck: peer.ck, idx: peer.idx, sigPub: peer.sigPub });
        await b.sync();
        const twins = Object.values(b.group(conv).peers).filter(x => x.sigPub === peer.sigPub);
        assert.strictEqual(twins.length, 2);
        assert.ok(twins.every(x => x.dup));
    });
    test('Chat-Gruppen: Entfernen bei Netzfehler wird vorgemerkt, übersteht einen Neustart und wird nachgeholt', async () => {
        const { x, a, b, c, conv, gid } = await trio();
        x.fail = (u, act) => u === A && act === 'devices';
        const r = await a.act('chat_group_members', { uid: conv, remove: C });
        assert.ok(/noch nicht allen/.test(r.msg), r.msg);
        assert.strictEqual(r.group.pending.length, 2);
        const again = client(x, A, a.mem);   // Neustart
        x.fail = null;
        await again.sync(); await b.sync(); await c.sync();
        assert.deepStrictEqual(b.group(conv).members.sort(), [A, B].sort());
        assert.ok(c.group(conv).left);
        assert.deepStrictEqual(again.gPending(gid), []);
        assert.strictEqual(again.groupOpen(conv).group.pending.length, 0);
    });
    test('Chat-Gruppen: der Ersteller schickt vor jedem neuen Schlüssel den Stand mit – eine verlorene Änderung kommt nach', async () => {
        const { x, a, b, c, conv } = await trio();
        await a.act('chat_group_members', { uid: conv, remove: C });
        x.hold(await b.dev());   // geht verloren
        await c.sync();
        await a.send(conv, 'nach dem Entfernen'); await b.sync(); await b.sync();
        assert.deepStrictEqual(b.group(conv).members.sort(), [A, B].sort());
        assert.deepStrictEqual(b.txt(conv), ['nach dem Entfernen']);
    });
    test('Chat-Gruppen: Verlassen überschreibt nichts, was während des Sendens dazukam', async () => {
        const { x, a, b, conv } = await trio();
        const other = (await a.act('chat_group_create', { name: 'Zweite', members: B })).uid;
        await b.sync();
        const call = b.call;
        b.call = async (act, body, as) => { if (act === 'send') { const g = b.groups(); g[other.slice(2)].name = 'inzwischen geändert'; b.saveGroups(g); } return call(act, body, as); };
        await b.act('chat_group_leave', { uid: conv });
        assert.ok(!b.group(conv));
        assert.strictEqual(b.group(other).name, 'inzwischen geändert');
        await a.sync();
        assert.ok(!a.group(conv).members.includes(B));
    });
    for (const [label, skew] of [['3 min nach', -180000], ['1 h nach', -3600000], ['1 h vor', 3600000]]) {
        test('Chat-Gruppen: Uhr des Austretenden geht ' + label + ' – Austritt kommt an, Wieder-Aufnahme klappt', async () => {
            const { x, a, b, c, conv } = await trio();
            const real = Date.now, late = async fn => { Date.now = () => real() + skew; try { return await fn(); } finally { Date.now = real; } };
            await a.act('chat_group_members', { uid: conv, remove: B }); await late(() => b.sync());
            await a.act('chat_group_members', { uid: conv, add: B }); await late(() => b.sync()); await c.sync();
            await a.act('chat_group_members', { uid: conv, name: 'alt' });
            const stale = x.hold(await b.dev());
            await late(() => b.act('chat_group_leave', { uid: conv })); await a.sync(); await c.sync();
            assert.ok(!a.group(conv).members.includes(B), 'A');
            assert.ok(!c.group(conv).members.includes(B), 'C');
            stale(); await late(() => b.sync());
            assert.ok(!b.group(conv), 'alte Verwaltung holt B zurück');
            await a.act('chat_group_members', { uid: conv, add: B }); await late(() => b.sync()); await c.sync();
            assert.ok(b.group(conv) && !b.group(conv).left, 'Wieder-Aufnahme kommt nicht an');
            assert.ok(c.group(conv).members.includes(B));
        });
    }
    test('Chat-Gruppen: fremder Umschlag unter eigenem Namen wird verworfen, auch wenn der Schlüssel zuerst kam', async () => {
        const { x, a, b, c, conv, gid } = await trio();
        await a.send(conv, 'eins'); await c.sync();
        const bDev = await b.dev(); await b.sync();
        const peer = Object.entries(c.group(conv).peers).find(([k]) => k.startsWith(A));
        const later = x.hold(bDev);
        await c.sendPayload(B, { t: 'gctl', id: 'k1', gid, op: 'key', sid: peer[0].split('|')[1], ck: peer[1].ck, idx: peer[1].idx, sigPub: peer[1].sigPub, at: Date.now() });
        await a.send(conv, 'das sagt A');
        const env = x.sent.filter(m => m.from === A && m.body.startsWith('{"g"')).pop().body;
        await b.sync(); later(); await b.sync();
        x.inbox = x.inbox.filter(m => m.to !== bDev);
        x.inbox.push({ id: x.id++, to: bDev, from: C, from_dev: await c.dev(), body: env, at: Math.floor(Date.now() / 1000) });
        await b.sync();
        assert.ok(!(b.convs()[conv] || []).some(m => m.from === C && m.text === 'das sagt A'));
    });
    test('Chat-Gruppen: Nachrichten ohne „by“ (ältere Version) unter doppeltem Schlüssel werden gekennzeichnet', async () => {
        const { x, a, b, c, conv, gid } = await trio();
        const send = a.groupSend.bind(a), by = JSON.stringify;
        JSON.stringify = (v, ...r) => { if (v && v.by === A && v.conv) { v = Object.assign({}, v); delete v.by; } return by(v, ...r); };
        try { await send(gid, { t: 'msg', id: 'alt1', text: 'ohne Absender', at: Date.now() }); } finally { JSON.stringify = by; }
        await b.sync(); await b.sync(); await c.sync(); await c.sync();
        const got = () => b.convs()[conv].find(m => m.id === 'alt1');
        assert.ok(got() && !got().unsure);
        const peer = Object.entries(c.group(conv).peers).find(([k]) => k.startsWith(A));
        await c.sendPayload(B, { t: 'gctl', id: 'k2', gid, op: 'key', sid: peer[0].split('|')[1], ck: peer[1].ck, idx: peer[1].idx, sigPub: peer[1].sigPub, at: Date.now() });
        await b.sync();
        assert.strictEqual(got().unsure, true);
    });
    test('Chat-Gruppen: Bearbeitung im selben Abruf wie der verspätete Schlüssel kommt an', async () => {
        const { x, a, b, conv } = await trio(), bDev = await b.dev();
        const sent = await a.send(conv, 'falsch'); await a.control(conv, { t: 'edit', ref: sent.id, text: 'richtig' });
        const mine = x.inbox.filter(m => m.to === bDev), grp = mine.filter(m => m.body.startsWith('{"g"')), rest = mine.filter(m => !m.body.startsWith('{"g"'));
        x.inbox = x.inbox.filter(m => m.to !== bDev).concat([grp[0]], rest, grp.slice(1));
        await b.sync(); await b.sync();
        assert.deepStrictEqual(b.txt(conv), ['richtig']);
    });
    test('Chat-Gruppen: unmögliche Kennung wird beim Anlegen genannt und aus Mitgliederlisten entfernt', async () => {
        const { a, b, conv, gid } = await trio(), BAD = 'usr_' + '-'.repeat(36);
        await assert.rejects(() => a.act('chat_group_create', { name: 'X', members: B + ' ' + BAD }), /keine VRChat-User-ID/);
        await assert.rejects(() => a.act('chat_group_members', { uid: conv, add: BAD }), /keine VRChat-User-ID/);
        await a.sendPayload(B, { t: 'gctl', id: 'bad1', op: 'sync', gid, name: 'G', admin: A, members: [A, B, BAD], at: Date.now() + 1000, gone: {}, back: {} });
        await b.sync();
        assert.ok(!b.group(conv).members.includes(BAD));
    });
    // ---- B1–B4 ----
    const skewed = async (ms, fn) => { const real = Date.now; Date.now = () => real() + ms; try { return await fn(); } finally { Date.now = real; } };
    const envelopes = (x, uid) => x.sent.filter(m => m.from === uid && m.body.startsWith('{"g"')).map(m => Object.assign(JSON.parse(m.body), { dev: m.dev }));
    for (const [label, when] of [['beim Stand', 'sync'], ['beim Schlüssel', 'key']]) {
        test('Chat-Gruppen: wird jemand während des Verteilens (' + label + ') entfernt, bekommt die Person den neuen Schlüssel nicht', async () => {
            const { x, a, b, c, conv, gid } = await trio();
            const sp = a.sendPayload.bind(a), late = [];
            let removed = false, hit = false, done;
            a.sendPayload = async (u, p, o) => {
                if (!hit && p.op === when && u === B) { hit = true; done = a.act('chat_group_members', { uid: conv, remove: C }).then(() => { removed = true; }); await done; }
                const r = await sp(u, p, o);
                if (removed && u === C && p.op === 'key') late.push(p.sid);
                return r;
            };
            await a.send(conv, 'nach dem Entfernen verschickt');
            assert.ok(removed);
            const env = envelopes(x, A).pop();
            assert.ok(!late.includes(env.s), 'C hat den Schlüssel der Nachricht bekommen');
            assert.ok(!envelopes(x, A).some(e => e.s === env.s && e.dev === Object.keys(x.devs).find(d => x.devs[d].uid === C)));
            await c.sync();
            assert.ok(!c.group(conv) || !(c.group(conv).peers || {})[A + '|' + env.s]);
            await b.sync(); await b.sync();
            assert.deepStrictEqual(b.txt(conv), ['nach dem Entfernen verschickt']);
        });
    }
    test('Chat-Gruppen: ändern sich die Mitglieder ständig, wird nach wenigen Versuchen abgebrochen – nichts Verschlüsseltes geht hinaus', async () => {
        const { x, a, conv, gid } = await trio();
        const es = a.ensureSender.bind(a);
        let n = 0;
        a.ensureSender = async id => { const r = await es(id); n++; const g = a.groups(); g[id].rotate = true; a.saveGroups(g); return r; };
        const before = envelopes(x, A).length;
        await assert.rejects(() => a.send(conv, 'x'), /gerade geändert/);
        assert.ok(n <= 4, String(n));
        assert.strictEqual(envelopes(x, A).length, before);
    });
    test('Chat-Gruppen: geht der Schlüssel wegen eines Netzfehlers nicht an alle, wird es genannt; nach der Pause holt die Person auf – ohne neuen Schlüssel', async () => {
        const { a, b, c, conv } = await trio();
        const sp = a.sendPayload.bind(a);
        let failed = 0;
        a.sendPayload = async (u, p, o) => { if (u === B && p.op === 'key' && !failed++) throw Object.assign(new Error('Netz'), { net: true }); return sp(u, p, o); };
        await a.send(conv, 'm0');
        assert.ok(a.convs()[conv].some(m => m.sys && /Nicht erreicht/.test(m.text)));
        const sid = a.group(conv).my.sid;
        await skewed(6000, () => a.send(conv, 'm1'));
        assert.strictEqual(a.group(conv).my.sid, sid);
        await b.sync(); await b.sync(); await c.sync(); await c.sync();
        assert.deepStrictEqual(b.txt(conv), ['m1']);
        assert.deepStrictEqual(c.txt(conv), ['m0', 'm1']);
    });
    test('Chat-Gruppen: ohne Gerät beim Gegenüber wird nicht ständig neu verteilt', async () => {
        const { x, a, conv } = await trio();
        for (const [d, v] of Object.entries(x.devs)) if (v.uid === C) delete x.devs[d];
        await a.send(conv, 'ohne C');
        assert.ok(!a.group(conv).rotate);
    });
    for (const [label, skew] of [['1 h vor', 3600000], ['4 min vor', 240000]]) {
        test('Chat-Gruppen: Uhr des Erstellers geht ' + label + ' – ein zurückgehaltener alter Stand holt Entfernte nicht zurück', async () => {
            const { x, a, b, conv } = await trio();
            const fast = fn => skewed(skew, fn), wait = () => new Promise(r => setTimeout(r, 20));
            await fast(() => a.act('chat_group_members', { uid: conv, name: 'Z' }));
            const later = x.hold(await b.dev());
            await fast(() => a.act('chat_group_members', { uid: conv, remove: C })); await b.sync(); await wait();
            await fast(() => a.act('chat_group_members', { uid: conv, name: 'ZZ' })); await b.sync(); await wait();
            later(); await b.sync();
            assert.deepStrictEqual(b.group(conv).members.sort(), [A, B].sort());
            assert.strictEqual(b.group(conv).name, 'ZZ');
        });
    }
    test('Chat-Gruppen: Uhr des Erstellers richtig gestellt – nichts friert ein, Alte bleiben alt', async () => {
        const { x, a, b, conv } = await trio();
        await skewed(3600000, () => a.act('chat_group_members', { uid: conv, name: 'alt' }));
        const later = x.hold(await b.dev());
        await a.act('chat_group_members', { uid: conv, remove: C }); await b.sync();
        await a.act('chat_group_members', { uid: conv, name: 'neu' }); await b.sync();
        later(); await b.sync();
        assert.deepStrictEqual(b.group(conv).members.sort(), [A, B].sort());
        assert.strictEqual(b.group(conv).name, 'neu');
        await a.act('chat_group_members', { uid: conv, add: C }); await b.sync();
        assert.ok(b.group(conv).members.includes(C));
    });
    test('Chat-Gruppen: alter Austritt (nie neu aufgenommen, Uhr 1 h vor) kommt nach der Wieder-Aufnahme an – sie gewinnt', async () => {
        const { x, a, b, c, conv } = await trio();
        await skewed(3600000, () => c.act('chat_group_leave', { uid: conv }));
        const later = x.hold(await b.dev());
        await a.sync();
        await a.act('chat_group_members', { uid: conv, add: C }); await b.sync(); await c.sync();
        later(); await b.sync();
        assert.ok(b.group(conv).members.includes(C));
        assert.ok(c.group(conv));
    });
    test('Chat-Gruppen: beim Wieder-Beitritt wird der noch nicht zugestellte eigene Austritt verworfen', async () => {
        const { x, a, b, c, conv, gid } = await trio();
        x.fail = (u, act) => u === C && act === 'devices';
        await c.act('chat_group_leave', { uid: conv });
        assert.ok(Object.keys(c.gNotes()).length);
        await a.act('chat_group_members', { uid: conv, remove: C });
        await a.act('chat_group_members', { uid: conv, add: C });
        x.fail = (u, act) => u === C && act === 'devices';
        await c.sync().catch(() => {});
        x.fail = null;
        assert.ok(c.group(conv));
        assert.ok(!Object.values(c.gNotes()).some(n => n.payload.op === 'leave'));
        c.noteAt && c.noteAt.clear();
        await c.sync(); await a.sync(); await b.sync();
        assert.ok(a.group(conv).members.includes(C) && b.group(conv).members.includes(C));
    });
    // ---- C1–C4 ----
    const MIN = 60000;
    const sidsOf = (x, uid) => new Set(envelopes(x, uid).map(e => e.s)).size;
    const hints = (c, conv) => (c.convs()[conv] || []).filter(m => m.sys && /Nicht erreicht/.test(m.text)).length;
    test('Chat-Gruppen: eine unmögliche Kennung in einer alten Gruppe wird übersprungen – kein neuer Schlüssel je Nachricht, kein Hinweis', async () => {
        const { x, a, b, conv, gid } = await trio();
        await a.send(conv, 'vor');
        const all = a.groups(); all[gid].members.push('usr_' + '-'.repeat(36)); all[gid].rotate = true; a.saveGroups(all);
        for (let i = 0; i < 8; i++) await a.send(conv, 'm' + i);
        assert.strictEqual(sidsOf(x, A), 2);
        assert.strictEqual(hints(a, conv), 0);
        await b.sync(); await b.sync();
        assert.strictEqual(b.txt(conv).length, 9);
    });
    test('Chat-Gruppen: scheitert jemand dauerhaft, gibt es EINEN Hinweis und nicht je Nachricht neue Schlüssel; später bekommt die Person den Schlüssel', async () => {
        const { x, a, b, c, conv } = await trio();
        const sp = a.sendPayload.bind(a);
        let down = true, tries = 0;
        a.sendPayload = async (u, p, o) => { if (down && u === C && p.op === 'key') { tries++; throw Object.assign(new Error('Zu viele Anfragen'), { status: 429 }); } return sp(u, p, o); };
        for (let i = 0; i < 8; i++) await a.send(conv, 'm' + i);
        assert.strictEqual(tries, 1);
        assert.strictEqual(sidsOf(x, A), 1);
        assert.strictEqual(hints(a, conv), 1);
        await b.sync(); await b.sync();
        assert.strictEqual(b.txt(conv).length, 8);
        down = false;
        await skewed(11 * MIN, () => a.send(conv, 'wieder'));
        await c.sync(); await c.sync();
        assert.ok(c.txt(conv).includes('wieder'));
        assert.strictEqual(Object.keys(a.gBad()).length, 0);
    });
    test('Chat-Gruppen: ein einzelnes unbrauchbares Gerät – nach dem Abstand bekommt es den Schlüssel, vorher ändert sich nichts', async () => {
        const { x, a, conv } = await trio();
        const c2 = client(x, C), dev = await c2.dev();
        x.noBundle.add(dev);
        const asked = [], call = a.call;
        a.call = async (act, body, as, last) => { if (act === 'bundles' && body.uid === C) asked.push(1); return call(act, body, as, last); };
        for (let i = 0; i < 6; i++) await a.send(conv, 'm' + i);
        assert.strictEqual(sidsOf(x, A), 1);
        assert.strictEqual(asked.length, 1, 'Paket-Abfragen vor Ablauf');
        assert.ok(a.gBad()[C + '|' + dev]);
        x.noBundle.clear();
        await skewed(11 * MIN, () => a.send(conv, 'repariert'));
        assert.ok(a.group(conv).my.got.includes(C + '|' + dev));
        assert.strictEqual(a.gBad()[C + '|' + dev], undefined);
    });
    test('Chat-Gruppen: höchstens 64 alte Schlüsselketten je Person', async () => {
        const { a, b, conv, gid } = await trio();
        await a.send(conv, 'x'); await b.sync();
        for (let i = 0; i < 70; i++) b.groupCtl(A, { t: 'gctl', op: 'key', gid, sid: i.toString(16).padStart(16, '0'), ck: Buffer.alloc(32, i).toString('base64'), idx: 0, sigPub: Buffer.alloc(32, i + 100).toString('base64') }, B, 'd');
        const chains = Object.keys(b.group(conv).peers).filter(k => k.startsWith(A + '|'));
        assert.strictEqual(chains.length, 64);
        assert.ok(chains.includes(A + '|' + (69).toString(16).padStart(16, '0')));
    });
    // Stände direkt anwenden: D = Gerät des Erstellers
    const sync = (who, gid, o) => who.groupCtl(A, Object.assign({ t: 'gctl', op: 'sync', gid, name: 'G', admin: A, members: [A, B, C] }, o), B, 'D');
    const G1 = 'aaaaaaaaaaaaaaaa';
    test('Chat-Gruppen: nach einem Stand der alten Version mit vorgehender Uhr gilt der richtige Stand der neuen Version', async () => {
        const b = client(mailbox(), B); await b.dev();
        sync(b, G1, { at: Date.now() + 86400000, members: [A, B] });
        sync(b, G1, { at: Date.now(), name: 'neu', gone: {}, back: {} });
        assert.strictEqual(b.groups()[G1].name, 'neu');
        assert.strictEqual(b.groups()[G1].members.length, 3);
    });
    test('Chat-Gruppen: zurückgespielte Sicherung am Gerät des Erstellers (gemerkter Stand in der Zukunft) – der neue gilt', async () => {
        const b = client(mailbox(), B); await b.dev();
        sync(b, G1, { at: Date.now() + 86400000, name: 'Zukunft', gone: {}, back: {} });
        sync(b, G1, { at: Date.now(), name: 'nachher', gone: {}, back: {} });
        assert.strictEqual(b.groups()[G1].name, 'nachher');
    });
    test('Chat-Gruppen: ein noch einmal zugestellter alter Stand hebt keine Entfernung auf', async () => {
        const b = client(mailbox(), B); await b.dev();
        const old = { at: Date.now() - 1000, gone: {}, back: {} };
        sync(b, G1, old);
        const at = Date.now() + 3600000;
        sync(b, G1, { at, members: [A, B], gone: { [C]: at }, back: {} });
        sync(b, G1, old);
        assert.deepStrictEqual(b.groups()[G1].members.sort(), [A, B].sort());
    });
    test('Chat-Gruppen: bei Ständen neuer Versionen wird keine Aufnahmezeit erfunden – der spätere Austritt wirkt', async () => {
        const b = client(mailbox(), B); await b.dev();
        sync(b, G1, { at: Date.now() - 1000, members: [A, B], gone: {}, back: {} });
        sync(b, G1, { at: Date.now(), gone: {}, back: {} });   // C kommt dazu, ohne genannte Aufnahmezeit
        assert.ok(!(b.groups()[G1].back || {})[C]);
        b.groupCtl(C, { t: 'gctl', op: 'leave', gid: G1, at: Date.now() - 500, v: 2, back: 0 }, B, 'x');
        assert.deepStrictEqual(b.groups()[G1].members.sort(), [A, B].sort());
    });
    // ---- D1–D4: vorübergehende Fehler, Abstände je Gerät ----
    const err503 = () => Object.assign(new Error('Fehler 503.'), { status: 503 });
    const own = (c, conv) => (c.convs()[conv] || []).filter(m => m.me && !m.sys);
    test('Chat-Gruppen: Webseite kurz gestört, danach normal – nichts wird als gesendet gezeigt, was niemand liest; nach der Pause kommt alles an', async () => {
        const { x, a, b, c, conv } = await trio();
        await a.send(conv, 'vorher'); await b.sync(); await c.sync();
        x.fail = u => u === A;
        await assert.rejects(() => a.send(conv, 'während'));
        x.fail = null;
        await skewed(6000, async () => { for (let i = 0; i < 3; i++) await a.send(conv, 'danach ' + i); });
        await b.sync(); await b.sync(); await c.sync(); await c.sync();
        const want = ['vorher', 'danach 0', 'danach 1', 'danach 2'];
        assert.deepStrictEqual(b.txt(conv), want);
        assert.deepStrictEqual(c.txt(conv), want);
        assert.ok(!own(a, conv).some(m => m.text === 'während'));
    });
    test('Chat-Gruppen: eine Abfrage scheitert einmal mit 503 – die Nachricht ist gekennzeichnet, nach 5 Sekunden liest die Person wieder', async () => {
        const { a, b, c, conv } = await trio();
        await a.send(conv, 'vorher'); await b.sync();
        const call = a.call;
        let n = 0;
        a.call = async (act, body, as, last) => { if (act === 'devices' && body.uid === B && !n++) throw err503(); return call(act, body, as, last); };
        await a.send(conv, 'm0'); await a.send(conv, 'm1');
        assert.deepStrictEqual(own(a, conv).slice(-2).map(m => m.missed), [[B], [B]], 'jede nicht zugestellte Nachricht gekennzeichnet');
        await skewed(6000, () => a.send(conv, 'm2'));
        assert.ok(!own(a, conv).pop().missed);
        await b.sync(); await b.sync(); await c.sync(); await c.sync();
        assert.deepStrictEqual(b.txt(conv), ['vorher', 'm2']);
        assert.deepStrictEqual(c.txt(conv), ['vorher', 'm0', 'm1', 'm2']);
        assert.strictEqual(Object.keys(a.gBad()).length, 0, 'Vorübergehendes wird nicht gemerkt');
    });
    test('Chat-Gruppen: bleibt niemand übrig, kommt ein Fehler und nichts steht als gesendet da', async () => {
        const { x, a, conv } = await trio();
        const sp = a.sendPayload.bind(a);
        a.sendPayload = async (u, p, o) => { if (p.op === 'key') throw err503(); return sp(u, p, o); };
        await assert.rejects(() => a.send(conv, 'ins Leere'), /kein Mitglied erreichbar/);
        assert.strictEqual(own(a, conv).length, 0);
        assert.strictEqual(envelopes(x, A).length, 0);
    });
    test('Chat-Gruppen: ein kaputtes Zweitgerät nimmt das gute nicht mit – auch nach einem Mitgliederwechsel; ein leiser Hinweis je Gerät', async () => {
        const { x, a, b, c, conv } = await trio(), D2 = client(x, U('d'));
        await D2.dev(); await a.send(conv, 'eins'); await c.sync();
        const c2 = client(x, C), dev = await c2.dev();
        x.noBundle.add(dev);
        await a.send(conv, 'zwei');
        await a.act('chat_group_members', { uid: conv, add: U('d') }); await D2.sync();
        for (let i = 0; i < 4; i++) await a.send(conv, 'nach Wechsel ' + i);
        for (let i = 0; i < 3; i++) { await c.sync(); await b.sync(); }
        assert.deepStrictEqual(c.txt(conv), ['eins', 'zwei', 'nach Wechsel 0', 'nach Wechsel 1', 'nach Wechsel 2', 'nach Wechsel 3']);
        assert.strictEqual(a.convs()[conv].filter(m => m.sys && /Ein Gerät von/.test(m.text)).length, 1);
        assert.ok(!own(a, conv).some(m => m.missed));
        x.noBundle.clear();
        await skewed(11 * MIN, () => a.send(conv, 'repariert'));
        assert.ok(a.group(conv).my.got.includes(C + '|' + dev));
    });
    test('Chat-Gruppen: nach dem Zurückspielen einer Sicherung wird der Ersteller gebeten, die Mitglieder zu prüfen', async () => {
        const { a, conv } = await trio();
        a.afterRestore(a.get(a.key('chat_dev'), null));
        assert.ok(a.convs()[conv].some(m => m.sys && m.kind === 'hint' && /prüfe die Mitglieder/.test(m.text)));
    });
    test('Chat-Gruppen (Schutz): nach dem Entfernen bekommt die Person auch beim Aufholen keinen Schlüssel', async () => {
        const { x, a, c, conv } = await trio(), cd = await c.dev();
        const sp = a.sendPayload.bind(a);
        let down = true;
        a.sendPayload = async (u, p, o) => { if (down && u === C && p.op === 'key') throw err503(); return sp(u, p, o); };
        await a.send(conv, 'm0');
        await a.act('chat_group_members', { uid: conv, remove: C });
        down = false;
        const n = x.sent.length;
        await skewed(60000, () => a.send(conv, 'ohne C'));
        assert.ok(!envelopes(x, A).some(e => e.dev === cd && x.sent.indexOf(e) >= n));
        assert.ok(!a.group(conv).my.got.some(k => k.startsWith(C + '|')));
    });
    for (const [label, make, want] of [
        ['vorübergehend', (a, dev) => { const call = a.call; a.call = async (act, body, as, last) => { if (act === 'bundles' && body.uid === A) throw Object.assign(new Error('x'), { status: 503 }); return call(act, body, as, last); }; }, /anderes Gerät von dir bekommt gerade keine/],
        ['ohne Schlüssel-Paket', (a, dev, x) => { x.noBundle.add(dev); }, /anderes Gerät von dir bekommt gerade keine/],
    ]) {
        test('Chat-Gruppen: fehlt dem eigenen zweiten Gerät der Schlüssel (' + label + '), steht EIN Hinweis mit richtigem Text da', async () => {
            const x = mailbox(), a = client(x, A), b = client(x, B);
            await a.dev(); await b.dev();
            const conv = (await a.act('chat_group_create', { name: 'G', members: B })).uid;
            await b.sync();
            const a2 = client(x, A), dev = await a2.dev();
            await a.ownDevices(); a.decide(A, dev, true);
            make(a, dev, x);
            for (let i = 0; i < 3; i++) await a.send(conv, 'm' + i);
            const hints2 = a.convs()[conv].filter(m => m.sys && want.test(m.text));
            assert.strictEqual(hints2.length, 1);
            assert.strictEqual(hints2[0].kind, 'hint');
            assert.ok(!a.convs()[conv].some(m => m.sys && /Ein Gerät von usr_aaaa|Nicht erreicht/.test(m.text)));
        });
    }
    test('Chat-Gruppen: die kurze Pause wächst bei wiederholtem Scheitern (5, 10, 20, 40, 60 s) und beginnt nach Erfolg wieder bei 5', async () => {
        const c = client(mailbox(), A), e = Object.assign(new Error('x'), { status: 503 }), waits = [];
        for (let i = 0; i < 6; i++) { c.gPause('k|d', e); waits.push(Math.round((c.gSoonMap().get('k|d').until - Date.now()) / 1000)); }
        assert.deepStrictEqual(waits, [5, 10, 20, 40, 60, 60]);
        c.gClear('k|d');
        c.gPause('k|d', e);
        assert.strictEqual(Math.round((c.gSoonMap().get('k|d').until - Date.now()) / 1000), 5);
        c.gPause('k|z', { status: 429, retryAfter: 30 });
        assert.strictEqual(Math.round((c.gSoonMap().get('k|z').until - Date.now()) / 1000), 30);
    });
    for (const fails of [1, 2]) {
        test('Chat-Gruppen: eigenes zweites Gerät, ' + fails + ' gescheiterte Paket-Abfrage(n) – es bekommt den Schlüssel wie ein fremdes und liest alles', async () => {
            const x = mailbox(), a = client(x, A), b = client(x, B);
            await a.dev(); await b.dev();
            const conv = (await a.act('chat_group_create', { name: 'G', members: B })).uid, gid = conv.slice(2);
            await b.sync(); await a.send(conv, 'eins');
            const a2 = client(x, A);
            await a2.dev(); await a.ownDevices(); a.decide(A, await a2.dev(), true); await a2.ownDevices(); a2.decide(A, await a.dev(), true);
            const call = a.call;
            let n = 0;
            a.call = async (act, body, as, last) => { if (act === 'bundles' && body.uid === A && n++ < fails) throw Object.assign(new Error('x'), { status: 503 }); return call(act, body, as, last); };
            for (let i = 0; i < 3; i++) await a.send(conv, 'm' + i);
            await skewed(7000, async () => { for (let i = 3; i < 6; i++) await a.send(conv, 'm' + i); });
            const g = a2.groups(); g[gid] = g[gid] || { id: gid, name: 'G', admin: A, members: [A, B], peers: {}, created: 1 }; a2.saveGroups(g);
            await a2.sync(); await a2.sync();
            assert.deepStrictEqual(a2.txt(conv), ['m0', 'm1', 'm2', 'm3', 'm4', 'm5']);
        });
    }
    test('Chat-Gruppen: fremdes Gerät ohne Schlüssel-Paket – kein „entscheide“, sondern „kein erreichbares Gerät“', async () => {
        const x = mailbox(), a = client(x, A), b = client(x, B), c = client(x, C);
        for (const y of [a, b, c]) await y.dev();
        x.noBundle.add(await c.dev());
        const conv = (await a.act('chat_group_create', { name: 'G', members: B + ',' + C })).uid;
        await b.sync(); await a.send(conv, 'm0'); await a.send(conv, 'm1');
        const sys = a.convs()[conv].filter(m => m.sys).map(m => m.text);
        assert.ok(!sys.some(t => /entscheide/.test(t)), sys.join(' | '));
        const hint = a.convs()[conv].filter(m => m.sys && m.tpl);
        assert.ok(hint.length >= 1 && hint.every(m => m.kind === 'hint' && /kein erreichbares Gerät/.test(m.text) && m.name && m.tpl.includes('{name}')));
    });
    test('Melden: Community-Beiträge bieten „Verdacht auf Minderjährige“ mit Kennung minor; die App reicht sie durch', async () => {
        const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'renderer', 'js', 'nexus-encreport.js'), 'utf8');
        let asked;
        const win = { t: s => s, NexusUI: { esc: s => s, ask: async (m, o) => { asked = o; return { text: 'Notiz', choice: 'minor' }; }, notice: async m => m } };
        new Function('window', src)(win);
        assert.deepStrictEqual(await win.NexusReport.ask('?'), { reason: 'Verdacht auf Minderjährige: Notiz', category: 'minor' });
        assert.ok(asked.choice.options.some(o => o[0] === 'minor' && o[1] === 'Verdacht auf Minderjährige'));
        assert.strictEqual(await win.NexusReport.done('minor'), 'Bitte nichts herunterladen oder weiterschicken.');
        assert.strictEqual(win.NexusReport.done(''), undefined);
        const { Community } = require('../backend/community'), sent = [];
        const C2 = new Community({ nsfw: { access: () => ({ unlocked: false }) } });
        C2.call = async (act, body) => { sent.push([act, body]); return { msg: 'ok' }; };
        await C2.action('comm_report', { id: '5', reason: 'Verdacht auf Minderjährige', category: 'minor' });
        assert.deepStrictEqual(sent, [['report', { id: 5, reason: 'Verdacht auf Minderjährige', category: 'minor' }]]);
        const ui = require('fs').readFileSync(require('path').join(__dirname, '..', 'renderer', 'js', 'nexus-community.js'), 'utf8');
        assert.ok(/NexusReport\.ask\(T\('Warum meldest du diesen Beitrag\?'\)\)/.test(ui) && /api\('comm_report', \{[^}]*category: r\.category/.test(ui));
    });
};
