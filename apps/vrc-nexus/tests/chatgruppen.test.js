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
    x.api = uid => async (a, b = {}) => {
        b = copy(b);
        const of = u => Object.entries(x.devs).filter(([, d]) => d.uid === u);
        if (a === 'publish') {
            const id = E.deviceId(b.ik_sig), d = x.devs[id] = x.devs[id] || { uid, opks: [] };
            Object.assign(d, { ik_dh: b.ik_dh, ik_sig: b.ik_sig, spk: b.spk, protos: b.protos });
            for (const o of b.opks) if (!d.opks.some(y => y.id === o.id)) d.opks.push(o);
            return { device: id, opks: d.opks.length, protos: d.protos };
        }
        if (a === 'devices') return { devices: of(b.uid).map(([device, d]) => ({ device, ik_dh: d.ik_dh, ik_sig: d.ik_sig, spk: d.spk, protos: d.protos, created: 1 })) };
        if (a === 'bundles') return { bundles: of(b.uid).filter(([id]) => !(b.skip || []).includes(id)).map(([device, d]) => ({ device, ik_dh: d.ik_dh, ik_sig: d.ik_sig, spk: d.spk, opk: d.opks.shift() || null })) };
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
function client(x, uid) {
    const mem = {};
    const app = { db: { setting: (k, d) => (k in mem ? mem[k] : d), setSetting: (k, v) => { mem[k] = String(v); } }, account: { current: () => ({ token: 't', account: { vrc_id: uid } }) }, vrc: { friendList: () => [] }, tools: { host: { notify() {} } } };
    const c = new Chat(app, { encrypt: s => s, decrypt: s => s });
    c.noSignal = true; c.call = x.api(uid);
    c.dev = async () => (await c.device()).id;
    c.sync = async () => { c.helloAt = 0; c.ownAt = Date.now(); await c.poll(); };
    c.txt = u => (c.convs()[u] || []).filter(m => !m.sys).map(m => m.text);
    c.act = (act, input) => c.action(act, input || {});
    c.group = conv => c.groups()[conv.slice(2)];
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
    test('Chat-Gruppen: derselbe Signaturschlüssel wird nie für zwei Personen angenommen', async () => {
        const { a, b, c, conv, gid } = await trio();
        await a.send(conv, 'von A'); await c.sync(); await b.sync();
        const [key, peer] = Object.entries(c.group(conv).peers).find(([k]) => k.startsWith(A));
        await c.sendPayload(B, { t: 'gctl', op: 'key', id: 'k', at: Date.now(), gid, sid: key.split('|')[1], ck: peer.ck, idx: peer.idx, sigPub: peer.sigPub });
        await b.sync();
        assert.ok(!Object.keys(b.group(conv).peers).some(k => k.startsWith(C + '|') && b.group(conv).peers[k].sigPub === peer.sigPub));
    });
};
