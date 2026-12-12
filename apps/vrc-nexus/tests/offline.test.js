'use strict';
/* 9.2 Android 2.0 – Offline-Modus (backend/offline.js) und Push über GhostNode Live (backend/livepush.js + apps/nexus-live).
 * Nur Mocks: VRChat = nachgebautes fetch, Live-Dienst lokal auf 127.0.0.1 mit nachgebauter Anmeldung. Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openDatabase } = require('../backend/db');

const ME = 'usr_' + 'a'.repeat(8) + '-1111-2222-3333-444444444444';
const W1 = 'wrld_' + '1'.repeat(8) + '-1111-2222-3333-444444444444';
const A1 = 'avtr_' + '2'.repeat(8) + '-1111-2222-3333-444444444444';
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** VRChat-Attrappe: down = true → wie ohne Netz (fetch wirft) */
function fakeVrc() {
    const st = { down: false, calls: [] };
    const json = (o, code = 200) => new Response(JSON.stringify(o), { status: code, headers: { 'Content-Type': 'application/json' } });
    st.fetch = async (url, init) => {
        const u = new URL(String(url));
        if (!u.pathname.startsWith('/api/1')) return st.orig(url, init);
        st.calls.push(u.pathname);
        if (st.down) { const e = new TypeError('fetch failed'); e.cause = { code: 'ENOTFOUND' }; throw e; }
        const p = u.pathname.slice(6);
        if (p === '/auth/user') return json({ id: ME, displayName: 'Ich', friends: [], onlineFriends: [], activeFriends: [], offlineFriends: [] });
        if (p === '/auth/user/friends') return json([]);
        if (p.startsWith('/worlds/')) return json({ id: decodeURIComponent(p.slice(8)), name: 'Testwelt ' + st.calls.length, authorName: 'X', capacity: 16 });
        if (p.startsWith('/avatars/')) return json({ id: decodeURIComponent(p.slice(9)), name: 'Ava', authorName: 'Y' });
        if (p.startsWith('/favorite') || p.startsWith('/calendar') || p.startsWith('/users/')) return json([]);
        return json({ error: { message: 'unbekannt ' + p } }, 404);
    };
    return st;
}

module.exports = test => {
    test('9.2: Offline-Modus – gespeicherte Antworten ohne Netz, Banner-Status, Abgleich beim nächsten Start, nichts gelöscht, je Konto getrennt', async () => {
        const { NexusApp } = require('../backend/app');
        const vr = fakeVrc(); vr.orig = globalThis.fetch; globalThis.fetch = vr.fetch;
        process.env.NEXUS_API_BASE = 'http://vrchat.invalid/api/1';
        const mk = async (opts, db) => { db = db || await openDatabase(null); const a = new NexusApp(Object.assign({ db, crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-off-')) } }, opts)); a.game.osc.stopListen(); return a; };
        const app = await mk({ offline: true });
        const desk = await mk({});
        try {
            app.vrc.saveAccount({ id: ME, displayName: 'Ich' }, { auth: 'x' });
            desk.vrc.saveAccount({ id: ME, displayName: 'Ich' }, { auth: 'x' });
            // online: Antwort wird gemerkt
            const w = await app.post({ act: 'world', id: W1 }, {});
            assert.ok(w.world && /^Testwelt/.test(w.world.name) && !w.offline);
            assert.strictEqual(app.offline.status().cached, 1);
            assert.strictEqual(app.offline.status().offline, false);
            // ohne Netz: gespeicherte Antwort mit Kennzeichen, Status „offline“ und „Abgleich offen“
            vr.down = true;
            const w2 = await app.post({ act: 'world', id: W1 }, {});
            assert.strictEqual(w2.offline, true); assert.ok(w2.cached_at > 0); assert.strictEqual(w2.world.name, w.world.name);
            let st = await app.post({ act: 'offline_status' }, {});
            assert.ok(st.enabled && st.offline && st.pending && st.since > 0, 'Banner-Status: offline');
            await assert.rejects(app.post({ act: 'avatar', id: A1 }, {}), /nicht erreichbar/, 'nie gesehen → klare Meldung statt leerer Seite');
            await assert.rejects(app.post({ act: 'status', status: 'busy' }, {}), /nicht erreichbar/, 'Schreiben wird nicht gesammelt');
            const s = await app.post({ act: 'state', refresh: '1', force: '1' }, {});
            assert.ok(Array.isArray(s.friends) && /nicht erreichbar/.test(s.error), 'Freundesliste kommt aus der Datenbank');
            const n = await app.post({ act: 'notifications' }, {});
            assert.strictEqual(n.offline, true, 'Benachrichtigungen: gespeicherte Liste');
            // Abgleich ohne Netz: nichts kaputt, Eintrag bleibt
            let r = await app.post({ act: 'offline_sync' }, {});
            assert.strictEqual(r.sync.ok, false); assert.strictEqual(r.sync.offline, true); assert.strictEqual(app.offline.status().cached, 1, 'Fehler löscht nichts');
            // „nächster Start“ (neue App auf derselben Datenbank, noch offline markiert) → Abgleich lädt neu und räumt die Markierung ab
            vr.down = false;
            const app2 = await mk({ offline: true }, app.db);
            assert.strictEqual(app2.offline.status().pending, true, 'Markierung überlebt den Neustart');
            app2.db.prepare('UPDATE accounts SET last_sync = 0').run();
            r = await app2.post({ act: 'offline_sync' }, {});
            assert.ok(r.sync.ok && r.sync.refreshed === 1, JSON.stringify(r.sync));
            assert.strictEqual(r.pending, false); assert.strictEqual(r.offline, false);
            const w3 = await app2.post({ act: 'world', id: W1 }, {});
            assert.ok(!w3.offline && w3.world.name !== w.world.name, 'VRChat gewinnt: neue Antwort ersetzt den Eintrag');
            app2.tools.stop();
            // anderes VRChat-Konto sieht die Einträge nicht (sie bleiben aber liegen)
            const OTHER = 'usr_' + 'b'.repeat(8) + '-1111-2222-3333-444444444444';
            app.db.prepare('UPDATE accounts SET vrc_id = ?').run(OTHER);
            vr.down = true;
            await assert.rejects(app.post({ act: 'world', id: W1 }, {}), /nicht erreichbar/);
            assert.strictEqual(app.db.prepare('SELECT COUNT(*) FROM offline_cache').value(), 1);
            app.db.prepare('UPDATE accounts SET vrc_id = ?').run(ME);
            // Grenze: höchstens 60 Einträge, älteste (zuletzt benutzt) fliegen
            for (let i = 0; i < 65; i++) app.offline.store('user', { id: 'usr_x' + i }, { user: { i } });
            assert.strictEqual(app.db.prepare('SELECT COUNT(*) FROM offline_cache WHERE vrc_id = ?').value(ME), 60);
            app.offline.store('user', { id: 'big' }, { blob: 'x'.repeat(300 * 1024) });
            assert.ok(!app.offline.cached('user', { id: 'big' }), 'zu große Antworten werden nicht gemerkt');
            // Windows-App (ohne Offline-Modus): unverändert – Fehler wie bisher, nichts gespeichert
            assert.strictEqual(desk.offline.status().enabled, true, '9.9: am PC standardmäßig an (Einstellung sys.offline)');
            desk.settings.save({ 'sys.offline': '' });
            vr.down = false; await desk.post({ act: 'world', id: W1 }, {}); vr.down = true;
            await assert.rejects(desk.post({ act: 'world', id: W1 }, {}), /nicht erreichbar/);
            assert.strictEqual(desk.offline.status().enabled, false, 'Einstellung aus = wie bisher');
            assert.strictEqual(desk.db.prepare('SELECT COUNT(*) FROM offline_cache').value(), 0);
            // keine 18+-Aktion im Zwischenspeicher
            const { CACHE } = require('../backend/offline');
            assert.ok(![...CACHE].some(a => /nsfw|toy|adult/.test(a)));
        } finally {
            globalThis.fetch = vr.orig; delete process.env.NEXUS_API_BASE;
            app.tools.stop(); desk.tools.stop();
        }
    });
    test('9.2: Push ohne Google – reine Empfangs-Verbindung zu GhostNode Live, nur die Art, nie 18+, Privat-Modus still, Fernsteuerung getrennt', async () => {
        const { NexusApp } = require('../backend/app');
        const { createLive } = require('../../nexus-live/live.js');
        const { uidHash } = require('../backend/toyremote');
        const SECRET = 'x'.repeat(40), TOK = 'e'.repeat(64), BAD = 'f'.repeat(64);
        const adultCalls = [], pushCalls = [];
        const L = createLive({ secret: SECRET,
            auth: async t => { adultCalls.push(t); throw new Error('Fernsteuerung nur mit Verified 18+ und NSFW an.'); },
            pushAuth: async t => { pushCalls.push(t); if (t !== TOK) throw new Error('Konto unbekannt'); return uidHash(ME); } });
        await new Promise(r => L.server.listen(0, '127.0.0.1', r));
        const base = 'http://127.0.0.1:' + L.server.address().port;
        delete process.env.NEXUS_NO_LIVE; process.env.NEXUS_RELAY_BASE = base;
        const db = await openDatabase(null);
        const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, push: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-push-')) } });
        app.game.osc.stopListen();
        let tok = TOK;
        app.account.current = () => ({ token: tok, account: { vrc_id: ME } });
        const alerts = [], polls = [];
        app.tools.alert = (t, b) => alerts.push(t);
        app.chat = { poll: async () => { polls.push(1); return {}; }, stop() {} };
        const P = app.livepush;
        const until = async (f, ms = 3000) => { const t0 = Date.now(); while (!f()) { if (Date.now() - t0 > ms) return false; P.tick(); await sleep(20); } return true; };
        const notify = kind => fetch(base + '/live/notify', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-GhostNode-Live': SECRET }, body: JSON.stringify({ box: uidHash(ME), kind }) }).then(r => r.json());
        try {
            assert.ok(await until(() => P.ok), 'Push verbunden: ' + P.error);
            assert.strictEqual(adultCalls.length, 0, 'Push braucht keine 18+-Prüfung');
            assert.strictEqual(L.pushBoxes.get(uidHash(ME)).size, 1); assert.ok(!L.boxes.has(uidHash(ME)), 'getrennt von der Fernsteuerung');
            assert.strictEqual((await notify('chat')).delivered, 1);
            assert.ok(await until(() => alerts.length === 1, 1500));
            assert.strictEqual(alerts[0], '💬 Neue Nachricht im Nexus-Chat'); assert.ok(polls.length >= 1, 'Chat sofort abgeholt');
            await notify('chat'); await sleep(150);
            assert.strictEqual(alerts.length, 1, 'gleiche Art nicht doppelt innerhalb von 30 s');
            // 18+-Arten erreichen Push-Verbindungen gar nicht; die App hätte auch keinen Text dafür
            assert.strictEqual((await notify('nsfw_toy')).delivered, 0);
            assert.strictEqual(P.onNotify('toy_remote'), false); assert.strictEqual(P.onNotify('adult_x'), false);
            assert.strictEqual(P.onNotify('unbekannt'), false, 'unbekannte Art: keine Anzeige');
            // Privat-Modus / Panik: keine Anzeige
            app.nsfw.private = true;
            await notify('community'); await sleep(150);
            assert.strictEqual(alerts.length, 1, 'Privat-Modus: still');
            app.nsfw.private = false;
            await notify('community'); assert.ok(await until(() => alerts.length === 2, 1500)); assert.strictEqual(alerts[1], '🫂 Neues in der Community');
            // Fernsteuerungs-Nachrichten gehen nie an Push-Verbindungen (warten im Briefkasten)
            assert.strictEqual(L.deliver(uidHash(ME), '{"c":"set","lv":1}'), false);
            // eine Push-Verbindung darf nichts senden
            const raw = new WebSocket(base.replace(/^http/, 'ws') + '/live/ws'), got = [];
            raw.onmessage = ev => got.push(JSON.parse(String(ev.data)));
            await new Promise(r => { raw.onopen = r; });
            raw.send(JSON.stringify({ t: 'hello', token: TOK, scope: 'push' }));
            assert.ok(await until(() => got.some(m => m.t === 'ready' && m.push), 1500));
            raw.send(JSON.stringify({ t: 'send', id: 1, to: 'a'.repeat(64), msg: 'x' }));
            assert.ok(await until(() => got.some(m => m.t === 'error' && /nur Empfang/.test(m.error)), 1500), 'Senden abgelehnt');
            raw.send(JSON.stringify({ t: 'hello', token: TOK }));   // Art der Verbindung nachträglich wechseln → zu
            assert.ok(await until(() => raw.readyState === 3, 1500), 'Wechsel zur Fernsteuerung nicht erlaubt');
            // Schalter aus → Verbindung zu
            app.settings.save({ 'notify.push': false }); P.tick();
            assert.ok(await until(() => !L.pushBoxes.has(uidHash(ME)), 1500), 'Schalter aus trennt');
            assert.strictEqual(P.status().enabled, false);
            app.settings.save({ 'notify.push': true });
            // unbekanntes Konto: abgelehnt, App versucht es später mit wachsendem Abstand
            tok = BAD; P.retryAt = 0; P.tick();
            assert.ok(await until(() => /abgelehnt|unbekannt/i.test(P.error) && !P.ws, 1500), P.error);
            assert.ok(P.retryAt > Date.now() && !P.ok);
            const st = await app.post({ act: 'push_status' }, {});
            assert.strictEqual(st.connected, false); assert.strictEqual(st.shown, 2);
        } finally {
            app.tools.stop(); L.server.close();
            process.env.NEXUS_NO_LIVE = '1'; delete process.env.NEXUS_RELAY_BASE;
        }
    });
};
