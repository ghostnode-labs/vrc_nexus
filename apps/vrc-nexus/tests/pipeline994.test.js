'use strict';
/* 9.9.4: Live-Verbindung zu VRChat (backend/pipeline.js) – nur gegen einen Mock-WebSocket-Server auf 127.0.0.1, nie gegen VRChat. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TOKEN = 'authcookie_' + '0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0';
const ME = 'usr_' + 'aaaaaaaa-1111-2222-3333-444444444444';
const F1 = 'usr_' + 'bbbbbbbb-1111-2222-3333-444444444444';
const F2 = 'usr_' + 'cccccccc-1111-2222-3333-444444444444';
const NEWF = 'usr_' + 'dddddddd-1111-2222-3333-444444444444';
const W1 = 'wrld_' + '11111111-2222-3333-4444-555555555555';
const W2 = 'wrld_' + '66666666-7777-8888-9999-000000000000';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 3000, what = 'Bedingung') { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return; await sleep(15); } throw new Error('Zeitüberschreitung: ' + what); }

/** Mock-Pipeline: merkt sich Verbindungen (Adresse, User-Agent) und kann Ereignisse schicken (content doppelt JSON-kodiert wie bei VRChat) */
async function mockPipeline() {
    const { WebSocketServer } = require('ws');
    const wss = new WebSocketServer({ port: 0, host: '127.0.0.1' });
    await new Promise(r => wss.on('listening', r));
    const m = { wss, conns: [], url: 'ws://127.0.0.1:' + wss.address().port + '/',
        get last() { return this.conns[this.conns.length - 1]; },
        send(type, content, raw) { const c = this.last; c.sock.send(raw !== undefined ? raw : JSON.stringify({ type, content: typeof content === 'string' ? content : JSON.stringify(content) })); },
        close() { for (const c of this.conns) { try { c.sock.terminate(); } catch (e) { /* zu */ } } wss.close(); } };
    wss.on('connection', (sock, req) => { const c = { sock, url: req.url, ua: req.headers['user-agent'], closed: false }; sock.on('close', () => { c.closed = true; }); m.conns.push(c); });
    return m;
}

async function makeApp(userData) {
    const { openDatabase } = require('../backend/db');
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const alerts = [];
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, noWatch: true, host: { userData, notify: () => {} } });
    app.game.osc.stopListen();
    app.tools.alert = (title, body) => alerts.push([title, body]);
    app.vrc.saveAccount({ id: ME, displayName: 'Ich' }, { auth: TOKEN });
    const up = db.prepare(`INSERT OR REPLACE INTO friends (user_id, vrc_id, display_name, state, status, status_desc, location, platform, image, avatar_thumb, tags, bio, last_login, since, updated, fav_group, friend_since, pronouns)
                           VALUES (1, ?, ?, ?, ?, '', ?, 'standalonewindows', 'https://img.example/a.png', 'https://img.example/t.png', 'system_trust_basic', 'Hallo', '', 1, 1, '', 1, '')`);
    up.run(F1, 'Luna', 'online', 'active', W1 + ':100~region(eu)');
    up.run(F2, 'Wolf', 'offline', 'offline', 'offline');
    return { app, db, alerts };
}

module.exports = test => {
    test('9.9.4 Pipeline: Verbindung mit Token + User-Agent, doppeltes JSON, Freunde/Ort/Konto/Benachrichtigungen über dieselben Tabellen, kaputte Nachrichten verworfen', async () => {
        const saved = { no: process.env.NEXUS_NO_PIPELINE, url: process.env.NEXUS_PIPELINE_URL };
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-pipe-'));
        const srv = await mockPipeline();
        delete process.env.NEXUS_NO_PIPELINE; process.env.NEXUS_PIPELINE_URL = srv.url;
        const { app, db, alerts } = await makeApp(dir);
        const p = app.pipeline;
        let syncs = 0;
        app.vrc.sync = async () => { syncs++; return { synced: false }; };
        app.vrc.fetchWorlds = async () => {};
        try {
            p.start();
            await until(() => p.connected(), 3000, 'verbunden');
            const c = srv.last;
            assert.ok(c.url.includes('authToken=' + encodeURIComponent(TOKEN)), 'Token als authToken in der Adresse');
            assert.match(c.ua, /^VRC-Nexus-Desktop\//, 'eigener User-Agent');
            await until(() => syncs >= 1, 2000, 'Abgleich nach dem Verbinden');   // verpasste Ereignisse nachholen
            const feed = type => db.prepare('SELECT * FROM feed WHERE user_id = 1 AND type = ? ORDER BY id').all(type);
            const fr = id => db.prepare('SELECT * FROM friends WHERE user_id = 1 AND vrc_id = ?').get(id);

            // friend-location (doppelt JSON-kodiert) → Ort + Verlauf „gps“
            srv.send('friend-location', { userId: F1, location: W2 + ':7~region(us)', user: { id: F1, displayName: 'Luna', status: 'active' } });
            await until(() => fr(F1).location === W2 + ':7~region(us)', 2000, 'Ort aktualisiert');
            assert.strictEqual(feed('gps').length, 1);
            assert.strictEqual(feed('gps')[0].old, W1 + ':100~region(eu)');
            // gleiche Nachricht doppelt → einmal verarbeitet
            srv.send('friend-location', { userId: F1, location: W2 + ':7~region(us)', user: { id: F1, displayName: 'Luna', status: 'active' } });
            // friend-update mit Teil-Objekt (ohne Bild, Bio, Tags) → kein falscher Verlauf, nichts geleert
            srv.send('friend-update', { userId: F1, user: { id: F1, displayName: 'Luna', statusDescription: 'chillt' } });
            await until(() => fr(F1).status_desc === 'chillt', 2000, 'Profil aktualisiert');
            assert.strictEqual(fr(F1).bio, 'Hallo'); assert.strictEqual(fr(F1).image, 'https://img.example/a.png'); assert.strictEqual(fr(F1).tags, 'system_trust_basic');
            assert.strictEqual(fr(F1).location, W2 + ':7~region(us)', 'update ändert den Ort nicht');
            assert.deepStrictEqual(feed('name').length + feed('bio').length + feed('trust').length + feed('avatar').length, 0);
            assert.strictEqual(feed('status').length, 1);
            // friend-online / friend-active („userid“ klein!) / friend-offline
            srv.send('friend-online', { userId: F2, location: 'private', platform: 'android', user: { id: F2, displayName: 'Wolf', status: 'join me' } });
            await until(() => fr(F2).state === 'online', 2000, 'online');
            assert.strictEqual(fr(F2).location, 'private'); assert.strictEqual(fr(F2).platform, 'android');
            srv.send('friend-active', { userid: F2, platform: 'web', user: { id: F2, displayName: 'Wolf', status: 'active' } });
            await until(() => fr(F2).state === 'active', 2000, 'active über „userid“');
            assert.strictEqual(fr(F2).location, 'offline');
            srv.send('friend-offline', { userId: F2, platform: '' });
            await until(() => fr(F2).state === 'offline', 2000, 'offline');
            assert.deepStrictEqual(feed('online').map(r => r.vrc_id), [F2]);
            assert.strictEqual(feed('offline').length, 1);
            // unbekannter Freund → Abgleich anstoßen (gebündelt), friend-add legt an, friend-delete entfernt
            const before = syncs;
            srv.send('friend-online', { userId: NEWF, location: 'private', user: { id: NEWF, displayName: 'Neu' } });
            await until(() => syncs > before, 5000, 'Abgleich für unbekannten Freund');
            srv.send('friend-add', { userId: NEWF, user: { id: NEWF, displayName: 'Neu', status: 'active', location: 'offline' } });
            await until(() => fr(NEWF), 2000, 'friend-add');
            assert.strictEqual(feed('friend_add').length, 1);
            srv.send('friend-delete', { userId: NEWF });
            await until(() => !fr(NEWF), 2000, 'friend-delete');
            assert.strictEqual(feed('friend_remove').length, 1);
            // fremde/ungültige IDs werden ignoriert
            srv.send('friend-location', { userId: '../evil', location: W1 + ':1' });

            // eigenes Konto: user-location → Verlauf „self“, user-update → Profil
            srv.send('user-location', { userId: ME, location: W1 + ':55~region(eu)', instance: '55' });
            await until(() => app.vrc.account().my_location === W1 + ':55~region(eu)', 2000, 'eigener Ort');
            srv.send('user-update', { userId: ME, user: { id: ME, displayName: 'Ich', status: 'busy', statusDescription: 'arbeite' } });
            await until(() => app.vrc.account().me.status === 'busy', 2000, 'eigenes Profil');

            // Benachrichtigungen: v1 → Verlauf + Meldung (einmal), v2 Gruppe, v2-update, v2-delete, see/hide (schlichter Text), clear
            const N1 = 'not_' + '11111111-2222-3333-4444-555555555555', N2 = 'not_' + '22222222-2222-3333-4444-555555555555';
            const V2 = 'ntf_' + '33333333-2222-3333-4444-555555555555';
            const nrow = id => db.prepare('SELECT * FROM notif_log WHERE user_id = 1 AND id = ?').get(id);
            srv.send('notification', { id: N1, type: 'friendRequest', senderUserId: F2, senderUsername: 'Wolf', created_at: new Date().toISOString(), details: '{}' });
            await until(() => nrow(N1), 2000, 'Benachrichtigung gespeichert');
            assert.strictEqual(nrow(N1).active, 1);
            await until(() => alerts.some(a => /Freundschaftsanfrage von Wolf/.test(a[0])), 2000, 'Meldung');
            assert.ok(app.tools.seenNotifs.has(N1), 'Abfrage meldet dieselbe Benachrichtigung nicht noch einmal');
            await app.tools.liveNotif({ id: N1, type: 'friendRequest', senderUsername: 'Wolf' }, false);
            assert.strictEqual(alerts.filter(a => /Freundschaftsanfrage/.test(a[0])).length, 1);
            srv.send('notification', { id: N2, type: 'invite', senderUsername: 'Luna', details: { worldName: 'Bar' } });
            await until(() => nrow(N2), 2000, 'zweite Benachrichtigung');
            srv.send('see-notification', N1);
            await until(() => nrow(N1).seen === 1, 2000, 'gesehen');
            srv.send('hide-notification', N1);
            await until(() => nrow(N1).active === 0, 2000, 'versteckt');
            app.settings.save({ 'notify.vrc_group': true });
            srv.send('notification-v2', { id: V2, type: 'group.announcement', title: 'News', message: 'Hallo Gruppe', data: { groupId: 'grp_x', groupName: 'Club' }, responses: [] });
            await until(() => nrow(V2), 2000, 'v2 gespeichert');
            assert.strictEqual(nrow(V2).src, 'v2'); assert.strictEqual(nrow(V2).group_name, 'Club');
            await until(() => alerts.some(a => /News/.test(a[0])), 2000, 'Gruppen-Meldung');
            srv.send('notification-v2-update', { id: V2, version: 2, updates: { seen: true, message: 'Neu' } });
            await until(() => nrow(V2).seen === 1 && nrow(V2).message === 'Neu', 2000, 'v2-update');
            srv.send('notification-v2-delete', { ids: [V2], version: 3 });
            await until(() => nrow(V2).active === 0, 2000, 'v2-delete');
            srv.send('clear-notification', {});
            await until(() => nrow(N2).active === 0, 2000, 'clear');

            // Warteschlange, Gruppen, Sonstiges, unbekannt, kaputt, zu groß
            const rev0 = p.rev;
            srv.send('instance-queue-ready', { instanceLocation: W1 + ':9', expiry: new Date().toISOString() });
            await until(() => p.status().queue && p.status().queue.ready, 2000, 'Warteschlange bereit');
            assert.ok(alerts.some(a => /Platz frei/.test(a[0])));
            srv.send('group-left', { groupId: 'grp_x' });
            await until(() => p.kinds.groups > rev0, 2000, 'Gruppen geändert');
            const tot = p.total, dr = p.dropped;
            srv.send('was-ganz-neues', { a: 1 });
            srv.send(null, null, '{kaputt');
            srv.send(null, null, JSON.stringify({ type: 'friend-update', content: 'x'.repeat(300 * 1024) }));
            srv.send('economy-update', { walletBalance: 5 });
            await until(() => p.total >= tot + 2 && p.dropped >= dr + 2, 2000, 'unbekannt/kaputt/zu groß');
            assert.ok(p.connected(), 'Verbindung bleibt nach kaputten Nachrichten bestehen');

            // Renderer: Änderungen seit Version x, Status ohne Token
            const ch = await app.post({ act: 'vrclive_changes', since: '0' });
            assert.ok(ch.kinds.includes('friends') && ch.kinds.includes('notifs') && ch.kinds.includes('me'));
            const st = await app.post({ act: 'perf_state' });
            assert.strictEqual(st.live.state, 'connected'); assert.ok(st.live.events_min >= 10);
            assert.ok(!JSON.stringify(st.live).includes('authcookie'), 'Status ohne Token');
        } finally { p.stop('quit'); srv.close(); app.tools.stop(); if (saved.no !== undefined) process.env.NEXUS_NO_PIPELINE = saved.no; if (saved.url === undefined) delete process.env.NEXUS_PIPELINE_URL; else process.env.NEXUS_PIPELINE_URL = saved.url; }
    });

    test('9.9.4 Pipeline: Rückfall aufs Abfragen, Neuverbindung mit Zurückfahren, Trennen bei Abmelden/Panik/Einstellung, Token nie im Log', async () => {
        const saved = { no: process.env.NEXUS_NO_PIPELINE, url: process.env.NEXUS_PIPELINE_URL };
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-pipe-'));
        const srv = await mockPipeline();
        delete process.env.NEXUS_NO_PIPELINE; process.env.NEXUS_PIPELINE_URL = srv.url;
        const { app, db } = await makeApp(dir);
        const p = app.pipeline;
        const realSync = app.vrc.sync.bind(app.vrc);
        app.vrc.sync = async () => ({ synced: false });
        app.settings.save({ 'adv.debug': true });   // Fehlerprotokoll an: darf trotzdem nie das Token enthalten
        const out = [];
        const orig = { log: console.log, warn: console.warn, error: console.error };
        for (const k of Object.keys(orig)) console[k] = (...a) => { out.push(a.map(String).join(' ')); };
        try {
            p.start();
            await until(() => p.connected(), 3000, 'verbunden');
            // Polling-Intervall: verbunden → Abgleich erst nach 5 min, sonst 45 s
            db.prepare('UPDATE accounts SET last_sync = ? WHERE user_id = 1').run(Math.floor(Date.now() / 1000) - 60);
            let r = await realSync(false);
            assert.strictEqual(r.synced, false); assert.strictEqual(r.live, true); assert.ok(r.wait > 200 && r.wait <= 240, 'verbunden: ' + r.wait);

            // Server trennt → getrennt, Neuversuch geplant, Rückfall auf 45 s
            srv.last.sock.terminate();
            await until(() => p.state === 'disconnected', 3000, 'getrennt');
            assert.ok(p.retryAt > Date.now(), 'Neuversuch geplant');
            db.prepare('UPDATE accounts SET last_sync = ? WHERE user_id = 1').run(Math.floor(Date.now() / 1000) - 10);
            r = await realSync(false);
            assert.strictEqual(r.live, false);
            assert.strictEqual(r.synced, false, 'Abgleich innerhalb 45 s noch nicht nötig'); assert.ok(r.wait > 0 && r.wait <= 45, 'Rückfall: ' + r.wait);
            assert.strictEqual(app.tools.app.pipeline.connected(), false);
            await p.check();
            assert.strictEqual(srv.conns.length, 1, 'vor Ablauf des Zurückfahrens kein neuer Versuch');
            p.retryAt = 0; await p.check();
            await until(() => p.connected() && srv.conns.length === 2, 3000, 'neu verbunden');

            // Zurückfahren: exponentiell mit Zufall, höchstens 5 min
            const P2 = new (require('../backend/pipeline').Pipeline)(app, { now: () => 0, random: () => 1 });
            const d1 = [];
            for (let i = 0; i < 12; i++) d1.push(P2.plan());
            assert.deepStrictEqual(d1.slice(0, 5), [2000, 4000, 8000, 16000, 32000]);
            assert.ok(d1.every((x, i) => i === 0 || x >= d1[i - 1]) && Math.max(...d1) === 300000, 'Obergrenze 5 min');
            const P3 = new (require('../backend/pipeline').Pipeline)(app, { now: () => 0, random: () => 0 });
            P3.fails = 30; assert.strictEqual(P3.plan(), 150000, 'Zufall: mindestens die Hälfte');

            // Einstellung aus → getrennt; wieder an → verbindet
            app.settings.save({ 'sys.vrc_live': false });
            await until(() => p.state === 'off' && srv.last.closed, 3000, 'Einstellung aus trennt');
            app.settings.save({ 'sys.vrc_live': true }); p.retryAt = 0; await p.check();
            await until(() => p.connected(), 3000, 'wieder an');

            // Panik → sofort getrennt, bleibt bis zur Entwarnung aus (Abfrage läuft weiter)
            await app.nsfw.panic();
            assert.strictEqual(p.state, 'paused');
            await until(() => srv.last.closed, 2000, 'Panik trennt');
            p.retryAt = 0; await p.check();
            assert.strictEqual(p.state, 'paused'); assert.ok(!p.ws, 'während Panik keine neue Verbindung');
            app.nsfw.panicAt = 0; app.nsfw.private = false;
            await p.check();
            await until(() => p.connected(), 3000, 'nach Entwarnung wieder verbunden');

            // Kontowechsel (neues Token) → neu verbinden mit neuem Token
            const n = srv.conns.length;
            const T2 = 'authcookie_' + '99999999-8888-7777-6666-555555555555';
            app.vrc.saveAccount({ id: ME, displayName: 'Ich' }, { auth: T2 });
            await p.check();
            await until(() => srv.conns.length === n + 1 && p.connected(), 3000, 'Neuverbindung nach Token-Wechsel');
            assert.ok(srv.last.url.includes(encodeURIComponent(T2)) && srv.conns[n - 1].closed);

            // VRChat meldet Token-Fehler, Sitzung abgelaufen → abmelden + trennen
            app.vrc.call = async (acc, m, pth) => { if (pth === '/auth/user') { app.vrc.expire(); throw new (require('../backend/util').VrcAuthError)('abgelaufen'); } return {}; };
            srv.last.sock.send(JSON.stringify({ err: 'authToken ' + T2 + " doesn't correspond with an active session" }));
            await until(() => p.state === 'off' && p.why === 'expired', 3000, 'abgelaufen → aus');
            assert.ok(!app.vrc.account());
            assert.ok(!p.status().error.includes('99999999'), 'Fehlertext ohne Token');

            // erneut anmelden, dann Abmelden → sofort getrennt
            app.vrc.saveAccount({ id: ME, displayName: 'Ich' }, { auth: TOKEN });
            p.retryAt = 0; await p.check();
            await until(() => p.connected(), 3000, 'nach Anmeldung verbunden');
            await app.vrc.disconnect(false);
            assert.strictEqual(p.state, 'off');
            await until(() => srv.last.closed, 2000, 'Abmelden trennt');
            await p.check(); assert.ok(!p.ws);

            // Fehler beim Verbinden (Server weg) → Fehlertext + Protokoll ohne Token
            app.vrc.saveAccount({ id: ME, displayName: 'Ich' }, { auth: TOKEN });
            process.env.NEXUS_PIPELINE_URL = 'ws://127.0.0.1:1/?x=' + TOKEN;   // auch eine Adresse mit Token darf nicht durchrutschen
            p.retryAt = 0; await p.check();
            await until(() => p.state === 'disconnected', 5000, 'Verbindungsfehler');
            p.note('test', new Error('wss://pipeline.vrchat.cloud/?authToken=' + TOKEN));
            const diag = await app.diag.run({ net: false });
            const logFile = path.join(dir, 'nexus.log');
            const everything = [fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '', JSON.stringify(app.diag.errors), JSON.stringify(diag), JSON.stringify(p.status()), out.join('\n'),
                JSON.stringify(await app.post({ act: 'vrclive_state' }))].join('\n');
            assert.ok(fs.existsSync(logFile) && /pipeline-test/.test(fs.readFileSync(logFile, 'utf8')), 'Fehlerprotokoll wurde geschrieben');
            assert.ok(!everything.includes(TOKEN) && !everything.includes('0f1e2d3c-4b5a') && !everything.includes(T2), 'Token taucht nirgends auf');
            assert.ok(diag.checks.some(c => c.k === 'vrc_live'));
            assert.strictEqual(require('../backend/pipeline').mask('a?authToken=' + TOKEN + '&b=1 ' + TOKEN), 'a?authToken=***&b=1 authcookie_***');
        } finally { Object.assign(console, orig); p.stop('quit'); srv.close(); app.tools.stop(); if (saved.no !== undefined) process.env.NEXUS_NO_PIPELINE = saved.no; if (saved.url === undefined) delete process.env.NEXUS_PIPELINE_URL; else process.env.NEXUS_PIPELINE_URL = saved.url; }
    });

    test('9.9.4 Pipeline: Android ohne Kopfzeilen und Token über /auth, eigene API-Adresse → keine Verbindung, ohne WebSocket sauber aus, Tests ohne Pipeline', async () => {
        const saved = { no: process.env.NEXUS_NO_PIPELINE, url: process.env.NEXUS_PIPELINE_URL };
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-pipe-'));
        const { app } = await makeApp(dir);
        const { Pipeline } = require('../backend/pipeline');
        try {
            // Standard in den Tests: aus
            assert.strictEqual(process.env.NEXUS_NO_PIPELINE, '1');
            app.pipeline.running = true;
            assert.strictEqual(app.pipeline.blocker(app.vrc.account()), 'setting');
            app.pipeline.running = false;
            delete process.env.NEXUS_NO_PIPELINE;
            // eigene API-Adresse ohne eigene Pipeline-Adresse → Token geht nirgendwohin
            delete process.env.NEXUS_PIPELINE_URL;
            const apiOld = process.env.NEXUS_API_BASE;
            process.env.NEXUS_API_BASE = 'https://proxy.example/api/1';
            const P0 = new Pipeline(app, { WebSocket: function () { throw new Error('darf nicht verbinden'); } });
            P0.running = true;
            await P0.check();
            assert.strictEqual(P0.why, 'custom_api');
            if (apiOld === undefined) delete process.env.NEXUS_API_BASE; else process.env.NEXUS_API_BASE = apiOld;
            assert.strictEqual(new Pipeline(app).url(), 'wss://pipeline.vrchat.cloud/');
            // kein WebSocket vorhanden → „nicht verfügbar“, App läuft weiter
            const P1 = new Pipeline(app, { WebSocket: null });
            P1.running = true; await P1.check();
            assert.strictEqual(P1.state, 'unavailable');
            // Android: WebSocket des WebViews ohne zweites Argument, Token über GET /auth (Cookies liegen nativ)
            process.env.NEXUS_PIPELINE_URL = 'wss://mock.invalid/';
            const made = [];
            function FakeWS(url, init) { made.push({ url, args: arguments.length, init }); this.close = () => {}; }
            app.mobile = true;
            const calls = [];
            app.vrc.call = async (acc, m, pth) => { calls.push(pth); return { ok: true, token: TOKEN }; };
            const P2 = new Pipeline(app, { WebSocket: FakeWS });
            P2.running = true; await P2.check();
            assert.deepStrictEqual(calls, ['/auth']);
            assert.strictEqual(made.length, 1); assert.strictEqual(made[0].args, 1, 'keine Kopfzeilen am Handy');
            assert.ok(made[0].url.startsWith('wss://mock.invalid/?authToken=authcookie_'));
            P2.stop();
            // ungültiges Token von /auth → nicht verbinden
            app.vrc.call = async () => ({ ok: true, token: 'quatsch"<x>' });
            const P3 = new Pipeline(app, { WebSocket: FakeWS });
            P3.running = true; await P3.check();
            assert.strictEqual(made.length, 1); assert.strictEqual(P3.state, 'disconnected'); assert.match(P3.error, /kein gültiges Sitzungs-Token/);
            P3.stop();
        } finally { app.mobile = false; app.tools.stop(); if (saved.no !== undefined) process.env.NEXUS_NO_PIPELINE = saved.no; else delete process.env.NEXUS_NO_PIPELINE; if (saved.url === undefined) delete process.env.NEXUS_PIPELINE_URL; else process.env.NEXUS_PIPELINE_URL = saved.url; }
    });

    test('9.9.4 Pipeline: Einstellung, Übersetzungen, Diagnose-Karte, keine Inline-Handler', () => {
        const S = require('../backend/settings');
        const f = S.FIELDS.find(x => x[0] === 'sys.vrc_live');
        assert.ok(f && f[4] === true, 'Standard an');
        const dict = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'js', 'i18n-dict.js'), 'utf8');
        for (const k of ['Live-Verbindung zu VRChat', 'Ereignisse pro Minute', 'Jetzt neu verbinden', f[6]]) assert.ok(dict.includes(JSON.stringify(k).slice(1, -1)), 'übersetzt: ' + k.slice(0, 40));
        const perf = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'js', 'nexus-perf.js'), 'utf8');
        assert.ok(perf.includes('data-pf="liveretry"') && !/\son[a-z]+=/.test(perf));
        const src = fs.readFileSync(path.join(__dirname, '..', 'backend', 'pipeline.js'), 'utf8');
        assert.ok(src.includes('Adapted from VRCX (src/services/websocket.js, f61760d), MIT'));
        assert.ok(!/console\.(log|warn|error)/.test(src), 'pipeline.js schreibt nichts auf die Konsole');
    });
};
