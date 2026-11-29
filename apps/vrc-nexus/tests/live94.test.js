'use strict';
/* 9.4: GhostNode Live (apps/nexus-live) – Absender setzt der Dienst, Grenzen je Konto/Verbindung, alte Webseite = nur empfangen. Nur 127.0.0.1. */
const assert = require('assert');

module.exports = test => {
    test('9.4: Live-Dienst – „from“ aus dem geprüften Konto (mitgeschicktes verworfen), nur JSON-Objekte, ohne bekannte ID nur Empfang, Grenzen für Anmeldungen/Verbindungen/Nachrichten', async () => {
        const { createLive, boxOf } = require('../../nexus-live/live.js');
        const A = 'usr_' + 'a1'.repeat(4) + '-1111-2222-3333-444444444444', B = 'usr_' + 'b2'.repeat(4) + '-1111-2222-3333-444444444444';
        const tokens = { ['a'.repeat(64)]: A, ['b'.repeat(64)]: B, ['0'.repeat(64)]: 'old' };
        const L = createLive({ secret: 'x'.repeat(40), auth: async t => { const u = tokens[t]; if (!u) throw new Error('abgelehnt'); return u === 'old' ? boxOf('usr_' + 'c3'.repeat(4) + '-1111-2222-3333-444444444444') : { box: boxOf(u), vrc_id: u }; } });
        await new Promise(r => L.server.listen(0, '127.0.0.1', r));
        const url = 'ws://127.0.0.1:' + L.server.address().port + '/live/ws';
        const open = token => new Promise((ok, bad) => {
            const ws = new WebSocket(url), got = [], waiters = [];
            const c = { ws, got, closed: null, next: (f, ms = 2000) => new Promise((y, n) => { const hit = got.find(f); if (hit) return y(hit); const to = setTimeout(() => n(new Error('Zeitüberschreitung: ' + JSON.stringify(got))), ms); waiters.push([f, m => { clearTimeout(to); y(m); }]); }) };
            ws.onmessage = ev => { const m = JSON.parse(ev.data); got.push(m); for (const w of waiters.splice(0)) { if (w[0](m)) w[1](m); else waiters.push(w); } };
            ws.onclose = ev => { c.closed = ev.code; };
            ws.onerror = () => {};
            ws.onopen = () => { if (token) ws.send(JSON.stringify({ t: 'hello', token })); ok(c); };
            setTimeout(() => bad(new Error('keine Verbindung')), 3000);
        });
        const all = [];
        try {
            const a = await open('a'.repeat(64)), b = await open('b'.repeat(64)); all.push(a, b);
            assert.strictEqual((await a.next(m => m.t === 'ready')).send, true);
            await b.next(m => m.t === 'ready');
            // B schickt mit gefälschtem from = A → kommt bei A als von B an
            b.ws.send(JSON.stringify({ t: 'send', to: boxOf(A), msg: JSON.stringify({ v: 1, from: A, to: A, c: 'stop' }) }));
            const got = await a.next(m => m.t === 'msg');
            assert.strictEqual(got.from, B); assert.strictEqual(JSON.parse(got.msg).from, B, 'Dienst setzt den Absender');
            b.ws.send(JSON.stringify({ t: 'send', to: boxOf(A), msg: '[1,2]' }));
            assert.match((await b.next(m => m.t === 'error')).error, /JSON-Objekt/);
            // alte Webseite ohne VRChat-ID → nur empfangen
            const o = await open('0'.repeat(64)); all.push(o);
            assert.strictEqual((await o.next(m => m.t === 'ready')).send, false);
            o.ws.send(JSON.stringify({ t: 'send', to: boxOf(A), msg: '{"c":"stop"}' }));
            assert.match((await o.next(m => m.t === 'error')).error, /nicht prüfbar/);
            // Nachrichten je Konto begrenzt (auch über mehrere Verbindungen)
            for (let i = 0; i < 45; i++) b.ws.send(JSON.stringify({ t: 'send', to: boxOf(A), msg: '{"c":"ping"}' }));
            await b.next(m => m.t === 'error' && /Zu viele/.test(m.error), 3000);
            // höchstens 8 Verbindungen je Konto
            const more = []; for (let i = 0; i < 8; i++) more.push(await open('a'.repeat(64)));
            all.push(...more);
            const res = await Promise.all(more.map(c => c.next(m => m.t === 'ready' || m.t === 'error')));
            assert.ok(res.filter(m => m.t === 'error' && /Zu viele Verbindungen/.test(m.error)).length >= 1, JSON.stringify(res));
            // Anmelden höchstens 6×/min je Verbindung
            const h = await open(''); all.push(h);
            for (let i = 0; i < 7; i++) h.ws.send(JSON.stringify({ t: 'hello', token: 'b'.repeat(64) }));
            for (let i = 0; i < 50 && h.closed === null; i++) await new Promise(r => setTimeout(r, 20));
            assert.strictEqual(h.closed, 4029, 'zu viele Anmeldungen → Verbindung zu');
        } finally { for (const c of all) { try { c.ws.close(); } catch (e) { /* zu */ } } L.server.close(); if (L.server.closeAllConnections) L.server.closeAllConnections(); }
    });
};
