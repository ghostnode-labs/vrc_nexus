'use strict';
/* GhostNode Live – Verbindungsart „toyweb“ (Browser ↔ Browser, Ghost18 E5): Anmeldung über die Webseite (Attrappe), senden nur an erlaubte Kennungen,
   nur an Browser mit Empfang, „from“ setzt der Dienst, keine Warteschlange, strikt getrennt von App-Verbindungen, Neu-Prüfung + /toyweb (stop/refresh/close). Nur 127.0.0.1. */
const assert = require('assert');
const http = require('http');

module.exports = test => {
    test('Ghost18 E5: Live-Dienst „toyweb“ – Rechte von der Webseite, keine Warteschlange, Trennung von der App, Stopp/Neu-Prüfen/Schließen', async () => {
        const { createLive, boxOf } = require('../../nexus-live/live.js');
        const SECRET = 'x'.repeat(40);
        const W = { a: 'a1'.repeat(32), b: 'b2'.repeat(32), c: 'c3'.repeat(32) };   // Browser-Kennungen (Webseiten-Konten)
        const site = {   // Attrappe des Prüfwegs der Webseite (g18live.php): Anmeldung → Kennung, Empfang, Ziele
            ['a'.repeat(64)]: { box: W.a, recv: true, to: [] },
            ['b'.repeat(64)]: { box: W.b, recv: true, to: [W.a] },
            ['c'.repeat(64)]: { box: W.c, recv: true, to: [] },
        };
        const APP = 'usr_' + 'd4'.repeat(4) + '-1111-2222-3333-444444444444';
        const L = createLive({ secret: SECRET,
            toywebAuth: async t => { const d = site[t]; if (!d) throw new Error('abgelehnt'); return JSON.parse(JSON.stringify(d)); },
            auth: async t => { if (t !== 'd'.repeat(64)) throw new Error('abgelehnt'); return { box: boxOf(APP), vrc_id: APP }; } });
        await new Promise(r => L.server.listen(0, '127.0.0.1', r));
        const port = L.server.address().port, url = 'ws://127.0.0.1:' + port + '/live/ws';
        const open = hello => new Promise((ok, bad) => {
            const ws = new WebSocket(url), got = [], waiters = [];
            const c = { ws, got, closed: null, next: (f, ms = 2000) => new Promise((y, n) => { const hit = got.find(f); if (hit) { got.splice(got.indexOf(hit), 1); return y(hit); } const to = setTimeout(() => n(new Error('Zeitüberschreitung: ' + JSON.stringify(got))), ms); waiters.push([f, m => { clearTimeout(to); y(m); }]); }),
                none: (f, ms = 300) => new Promise((y, n) => setTimeout(() => (got.find(f) ? n(new Error('unerwartet: ' + JSON.stringify(got.find(f)))) : y()), ms)) };
            ws.onmessage = ev => { const m = JSON.parse(ev.data); for (const w of waiters) if (w[0](m)) { waiters.splice(waiters.indexOf(w), 1); return w[1](m); } got.push(m); };
            ws.onclose = ev => { c.closed = ev.code; };
            ws.onerror = () => {};
            ws.onopen = () => { if (hello) ws.send(JSON.stringify(hello)); ok(c); };
            setTimeout(() => bad(new Error('keine Verbindung')), 3000);
        });
        const post = (path, body, hdr) => new Promise(res => {
            const r = http.request({ host: '127.0.0.1', port, path, method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, hdr || {}) }, x => { let b = ''; x.on('data', d => { b += d; }); x.on('end', () => res({ status: x.statusCode, body: b })); });
            r.end(JSON.stringify(body));
        });
        const until = async f => { for (let i = 0; i < 100 && !f(); i++) await new Promise(r => setTimeout(r, 20)); };
        const all = [];
        try {
            const a = await open({ t: 'hello', scope: 'toyweb', token: 'a'.repeat(64), recv: true });
            const b = await open({ t: 'hello', scope: 'toyweb', token: 'b'.repeat(64), recv: false });
            const c = await open({ t: 'hello', scope: 'toyweb', token: 'c'.repeat(64), recv: true });
            const app = await open({ t: 'hello', token: 'd'.repeat(64) });
            all.push(a, b, c, app);
            const ra = await a.next(m => m.t === 'ready');
            assert.strictEqual(ra.box, W.a); assert.strictEqual(ra.toyweb, true); assert.strictEqual(ra.recv, true);
            assert.strictEqual((await b.next(m => m.t === 'ready')).recv, false, 'nur steuern: kein Empfang');
            await c.next(m => m.t === 'ready'); await app.next(m => m.t === 'ready');

            // B → A erlaubt; „from“ gesetzt vom Dienst (mitgeschicktes verworfen)
            b.ws.send(JSON.stringify({ t: 'send', id: 1, to: W.a, msg: JSON.stringify({ v: 'g18r1', c: 'set', from: W.c }) }));
            const got = await a.next(m => m.t === 'msg');
            assert.strictEqual(got.from, W.b); assert.strictEqual(JSON.parse(got.msg).from, undefined, 'mitgeschicktes from verworfen');
            assert.strictEqual((await b.next(m => m.t === 'sent')).live, true);
            // B → C nicht freigegeben (auch nach Neu-Fragen nicht)
            b.ws.send(JSON.stringify({ t: 'send', id: 2, to: W.c, msg: '{"c":"set"}' }));
            assert.match((await b.next(m => m.t === 'error')).error, /Keine Freigabe/);
            await c.none(m => m.t === 'msg');
            // C → A ohne Freigabe; A an sich selbst; kein JSON-Objekt
            c.ws.send(JSON.stringify({ t: 'send', id: 3, to: W.a, msg: '{"c":"set"}' }));
            assert.match((await c.next(m => m.t === 'error')).error, /Keine Freigabe/);
            a.ws.send(JSON.stringify({ t: 'send', id: 4, to: W.a, msg: '{}' }));
            assert.match((await a.next(m => m.t === 'error')).error, /ungültig/);
            b.ws.send(JSON.stringify({ t: 'send', id: 5, to: W.a, msg: '[1]' }));
            assert.match((await b.next(m => m.t === 'error')).error, /JSON-Objekt/);

            // Trennung: App kann keine Browser-Kennung erreichen, Browser keine App; keine Warteschlange für Browser
            app.ws.send(JSON.stringify({ t: 'send', to: W.a, msg: '{"c":"set"}' }));
            await app.next(m => m.t === 'sent');
            await a.none(m => m.t === 'msg');
            site['b'.repeat(64)].to = [W.a, boxOf(APP)];
            await post('/live/toyweb', { box: W.b, ev: 'refresh' }, { 'X-GhostNode-Live': SECRET });   // Webseite: neue Freigabe → sofort neu prüfen
            await b.next(m => m.t === 'toyweb' && m.ev === 'refresh'); await new Promise(r => setTimeout(r, 50));
            b.ws.send(JSON.stringify({ t: 'send', id: 6, to: boxOf(APP), msg: '{"c":"set"}' }));
            assert.strictEqual((await b.next(m => m.t === 'sent' && m.id === 6)).live, false, 'App-Kennung ist für Browser nie erreichbar');
            await app.none(m => m.t === 'msg');
            a.ws.close(); await until(() => !L.webBoxes.has(W.a));
            const q0 = L.stats.queued;
            b.ws.send(JSON.stringify({ t: 'send', id: 7, to: W.a, msg: '{"c":"set"}' }));
            assert.strictEqual((await b.next(m => m.t === 'sent' && m.id === 7)).live, false);
            assert.strictEqual(L.stats.queued, q0, 'keine Warteschlange für Browser-Befehle');

            // Empfang nur mit Einwilligung der Webseite (recv:false) – auch wenn der Browser empfangen will
            site['c'.repeat(64)].recv = false;
            const c2 = await open({ t: 'hello', scope: 'toyweb', token: 'c'.repeat(64), recv: true }); all.push(c2);
            assert.strictEqual((await c2.next(m => m.t === 'ready')).recv, false);
            site['b'.repeat(64)].to = [W.c];
            await new Promise(r => setTimeout(r, 3100));   // unbekanntes Ziel: Ziel-Liste frühestens nach 3 s neu fragen
            b.ws.send(JSON.stringify({ t: 'send', id: 9, to: W.c, msg: '{"c":"set"}' }));
            await b.next(m => m.t === 'sent' && m.id === 9);
            await c2.none(m => m.t === 'msg');

            // Art der Verbindung fest; falsche Anmeldung
            c.ws.send(JSON.stringify({ t: 'hello', token: 'c'.repeat(64) }));
            await until(() => c.closed !== null); assert.strictEqual(c.closed, 4003);
            const x = await open({ t: 'hello', scope: 'toyweb', token: 'f'.repeat(64) }); all.push(x);
            assert.match((await x.next(m => m.t === 'error')).error, /abgelehnt/);

            // /toyweb: nur mit Schlüssel; stop → Ereignis; close → zu; refresh mit entzogener Anmeldung → Stopp + zu
            site['a'.repeat(64)] = { box: W.a, recv: true, to: [] };
            const a2 = await open({ t: 'hello', scope: 'toyweb', token: 'a'.repeat(64), recv: true }); all.push(a2);
            await a2.next(m => m.t === 'ready');
            assert.strictEqual((await post('/live/toyweb', { box: W.a, ev: 'stop' })).status, 403, 'ohne Schlüssel 403');
            assert.strictEqual((await post('/live/toyweb', { box: W.a, ev: 'x' }, { 'X-GhostNode-Live': SECRET })).status, 400);
            assert.strictEqual(JSON.parse((await post('/live/toyweb', { box: W.a, ev: 'stop' }, { 'X-GhostNode-Live': SECRET })).body).delivered, 1);
            await a2.next(m => m.t === 'toyweb' && m.ev === 'stop');
            delete site['a'.repeat(64)];
            await post('/live/toyweb', { box: W.a, ev: 'refresh' }, { 'X-GhostNode-Live': SECRET });
            await a2.next(m => m.t === 'toyweb' && m.ev === 'stop');
            await until(() => a2.closed !== null); assert.strictEqual(a2.closed, 4003, 'Anmeldung entzogen → Verbindung zu');
            const b2 = b; await post('/live/toyweb', { box: W.b, ev: 'close' }, { 'X-GhostNode-Live': SECRET });
            await until(() => b2.closed !== null); assert.strictEqual(b2.closed, 4003);
            // /notify erreicht nie Browser-Verbindungen
            site['c'.repeat(64)] = { box: W.c, recv: true, to: [] };
            const c3 = await open({ t: 'hello', scope: 'toyweb', token: 'c'.repeat(64), recv: true }); all.push(c3);
            await c3.next(m => m.t === 'ready');
            await post('/live/notify', { box: W.c, kind: 'chat' }, { 'X-GhostNode-Live': SECRET });
            await c3.none(m => m.t === 'notify');
            // Prüfung E5: höchstens 8 Browser-Verbindungen je Konto; die abgelehnte hinterlässt keinen leeren Eintrag
            site['e'.repeat(64)] = { box: 'e5'.repeat(32), recv: true, to: [] };
            const many = [];
            for (let i = 0; i < 8; i++) { const k = await open({ t: 'hello', scope: 'toyweb', token: 'e'.repeat(64), recv: true }); all.push(k); many.push(k); await k.next(m => m.t === 'ready'); }
            const ninth = await open({ t: 'hello', scope: 'toyweb', token: 'e'.repeat(64), recv: true }); all.push(ninth);
            assert.match((await ninth.next(m => m.t === 'error')).error, /Zu viele Verbindungen/);
            assert.strictEqual(L.webBoxes.get('e5'.repeat(32)).size, 8);
            for (const k of many) k.ws.close();
            await until(() => !L.webBoxes.has('e5'.repeat(32)));
            assert.ok(!L.webBoxes.has('e5'.repeat(32)), 'leerer Eintrag entfernt');
            const h = JSON.parse(await new Promise(res => http.get('http://127.0.0.1:' + port + '/live/health', r => { let d = ''; r.on('data', x => { d += x; }); r.on('end', () => res(d)); })));
            assert.ok(h.web >= 1 && h.ok);
        } finally { for (const c of all) { try { c.ws.close(); } catch (e) { /* zu */ } } L.server.close(); if (L.server.closeAllConnections) L.server.closeAllConnections(); }
    });
};
