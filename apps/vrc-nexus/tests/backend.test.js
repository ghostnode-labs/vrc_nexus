'use strict';
process.env.NEXUS_NO_SERVER_CHECK = '1';   // Tests: keine echten Server-Prüfungen
process.env.NEXUS_NO_LIVE = '1';           // Tests: kein Live-Dienst (WebSocket) – nur im Live-Test eingeschaltet
process.env.NEXUS_NO_PIPELINE = '1';       // Tests: keine Live-Verbindung zu VRChat – nur im Pipeline-Test mit Mock-Server eingeschaltet
/* Tests ohne Netzwerk und ohne Electron:  npm test */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const dgram = require('dgram');
const U = require('../backend/util');
const { openDatabase } = require('../backend/db');
const { LogParser, LogWatcher, oscEncode, oscDecode, GameLog } = require('../backend/gamelog');
const { formToObject } = require('../backend/app');

const tests = [];
/** Test: Nexus-Konto mit „Verified 18+“ und NSFW-Schalter (wie vom Server bestätigt) */
// 9.4: Test-Person hat in der 18+-Zentrale allen 18+-Funktionen zugestimmt (Einverständnis selbst wird in nsfw94.test.js geprüft)
const grant18 = (app, on = true) => { app.account.store({ token: 'a'.repeat(64), at: Date.now(), account: { vrc_id: app.account.myId(), name: 'Test', verified18: true, age_status: '18+', age_until: Math.floor(Date.now() / 1000) + 86400, nsfw_on: on } }); if (app.nsfwhub) app.nsfwhub.consent(Object.keys(require('../backend/nsfwhub').FEATS), true); };
const test = (name, fn) => tests.push([name, fn]);
/** 9.4: Test-Gerät für watch.js (NXL1) – pair mit {pin} liefert j.token = {id, key}; sonst signiert + versiegelt wie Uhr/Handy */
function nxlClient(B) {
    const LLc = require('../backend/lanlink');
    return async (p, body, tok, extra) => {
        const method = body === undefined ? 'GET' : 'POST';
        if (p === '/watch/pair' && body && body.pin !== undefined) {
            const rest = Object.assign({}, body); delete rest.pin;
            const st = LLc.pairStart(String(body.pin), rest);
            const r = await fetch(B + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(st.body) });
            const j = await r.json();
            if (r.ok) { const d = st.finish(j); Object.assign(j, { token: { id: d.id, key: d.key }, adult: d.info.adult, name: d.info.name, id: d.id }); }
            return { status: r.status, j };
        }
        if (!tok) { const r = await fetch(B + p, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, extra || {}), body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, j: await r.json().catch(() => ({})) }; }
        const s = LLc.signRequest(tok.key, tok.id, method, p, body === undefined ? null : body);
        const r = await fetch(B + p, { method, headers: Object.assign({}, s.headers, extra || {}), body: s.raw || undefined });
        const txt = await r.text();
        return { status: r.status, j: r.headers.get('x-nexus-sealed') === '1' ? JSON.parse(s.open(txt).toString('utf8')) : JSON.parse(txt || '{}') };
    };
}

test('Ort zerlegen', () => {
    const l = U.location('wrld_1:123~hidden(usr_x)~region(eu)');
    assert.strictEqual(l.access, 'Friends+');
    assert.strictEqual(l.region, 'EU');
    assert.strictEqual(l.name, '123');
    assert.strictEqual(U.location('wrld_1:9~private(usr_x)~canRequestInvite').access, 'Invite+');
    assert.strictEqual(U.location('wrld_1:9~group(grp_a)~groupAccessType(plus)').access, 'Group+');
    assert.strictEqual(U.location('offline').kind, 'offline');
    assert.strictEqual(U.location('traveling:wrld_2:1').kind, 'traveling');
});

test('Vertrauensstufe & Text', () => {
    assert.strictEqual(U.trust(['system_trust_basic', 'system_trust_known'])[0], 'User');
    assert.strictEqual(U.trust(['admin_moderator'])[0], 'VRChat-Team');
    const h = U.formatText('<b>hi</b>\nhttps://vrchat.com/x.');
    assert.ok(h.includes('&lt;b&gt;') && h.includes('<br>') && h.includes('href="https://vrchat.com/x"'));
    assert.strictEqual(U.cut('🦊🦊🦊', 2), '🦊🦊');
    assert.strictEqual(U.imgUrl('https://api.vrchat.cloud/api/1/file/file_00000001-1111-2222-3333-444444444444/3/file'), 'nexus.php?img=file_00000001-1111-2222-3333-444444444444&v=3');
    assert.throws(() => U.valid('evil', 'usr'));
});

test('Formular mit Listen', () => {
    assert.deepStrictEqual(formToObject([['act', 'x'], ['ids[]', 'a'], ['ids[]', 'b']]), { act: 'x', ids: ['a', 'b'] });
});

test('Datenbank: Schema, Einstellungen, Speichern', async () => {
    const f = path.join(os.tmpdir(), 'nexus-test-' + process.pid + '.sqlite');
    let db = await openDatabase(f);
    db.setSetting('x', 'y');
    db.prepare('INSERT INTO worlds (world_id, name) VALUES (?, ?)').run('wrld_1', 'Testwelt 🦊');
    db.close();
    db = await openDatabase(f);
    assert.strictEqual(db.setting('x'), 'y');
    assert.strictEqual(db.prepare('SELECT name FROM worlds WHERE world_id = ?').value('wrld_1'), 'Testwelt 🦊');
    assert.strictEqual(db.prepare('PRAGMA user_version').value(), 9);
    db.close();
    fs.unlinkSync(f);
});

const SAMPLE = `2026.11.12 20:00:02 Log        -  User Authenticated: Luna Fox (usr_11111111-2222-3333-4444-555555555555)
2026.11.12 20:00:10 Log        -  [Behaviour] Joining wrld_aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee:12345~friends(usr_11111111-2222-3333-4444-555555555555)~region(eu)
2026.11.12 20:00:11 Log        -  [Behaviour] Joining or Creating Room: The Great Pug
2026.11.12 20:00:16 Log        -  [Behaviour] OnPlayerJoined Wolf Byte (usr_99999999-2222-3333-4444-555555555555)
2026.11.12 20:00:17 Log        -  [Behaviour] OnPlayerJoined OldName
2026.11.12 20:01:00 Log        -  [Behaviour] Switching Luna Fox to avatar Novabeast Deluxe
2026.11.12 20:02:00 Log        -  [Video Playback] Attempting to resolve URL 'https://www.youtube.com/watch?v=abc'
2026.11.12 20:04:00 Log        -  [API] Received Notification: <Notification from username:Wolf Byte, sender user id:usr_99999999-2222-3333-4444-555555555555 to of type: friendRequest, id: not_1> received
2026.11.12 20:05:01 Log        -  [Behaviour] OnPlayerLeft Wolf Byte (usr_99999999-2222-3333-4444-555555555555)
2026.11.12 20:06:00 Log        -  [Behaviour] OnLeftRoom
2026.11.12 20:07:00 Log        -  VRCApplication: OnApplicationQuit at 1234.5`;

test('Log-Parser', () => {
    const p = new LogParser();
    const ev = [];
    for (const l of SAMPLE.split('\n')) ev.push(...p.feed(l + '\r'));
    assert.deepStrictEqual(ev.map(e => e.kind), ['world_join', 'player_join', 'player_join', 'avatar', 'video', 'notification', 'player_leave', 'world_leave', 'vrc_quit']);
    assert.strictEqual(ev[0].world_name, 'The Great Pug');
    assert.ok(ev[0].instance.startsWith('12345~friends'));
    assert.strictEqual(ev[1].player_id, 'usr_99999999-2222-3333-4444-555555555555');
    assert.strictEqual(ev[3].detail, 'Novabeast Deluxe');
    assert.strictEqual(ev[5].detail, 'Freundschaftsanfrage');
    assert.strictEqual(p.state.running, false);
});

test('Log-Watcher (mitlesen, halbe Zeilen, neue Datei)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nxlog-'));
    const f1 = path.join(dir, 'output_log_2026-11-12_19-59-00.txt');
    const lines = SAMPLE.split('\n').map(l => l + '\r\n');
    fs.writeFileSync(f1, lines.slice(0, 3).join('') + lines[3].slice(0, 25));
    const w = new LogWatcher(dir, new LogParser());
    assert.deepStrictEqual(w.poll().map(e => e.kind), ['vrc_start', 'world_join']);
    fs.appendFileSync(f1, lines[3].slice(25) + lines[4]);
    assert.deepStrictEqual(w.poll().map(e => e.kind), ['player_join', 'player_join']);
    assert.deepStrictEqual(w.poll(), []);
    const f2 = path.join(dir, 'output_log_2026-11-12_21-00-00.txt');
    fs.writeFileSync(f2, '2026.11.12 21:00:05 Log        -  [Behaviour] Joining or Creating Room: Zweite Welt\n');
    const t = Date.now() / 1000 + 5;
    fs.utimesSync(f2, t, t);
    assert.deepStrictEqual(w.poll().map(e => e.kind), ['vrc_start', 'world_join']);
    assert.strictEqual(w.parser.state.worldName, 'Zweite Welt');
    fs.rmSync(dir, { recursive: true });
});

test('OSC kodieren/dekodieren', () => {
    const pkt = oscEncode('/chatbox/input', 'Hallo 🦊', true, false);
    assert.strictEqual(pkt.length % 4, 0);
    assert.deepStrictEqual(oscDecode(pkt), [['/chatbox/input', ['Hallo 🦊', true, false]]]);
    assert.deepStrictEqual(oscEncode('/avatar/parameters/Ears', { float: 0.5 }), Buffer.concat([Buffer.from('/avatar/parameters/Ears\0,f\0\0'), Buffer.from([0x3f, 0, 0, 0])]));
    assert.deepStrictEqual(oscDecode(oscEncode('/input/Jump', 1)), [['/input/Jump', [1]]]);
    const m1 = oscEncode('/avatar/parameters/A', true), m2 = oscEncode('/avatar/parameters/B', 3);
    const len = n => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b; };
    assert.deepStrictEqual(oscDecode(Buffer.concat([Buffer.from('#bundle\0'), Buffer.alloc(8), len(m1.length), m1, len(m2.length), m2])), [['/avatar/parameters/A', [true]], ['/avatar/parameters/B', [3]]]);
});

test('Spiel-Log: speichern, doppelt erkennen, OSC senden', async () => {
    const db = await openDatabase(null);
    const g = new GameLog(db);
    g.osc.stopListen();
    const p = new LogParser();
    const ev = [];
    for (const l of SAMPLE.split('\n')) ev.push(...p.feed(l));
    assert.strictEqual(g.store(ev), ev.length);
    assert.strictEqual(g.store(ev), 0);
    assert.strictEqual(g.players(3650).length, 2);
    assert.strictEqual(g.visits(3650).length, 1);
    // 3.9: wer war in einer (auch geschlossenen) Instanz
    const seen = g.instancePlayers('wrld_aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee:12345~friends(usr_11111111-2222-3333-4444-555555555555)~region(eu)');
    assert.strictEqual(seen.visits, 1);
    const wolf = seen.players.find(x => x.name === 'Wolf Byte');
    assert.ok(wolf && wolf.id === 'usr_99999999-2222-3333-4444-555555555555' && wolf.seconds >= 280 && wolf.seconds <= 300, JSON.stringify(seen));
    assert.ok(seen.players.some(x => x.name === 'OldName'));
    assert.deepStrictEqual(g.instancePlayers('wrld_x:999').players, []);
    const sock = dgram.createSocket('udp4');
    const got = [];
    sock.on('message', m => got.push(oscDecode(m)[0]));
    await new Promise(r => sock.bind(0, '127.0.0.1', r));
    g.osc.configure('127.0.0.1', sock.address().port);
    await g.oscSend('param', { name: 'Tail', type: 'float', value: '0,25' });
    await g.oscSend('chatbox', { text: 'Hi', sound: '1' });
    await U.sleep(200);
    sock.close();
    assert.deepStrictEqual(got[0], ['/avatar/parameters/Tail', [0.25]]);
    assert.deepStrictEqual(got[1], ['/chatbox/input', ['Hi', true, true]]);
    assert.strictEqual(g.oscRecent()[0].status, 'done');
    assert.throws(() => g.presetSave('', 'chatbox', {}));
    g.presetSave('Hallo', 'chatbox', { text: 'Hi' });
    assert.strictEqual(g.presets().length, 1);
    assert.ok(g.exportCsv().split('\n').length >= ev.length);
});


test('PNG-Text lesen/schreiben (Screenshot-Infos)', () => {
    const { pngText, pngSetText, crc32 } = require('../backend/tools');
    assert.strictEqual(crc32(Buffer.from('IEND')), 0xae426082);
    const zlib = require('zlib');
    const chunk = (t, d) => { const h = Buffer.alloc(8); h.writeUInt32BE(d.length); h.write(t, 4, 'latin1'); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(Buffer.concat([Buffer.from(t, 'latin1'), d]))); return Buffer.concat([h, d, c]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(4, 0); ihdr.writeUInt32BE(3, 4); ihdr[8] = 8; ihdr[9] = 2;
    const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.alloc(3 * 13))), chunk('IEND', Buffer.alloc(0))]);
    const meta = JSON.stringify({ application: 'VRC Nexus', world: { name: 'Welt 🦊' }, players: [{ displayName: 'A' }] });
    const out = pngSetText(png, 'Description', meta);
    const t = pngText(out);
    assert.strictEqual(t.width, 4);
    assert.strictEqual(JSON.parse(t.text.Description).world.name, 'Welt 🦊');
    const again = pngText(pngSetText(out, 'Description', '{"x":1}'));
    assert.strictEqual(again.text.Description, '{"x":1}');           // ersetzt, nicht doppelt
    assert.strictEqual(pngText(Buffer.from('kein png')), null);
});

test('Einstellungen: Standard, Prüfung, Token', async () => {
    const { Settings } = require('../backend/settings');
    const db = await openDatabase(null);
    const s = new Settings(db);
    assert.strictEqual(s.get('notify.desktop'), true);
    assert.ok(s.get('int.api_token').length >= 20);
    let seen = null;
    s.onChange(c => { seen = c; });
    s.save({ 'ui.zoom': '999', 'ui.accent': 'rot', 'notify.player_join': 'quatsch', 'sys.backup_keep': '3', 'unbekannt': 1, 'int.api_token': 'x', 'notify.quiet_from': '22:00' });
    assert.strictEqual(s.get('ui.zoom'), 150);
    assert.strictEqual(s.get('ui.accent'), '#38d5e6');
    assert.strictEqual(s.get('notify.player_join'), 'friends');
    assert.strictEqual(s.get('sys.backup_keep'), 3);
    assert.notStrictEqual(s.get('int.api_token'), 'x');
    assert.ok(seen.includes('ui.zoom') && seen.includes('notify.quiet_from'));
    assert.throws(() => s.save({ 'int.webhook': 'https://example.org/hook' }));
    assert.throws(() => s.save({ 'int.rpc_client': 'abc' }));
    s.save({ 'adv.user_agent': 'Test/1.0' });
    assert.strictEqual(db.setting('vrc_user_agent'), 'Test/1.0');
    const tok = s.get('int.api_token');
    assert.notStrictEqual(s.newToken(), tok);
});

test('Discord Rich Presence (über nachgebaute Discord-IPC)', async () => {
    if (process.platform === 'win32') return;
    const net = require('net');
    const { DiscordRpc, frame } = require('../backend/discordrpc');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dipc-'));
    process.env.DISCORD_IPC_DIR = dir;
    const got = [];
    const srv = net.createServer(sock => {
        let buf = Buffer.alloc(0);
        sock.on('data', d => {
            buf = Buffer.concat([buf, d]);
            while (buf.length >= 8 && buf.length >= 8 + buf.readInt32LE(4)) {
                const op = buf.readInt32LE(0), len = buf.readInt32LE(4), msg = JSON.parse(buf.slice(8, 8 + len));
                buf = buf.slice(8 + len);
                got.push([op, msg]);
                if (op === 0) sock.write(frame(1, { cmd: 'DISPATCH', evt: 'READY', data: { v: 1 } }));
            }
        });
    });
    await new Promise(r => srv.listen(path.join(dir, 'discord-ipc-0'), r));
    const rpc = new DiscordRpc();
    await rpc.connect('123456789012345678');
    rpc.setActivity({ details: 'The Great Pug', state: 'Public · 5 Spieler' });
    await U.sleep(300);
    assert.strictEqual(got[0][1].client_id, '123456789012345678');
    assert.strictEqual(got[1][1].cmd, 'SET_ACTIVITY');
    assert.strictEqual(got[1][1].args.activity.details, 'The Great Pug');
    assert.strictEqual(rpc.status(), 'verbunden');
    rpc.close(); srv.close();
    delete process.env.DISCORD_IPC_DIR;
});

test('Werkzeuge: Benachrichtigung an XSOverlay, Startoptionen, Spielerliste', async () => {
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const opened = [];
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir(), openExternal: u => opened.push(u), notify: () => {} } });
    app.game.osc.stopListen();
    const sock = dgram.createSocket('udp4');
    const got = [];
    sock.on('message', m => got.push(JSON.parse(m)));
    await new Promise(r => sock.bind(0, '127.0.0.1', r));
    app.settings.save({ 'vr.xsoverlay': true, 'vr.only_in_game': false, 'vr.xs_port': sock.address().port, 'notify.desktop': false });
    app.tools.alert('➡ Wolf', 'hat die Instanz betreten');
    await U.sleep(200);
    sock.close();
    assert.strictEqual(got[0].title, '➡ Wolf');
    assert.strictEqual(got[0].sourceApp, 'VRC Nexus');
    const c = app.tools.launchSave({ no_vr: '1', fps: '144', profile: '1', extra: 'x"; rm & y', osc: 'quatsch' });
    assert.strictEqual(c.osc, '');
    assert.ok(!/["&;]/.test(c.extra));
    const r = await app.tools.launch('');
    assert.ok(r.url.startsWith('steam://run/438100//') && opened.length === 1);
    await assert.rejects(app.tools.launch('evil'));
    const p = new LogParser(app.game.state);
    for (const l of SAMPLE.split('\n').slice(0, 5)) p.feed(l);
    const pl = app.tools.playersNow();
    assert.strictEqual(pl.world_name, 'The Great Pug');
    assert.strictEqual(pl.players.length, 2);
    assert.ok(pl.players.some(x => x.name === 'Wolf Byte' && x.id.startsWith('usr_')));
    assert.strictEqual(pl.loc.access, 'Friends');
    assert.deepStrictEqual(app.tools.activity('2000-01-01').segments, []);
    app.tools.stop();
});


// Nachbau von DeepL und Google Translate für die Tests
function trMock() {
    const http = require('http');
    const seen = [];
    const srv = http.createServer((req, res) => {
        let b = '';
        req.on('data', d => { b += d; });
        req.on('end', () => {
            const j = JSON.parse(b || '{}');
            seen.push({ url: req.url, auth: req.headers.authorization || '', body: j });
            res.setHeader('Content-Type', 'application/json');
            if (req.url.startsWith('/v2/translate')) {
                if (req.headers.authorization !== 'DeepL-Auth-Key deepl-test-key-1234567890:fx') { res.statusCode = 403; return res.end('{"message":"Wrong key"}'); }
                return res.end(JSON.stringify({ translations: [{ detected_source_language: 'DE', text: '[' + j.target_lang + '] ' + j.text[0] }] }));
            }
            if (req.url.startsWith('/language/translate/v2')) return res.end(JSON.stringify({ data: { translations: [{ translatedText: '<' + j.target + '> ' + j.q[0], detectedSourceLanguage: 'de' }] } }));
            res.statusCode = 404; res.end('{}');
        });
    });
    return new Promise(r => srv.listen(0, '127.0.0.1', () => r({ srv, seen, base: 'http://127.0.0.1:' + srv.address().port })));
}

test('Übersetzen: DeepL, Google, Chatbox-Modus, Schlüssel verschlüsselt', async () => {
    const m = await trMock();
    process.env.NEXUS_DEEPL_BASE = m.base; process.env.NEXUS_GOOGLE_BASE = m.base;
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const crypt = { encrypt: s => 'enc:' + Buffer.from(s).toString('base64'), decrypt: s => Buffer.from(s.slice(4), 'base64').toString() };
    const app = new NexusApp({ db, crypt, host: { userData: os.tmpdir() } });
    app.game.osc.stopListen();
    await assert.rejects(app.tr.translate('Hallo', 'EN-US'), /Kein Übersetzungs-Schlüssel/);
    app.tr.saveKey('deepl', 'deepl-test-key-1234567890:fx');
    app.tr.saveKey('google', 'google-test-key-ABCDEFGHIJKLMNOP');
    assert.ok(db.setting('tr_keys').startsWith('enc:'));
    assert.ok(!JSON.stringify(app.tr.status()).includes('deepl-test-key-1234567890'));
    const r = await app.tr.translate('Hallo Welt', 'JA');
    assert.deepStrictEqual([r.text, r.provider, r.detected], ['[JA] Hallo Welt', 'deepl', 'DE']);
    const g = await app.tr.translate('Hallo', 'JA', 'google');
    assert.strictEqual(g.text, '<ja> Hallo');
    app.settings.save({ 'tr.chat_mode': 'both', 'tr.chat_target': 'EN-US' });
    assert.strictEqual((await app.tr.chat('Hi du')).text, 'Hi du / [EN-US] Hi du');
    app.settings.save({ 'tr.chat_mode': 'both_nl' });
    assert.strictEqual((await app.tr.chat('Hi du')).text, 'Hi du\n[EN-US] Hi du');
    app.tr.saveKey('deepl', 'deepl-falscher-schluessel-0000000:fx');
    app.tr.cache.clear();
    await assert.rejects(app.tr.translate('Neu', 'EN-US', 'deepl'), /DeepL: Schlüssel ungültig/);
    const st = await app.trAction('tr_prefs', { provider: 'google', ui_target: 'FR' });
    assert.strictEqual(st.provider, 'google');
    assert.strictEqual(st.prefs.ui_target, 'FR');
    m.srv.close(); app.tools.stop();
    delete process.env.NEXUS_DEEPL_BASE; delete process.env.NEXUS_GOOGLE_BASE;
});

test('Chatbox: /n, Aufteilen, Platzhalter, Rotator mit mehreren Texten', async () => {
    const { chatNewlines, splitChat } = require('../backend/gamelog');
    assert.strictEqual(chatNewlines('Hallo/nWelt\\nzwei https://x.de/n ok'), 'Hallo\nWelt\nzwei https://x.de/n ok');
    const parts = splitChat('Wort '.repeat(80).trim(), 144);
    assert.ok(parts.length === 3 && parts.every(p => [...p].length <= 144) && parts[2].endsWith('(3/3)'));
    const db = await openDatabase(null);
    const g = new GameLog(db);
    g.osc.stopListen();
    g.vars = () => ({ freunde: '7', status: 'Online' });
    g.state.worldName = 'Pug'; g.state.players.set('a', { id: 'a', name: 'A', since: 0 });
    assert.strictEqual(g.rotatorText('🌐 {welt}/n👥 {spieler} · {freunde} Freunde · {status} · {gibtsnicht}'), '🌐 Pug\n👥 1 · 7 Freunde · Online · {gibtsnicht}');
    assert.ok(/^\d+ h \d\d min$|^\d+ T \d+ h \d\d min$/.test(g.rotatorText('{countdown:2099-01-01 00:00}')));
    assert.ok(['a', 'b'].includes(g.rotatorText('{zufall:a|b}')));
    const c = g.saveCfg({ rotator_texts: 'eins\n\nzwei\ndrei', rotator_mode: 'seq' });
    assert.deepStrictEqual([g.rotatorNext(c), g.rotatorNext(c), g.rotatorNext(c), g.rotatorNext(c)], ['eins', 'zwei', 'drei', 'eins']);
    // senden: aufteilen + Platzhalter + Zeilenumbruch
    const sock = dgram.createSocket('udp4');
    const got = [];
    sock.on('message', m => got.push(oscDecode(m)[0][1][0]));
    await new Promise(r => sock.bind(0, '127.0.0.1', r));
    g.osc.configure('127.0.0.1', sock.address().port);
    g.osc.lastChat = 0;
    await g.oscSend('chatbox', { text: 'In {welt}/nhallo', sound: '1' });
    await g.oscSend('chatbox', { clear: '1' });
    await U.sleep(3600);
    sock.close();
    assert.deepStrictEqual(got.slice(0, 2), ['In Pug\nhallo', '']);
});


test('Auto-Update: neueste Version finden, Windows installieren, Android öffnen', async () => {
    const { newer } = require('../backend/updater');
    assert.ok(newer('1.2.10', '1.2.9') && newer('2.0.0', '1.9.9') && !newer('1.2.1', '1.2.1') && !newer('1.2.0', '1.2.1'));
    const http = require('http');
    const asset = (n, sz) => ({ name: n, size: sz, browser_download_url: 'https://github.com/x/releases/download/t/' + n });
    const releases = [
        { tag_name: 'vrc-nexus-v2100.0.1', draft: false, prerelease: true, assets: [] },                       // Vorabversion → ignorieren
        { tag_name: 'vrc-nexus-v2099.3.0', draft: false, prerelease: false, assets: [asset('Nexus-Pet-1.0.0.apk', 16), asset('VRC-Nexus-Watch-2099.3.0-wearos.apk', 14)] },   // 6.2.1: nur Uhr-App + Nexus Pet da → Handy wartet
        { tag_name: 'vrc-nexus-v2099.2.0', draft: false, prerelease: false, assets: [asset('Nexus-Pet-1.0.0.apk', 16), asset('VRC-Nexus-2099.2.0-android.apk', 13), asset('VRC-Nexus-Watch-2099.2.0-wearos.apk', 15)] },     // Windows-Setup noch nicht hochgeladen; Uhr-APK nach der Handy-APK
        { tag_name: 'anderes-v100.0.0', draft: false, prerelease: false, assets: [] },                         // anderes Projekt → ignorieren
        { tag_name: 'vrc-nexus-v2099.1.0', draft: false, prerelease: false, body: '## Neu\n**Mehr**', html_url: 'https://github.com/x/releases/tag/vrc-nexus-v2099.1.0',
          published_at: '2026-11-13T10:00:00Z', assets: [asset('VRC-Nexus-2099.1.0-Setup.exe', 10), asset('VRC-Nexus-2099.1.0-Setup.exe.sig', 1), asset('VRC-Nexus-2099.1.0-portable.exe', 11), asset('VRC-Nexus-2099.1.0-portable.exe.sig', 1), asset('VRC-Nexus-2099.1.0-android.apk', 12)] },   // 9.4: mit Signaturen
        { tag_name: 'vrc-nexus-v2099.0.9', draft: false, prerelease: false, assets: [] },
    ];
    const srv = http.createServer((req, res) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(req.url.startsWith('/repos/ghostnode-labs/vrc_nexus/releases') ? releases : [])); });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    process.env.NEXUS_UPDATE_API = 'http://127.0.0.1:' + srv.address().port;
    const { NexusApp } = require('../backend/app');
    const calls = [];
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir(), installUpdate: async (a, p) => { p('50 %'); calls.push(a.setup.name); } } });
    app.game.osc.stopListen();
    const st = await app.updater.check();
    assert.strictEqual(st.version, '2099.1.0');           // 2099.2.0 hat noch kein Setup → Windows bekommt 2099.1.0 (kein „Datei fehlt“)
    assert.ok(st.available && st.assets.setup && st.assets.apk && st.assets.portable);
    assert.ok((await app.post({ act: 'update_check' }, {})).msg.includes('2099.1.0'));
    const r = await app.post({ act: 'update_install' }, {});
    assert.ok(r.msg.includes('2099.1.0') && calls[0] === 'VRC-Nexus-2099.1.0-Setup.exe');
    // Android: Download öffnen statt installieren
    const opened = [];
    const db2 = await openDatabase(null);
    const mob = new NexusApp({ db: db2, crypt: { encrypt: s => s, decrypt: s => s }, mobile: true, host: { userData: os.tmpdir(), openExternal: u => opened.push(u) } });
    mob.game.osc.stopListen();
    await mob.updater.check();
    assert.strictEqual(mob.updater.status().platform, 'android');
    assert.strictEqual(mob.updater.status().version, '2099.2.0');     // Android hat seine APK schon
    await mob.updater.install();
    assert.ok(opened[0].endsWith('VRC-Nexus-2099.2.0-android.apk'));   // 6.2.1: nie die Wear-OS-APK
    srv.close(); app.tools.stop(); mob.tools.stop();
    delete process.env.NEXUS_UPDATE_API;
});

test('1.3: Parameter-Erkennung, Makros, Kamera, Automatik, Sprache, Rückblick', async () => {
    const { NexusApp } = require('../backend/app');
    const { parse } = require('../backend/macros');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx13-'));
    const U1 = 'usr_11111111-2222-3333-4444-555555555555', A = 'avtr_aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    fs.mkdirSync(path.join(dir, 'OSC', U1, 'Avatars'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'OSC', U1, 'Avatars', A + '.json'), '﻿' + JSON.stringify({ id: A, name: 'Fuchs', parameters: [
        { name: 'Ears', input: { type: 'Bool' }, output: { type: 'Bool' } }, { name: 'Outfit', input: { type: 'Int' }, output: { type: 'Int' } }, { name: 'VelocityX', output: { type: 'Float' } }] }));
    process.env.NEXUS_VRCHAT_DIR = dir;
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: dir } });
    app.game.osc.stopListen();
    const sent = [];
    app.game.osc.send = async (a, ...x) => { sent.push(a + ' ' + JSON.stringify(x)); };
    app.game.osc.chatbox = async t => { sent.push('/chatbox/input ' + t); };
    app.game.osc.avatarId = A;
    app.game.osc.params = { Ears: true };
    // Parameter
    const pl = await app.post({ act: 'client_params' }, {});
    assert.strictEqual(pl.avatar.name, 'Fuchs');
    assert.deepStrictEqual(pl.params.map(p => p.name + ':' + p.type + ':' + p.builtin), ['Ears:bool:false', 'Outfit:int:false', 'VelocityX:float:true']);
    await app.post({ act: 'client_param_fav', avatar: A, name: 'Outfit' }, {});
    assert.strictEqual((await app.post({ act: 'client_params' }, {})).params[0].name, 'Outfit');
    // Makros
    assert.throws(() => parse('blub 1'), /Unbekannter Schritt/);
    assert.strictEqual(parse('param Hue = 0,5\nwait 1,5')[1].s, 1.5);
    await app.macros.run('param Ears = 0\ncam Zoom 80\ncam Capture\nchatbox Hallo {name}');
    assert.ok(sent.includes('/avatar/parameters/Ears [false]') && sent.includes('/usercamera/Zoom [{"float":80}]') && sent.includes('/usercamera/Capture [true]'), sent.join(' | '));
    // Kamera-Vorlage
    app.game.osc.cam = { Zoom: 60, Pose: [1, 2, 3, 0, 90, 0] };
    await app.post({ act: 'cam_preset_save', name: 'Porträt' }, {});
    sent.length = 0;
    await app.post({ act: 'cam_preset_load', name: 'Porträt' }, {});
    assert.ok(sent.some(x => x.startsWith('/usercamera/Pose')), sent.join(' | '));
    // Automatik: Begrüßung bei neuem Spieler
    await app.post({ act: 'auto_save', name: 'Hallo', trigger: 'player_join', arg: 'all', script: 'chatbox Hi {spieler_name}!', cooldown: 0 }, {});
    app.game.state.running = true;
    sent.length = 0;
    app.auto.onGameEvent({ ts: Math.floor(Date.now() / 1000), kind: 'player_join', player_id: 'usr_x', player_name: 'Neko' });
    await U.sleep(50);
    assert.ok(sent.includes('/chatbox/input Hi Neko!'), sent.join(' | '));
    // AFK an/aus über OSC
    await app.post({ act: 'auto_save', name: 'AFK', trigger: 'afk_on', script: 'chatbox AFK', cooldown: 0 }, {});
    sent.length = 0;
    app.auto.onOsc('/avatar/parameters/AFK', [true]);
    await U.sleep(50);
    assert.ok(sent.includes('/chatbox/input AFK'));
    // Sprache: Ersatz-Programm statt whisper.cpp
    const fake = path.join(dir, 'fakewhisper.js');
    fs.writeFileSync(fake, '#!/usr/bin/env node\nconsole.log("[00:00:00.000 --> 00:00:01.000]  Hallo Welt");\n');
    fs.chmodSync(fake, 0o755);
    if (process.platform !== 'win32') {
        process.env.NEXUS_WHISPER_BIN = fake;
        app.speech.saveCfg({ enabled: '1', prefix: '' });
        sent.length = 0;
        const wav = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(3000)]);
        const r = await app.post({ act: 'speech_transcribe', audio: wav.toString('base64') }, {});
        assert.strictEqual(r.text, 'Hallo Welt');
        assert.ok(sent.includes('/chatbox/input Hallo Welt'), sent.join(' | '));
        delete process.env.NEXUS_WHISPER_BIN;
        // 1.7.5: Paket mit veraltetem „main“ + „whisper-cli“ → whisper-cli wird genommen; nur „main“ → verständliche Meldung
        const rel = path.join(app.speech.dir(), 'bin', 'Release');
        fs.mkdirSync(rel, { recursive: true });
        fs.writeFileSync(path.join(rel, 'main'), '#!/usr/bin/env node\nconsole.error("WARNING: The binary main is deprecated. Please use whisper-cli instead.");process.exit(1);\n', { mode: 0o755 });
        fs.writeFileSync(path.join(rel, 'whisper-cli'), '#!/usr/bin/env node\nconsole.log("Hallo aus whisper-cli");\n', { mode: 0o755 });
        fs.writeFileSync(app.speech.modelPath('tiny'), 'x');
        app.speech.saveCfg({ enabled: '1', prefix: '', model: 'tiny' });
        assert.strictEqual(path.basename(app.speech.binPath()), 'whisper-cli');
        const r2 = await app.post({ act: 'speech_transcribe', audio: wav.toString('base64') }, {});
        assert.strictEqual(r2.text, 'Hallo aus whisper-cli');
        fs.rmSync(path.join(rel, 'whisper-cli'));
        assert.strictEqual(path.basename(app.speech.binPath()), 'main');
        await assert.rejects(app.post({ act: 'speech_transcribe', audio: wav.toString('base64') }, {}), /veraltet/);
        fs.rmSync(path.join(app.speech.dir(), 'bin'), { recursive: true, force: true });
    }
    // Rückblick & Startseite
    const now = Math.floor(Date.now() / 1000);
    app.game.store([{ ts: now - 3600, kind: 'world_join', world_id: 'wrld_1', world_name: 'Testwelt' }, { ts: now - 3000, kind: 'player_join', player_id: 'usr_y', player_name: 'Luna' }, { ts: now - 600, kind: 'world_leave' }]);
    const rc = await app.post({ act: 'ins_recap', days: 7 }, {});
    assert.strictEqual(rc.top_worlds[0].name, 'Testwelt');
    assert.ok(rc.playtime >= 2900 && rc.top_people[0].name === 'Luna');
    const home = await app.post({ act: 'home_data' }, {});
    assert.ok(Array.isArray(home.macros) && home.friends && home.cam);
    // 1.6: Daten der neuen Widgets
    assert.ok(Array.isArray(home.events) && Array.isArray(home.anniv) && Array.isArray(home.rules) && Array.isArray(home.osclog) && home.coll && 'week' in home && 'stream' in home);
    // OSC-Log: Kategorien, nur Änderungen, Drosselung, Gesendetes
    const { category } = require('../backend/osclog');
    assert.deepStrictEqual(['/avatar/change', '/avatar/parameters/Ears', '/avatar/parameters/Outfit', '/avatar/parameters/Hue', '/avatar/parameters/VelocityX', '/avatar/parameters/GestureLeft', '/avatar/parameters/AFK', '/usercamera/Zoom', '/chatbox/input', '/input/Jump', '/foo']
        .map((a, i) => category(a, [[A, true, 3, 0.5, 0.1, 2, true, 50, 'x', 1, 1][i]])), ['avatar', 'toggle', 'int', 'float', 'motion', 'gesture', 'state', 'camera', 'chatbox', 'input', 'other']);
    const L = app.osclog;
    L.buf = [];
    L.add('in', '/avatar/parameters/Ears', [true]); L.add('in', '/avatar/parameters/Ears', [true]); L.add('in', '/avatar/parameters/Ears', [false]);
    for (let i = 0; i < 5; i++) L.add('in', '/avatar/parameters/VelocityX', [i / 10]);
    L.add('out', '/chatbox/input', ['Hi', true, false]);
    const ql = L.query({ range: 'live' });
    assert.strictEqual(ql.counts.toggle, 2);
    assert.strictEqual(ql.counts.motion, 1);
    assert.strictEqual(ql.items[0].d, 'out');
    assert.deepStrictEqual(ql.items.find(e => e.c === 'toggle').p, true);
    L.flush();
    assert.ok(L.query({ range: 'today' }).total >= 4);
    app.tools.stop();
    delete process.env.NEXUS_VRCHAT_DIR;
});

test('1.4: Stream-Bot (Twitch-Zeilen, Punkte, Befehle, Belohnungen), Cloud-Sicherung, OBS-Zugriff', async () => {
    const { NexusApp } = require('../backend/app');
    const { CloudBackup } = require('../backend/cloudbackup');
    const http = require('http');
    const db = await openDatabase(null);
    const crypt = { encrypt: s => 'x' + Buffer.from(s).toString('base64'), decrypt: s => Buffer.from(s.slice(1), 'base64').toString() };
    const app = new NexusApp({ db, crypt, host: { userData: os.tmpdir() } });
    app.game.osc.stopListen();
    const sent = [];
    app.game.osc.send = async (a, ...x) => { sent.push(a + ' ' + JSON.stringify(x)); };
    const sb = app.stream;
    const said = [];
    sb.twSend = t => { said.push(t); return true; };
    sb.saveCfg({ greet: '1', p_per_msg: 2, p_msg_cooldown: 0 });
    // echte Twitch-IRC-Zeile mit Tags
    sb.twLine('@badges=moderator/1;display-name=ModKatze;mod=1;user-id=42 :modkatze!m@m.tmi.twitch.tv PRIVMSG #luna :Hallo!');
    sb.twLine('@badges=;display-name=FoxFan;mod=0;user-id=7 :foxfan!f@f.tmi.twitch.tv PRIVMSG #luna :!punkte');
    await U.sleep(20);
    assert.ok(said.includes('Willkommen ModKatze! 👋'), said.join(' | '));
    assert.ok(said.some(t => /^FoxFan hat 2 Punkte\./.test(t)), said.join(' | '));
    sb.twLine('@badges=moderator/1;display-name=ModKatze;mod=1;user-id=42 :modkatze!m@m.tmi.twitch.tv PRIVMSG #luna :!addpunkte foxfan 100');
    await U.sleep(20);
    assert.strictEqual(sb.findUser('foxfan').a.p, 102);       // 2 (eine Nachricht) + 100
    // Belohnung → Makro → OSC
    const c = sb.cfg();
    c.rewards = [{ name: 'ohren', cost: 50, script: 'param Ears = 1', cooldown: 0, response: '{user} löst ein ({kosten})' }];
    sb.writeCfg(c);
    sb.twLine('@badges=;display-name=FoxFan;mod=0;user-id=7 :foxfan!f@f.tmi.twitch.tv PRIVMSG #luna :!ohren');
    await U.sleep(50);
    assert.ok(sent.includes('/avatar/parameters/Ears [1]'), sent.join(' | '));
    assert.strictEqual(sb.findUser('foxfan').a.p, 102 + 2 - 50);
    assert.ok(said.includes('FoxFan löst ein (50)'), said.join(' | '));
    // zu wenig Punkte → nichts passiert
    sent.length = 0;
    sb.twLine('@badges=;display-name=Arm;mod=0;user-id=9 :arm!a@a.tmi.twitch.tv PRIVMSG #luna :!ohren');
    await U.sleep(30);
    assert.ok(!sent.length && said.some(t => /kostet 50/.test(t)));
    // nicht-Mod darf keine Punkte vergeben
    sb.twLine('@badges=;display-name=Arm;mod=0;user-id=9 :arm!a@a.tmi.twitch.tv PRIVMSG #luna :!addpunkte arm 9999');
    await U.sleep(20);
    assert.ok(sb.findUser('arm').a.p < 100);
    // Befehls-Baukasten: nur Abonnenten, Wert aus dem Chat → Avatar-Parameter, Hilfe ohne Wert, keine eingeschleusten Schritte
    const c2 = sb.cfg();
    c2.commands.push({ name: 'farbe', aliases: 'color', perm: 'sub', cost: 0, cooldown: 0, user_cooldown: 0, script: 'param Color = {1}', response: 'Farbe {1}', usage: '<0–7>' });
    sb.writeCfg(c2);
    sent.length = 0; said.length = 0;
    sb.twLine('@badges=;display-name=Normalo;mod=0;user-id=11 :normalo!n@n.tmi.twitch.tv PRIVMSG #luna :!farbe 3');
    await U.sleep(30);
    assert.ok(!sent.length, 'ohne Abo darf nichts passieren');
    sb.twLine('@badges=subscriber/3;display-name=Abo;mod=0;user-id=12 :abo!a@a.tmi.twitch.tv PRIVMSG #luna :!color 4');
    await U.sleep(30);
    assert.ok(sent.includes('/avatar/parameters/Color [4]'), sent.join(' | '));
    sb.twLine('@badges=subscriber/3;display-name=Abo;mod=0;user-id=12 :abo!a@a.tmi.twitch.tv PRIVMSG #luna :!farbe');
    await U.sleep(30);
    assert.ok(said.some(t => /So geht's: !farbe <0–7>/.test(t)), said.join(' | '));
    assert.ok(!/[\r\n;]/.test(sb.fillScript('param Color = {1}', { 1: '5;\nwebhook http://x' })));
    const plain = Buffer.from('SQLite format 3\0' + 'x'.repeat(5000));
    const blob = CloudBackup.seal(plain, 'Passwort123');
    assert.ok(!blob.includes(Buffer.from('xxxxxxxx')));
    assert.ok(CloudBackup.open(blob, 'Passwort123').equals(plain));
    assert.throws(() => CloudBackup.open(blob, 'falsch!!'), /Falsches/);
    blob[blob.length - 3] ^= 1;
    assert.throws(() => CloudBackup.open(blob, 'Passwort123'), /Falsches/);
    // OBS-Seiten: ohne Stream-Deck-Schnittstelle erreichbar, fremde Webseiten nicht
    app.settings.save({ 'int.api': false, 'int.obs': true, 'int.api_port': 17991 });
    app.tools.api.apply();
    await U.sleep(100);
    const tok = app.settings.get('int.api_token');
    const get = (p, origin) => new Promise(res => http.get({ host: '127.0.0.1', port: 17991, path: p, headers: origin ? { Origin: origin } : {} }, r => { r.resume(); res(r.statusCode); }));
    assert.strictEqual(await get('/obs.json?token=' + tok), 200);
    assert.strictEqual(await get('/chat.json?token=' + tok, 'http://127.0.0.1:17991'), 200);
    assert.strictEqual(await get('/obs.json?token=' + tok, 'https://boese.example'), 403);
    assert.strictEqual(await get('/api/state?token=' + tok), 403);       // Stream-Deck-Teil bleibt aus
    assert.strictEqual(await get('/obs.json?token=falsch'), 401);
    app.tools.api.stop(); sb.stop(); app.tools.stop();
});

test('5.4: Client-API über WebSocket – Anmeldung, Status, Aktionen, Ereignisse, Grenzen (nur lokal)', async () => {
    const { NexusApp } = require('../backend/app');
    const { frame } = require('../backend/wsapi');
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir() } });
    app.game.osc.stopListen();
    app.settings.save({ 'int.api': true, 'int.api_port': 17993 });
    app.tools.api.apply();
    await U.sleep(100);
    const tok = app.settings.get('int.api_token');
    const open = q => new Promise((ok, bad) => { const ws = new WebSocket('ws://127.0.0.1:17993/ws' + q); const msgs = []; ws.onmessage = e => msgs.push(JSON.parse(e.data)); ws.onopen = () => ok({ ws, msgs }); ws.onerror = () => bad(new Error('WS-Fehler')); });
    const wait = async (msgs, pred) => { for (let i = 0; i < 60; i++) { const m = msgs.find(pred); if (m) return m; await U.sleep(50); } throw new Error('keine Antwort'); };
    try {
        // ohne Schlüssel: nur hello, sonst Hinweis
        const a = await open('');
        const w = await wait(a.msgs, m => m.event === 'welcome');
        assert.strictEqual(w.data.authed, false); assert.ok(w.data.topics.includes('heart'));
        a.ws.send(JSON.stringify({ id: 1, op: 'state' }));
        assert.match((await wait(a.msgs, m => m.id === 1)).error, /anmelden/);
        a.ws.send(JSON.stringify({ id: 2, op: 'auth', token: tok }));
        assert.strictEqual((await wait(a.msgs, m => m.id === 2)).ok, true);
        a.ws.send(JSON.stringify({ id: 3, op: 'state' }));
        const st = await wait(a.msgs, m => m.id === 3);
        assert.ok(st.ok && st.result.version && st.result.game);
        a.ws.send(JSON.stringify({ id: 4, op: 'action', action: 'gibtsnicht' }));
        assert.match((await wait(a.msgs, m => m.id === 4)).error, /Unbekannte Aktion/);
        a.ws.send(JSON.stringify({ id: 5, op: 'subscribe', topics: ['game', 'heart', 'quatsch'] }));
        assert.deepStrictEqual((await wait(a.msgs, m => m.id === 5)).result.topics.sort(), ['game', 'heart']);
        await wait(a.msgs, m => m.event === 'game');
        app.game.state.worldName = 'Testwelt'; app.game.state.running = true;
        const ev = await wait(a.msgs, m => m.event === 'game' && m.data.world === 'Testwelt');
        assert.strictEqual(ev.data.running, true);
        // 5.4: neue Stream-Deck-Aktionen über dieselbe Schnittstelle
        a.ws.send(JSON.stringify({ id: 6, op: 'action', action: 'sleep' }));
        const sl = await wait(a.msgs, m => m.id === 6);
        assert.ok(sl.ok && sl.result.value === true && app.comfort.sleep, 'Schlafmodus an');
        a.ws.send(JSON.stringify({ id: 7, op: 'action', action: 'sleep' }));
        assert.strictEqual((await wait(a.msgs, m => m.id === 7)).result.value, false);
        assert.ok(!app.comfort.sleep, 'Schlafmodus wieder aus');
        a.ws.send(JSON.stringify({ id: 8, op: 'action', action: 'avpreset', params: { id: 'gibtsnicht' } }));
        const ap = await wait(a.msgs, m => m.id === 8);
        assert.strictEqual(ap.ok, false); assert.doesNotMatch(ap.error, /\b8\b/, 'params.id statt Anfragenummer');
        a.ws.send(JSON.stringify({ id: 9, op: 'action', action: 'watch_find' }));
        assert.ok((await wait(a.msgs, m => m.id === 9)).ok, 'Uhr finden');
        const st2 = app.tools.apiState();
        assert.ok(st2.comfort && st2.watch && st2.avpresets, 'neue Felder im Status');
        a.ws.send('kein json');
        await wait(a.msgs, m => m.error === 'Ungültiges JSON.');
        a.ws.close();
        // falscher Schlüssel → Verbindung zu
        const b = await open('?token=falsch');
        const closed = new Promise(r => { b.ws.onclose = r; });
        b.ws.send(JSON.stringify({ id: 1, op: 'auth', token: 'falsch' }));
        await closed;
        // Browser-Seiten (Origin) und unmaskierte Frames werden abgewiesen
        const net = require('net');
        const raw = (head, extra) => new Promise(r => { const c = net.connect(17993, '127.0.0.1', () => { c.write(head); if (extra) setTimeout(() => c.write(extra), 50); }); let d = ''; c.on('data', x => { d += x.toString('latin1'); }); c.on('close', () => r(d)); setTimeout(() => { c.destroy(); r(d); }, 800); });
        const hs = o => 'GET /ws?token=' + tok + ' HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n' + (o || '') + '\r\n';
        assert.match(await raw(hs('Origin: https://boese.example\r\n')), /403/);
        const r2 = await raw(hs(), frame(1, Buffer.from('{"op":"ping"}')));   // Server-Frame-Form = unmaskiert → Protokollfehler
        assert.match(r2, /101 Switching/); assert.ok(r2.includes('\x88'), 'Close-Frame nach unmaskierter Nachricht');
    } finally { app.tools.api.stop(); app.tools.stop(); }
});

test('5.5: Oberfläche 2.0 – Schriften, eigene Schrift-Datei (nur Schriften, max. 3 MB), Darstellungs-Einstellungen', async () => {
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir() } });
    app.game.osc.stopListen();
    const up = buf => app.post({ act: 'ui_font_upload' }, { file: { buffer: buf, name: 'x' } });
    await assert.rejects(up(Buffer.from('<script>alert(1)</script>')), /Schrift-Datei/);
    await assert.rejects(up(Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(3 * 1048576)])), /zu groß/);
    const r = await up(Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(200)]));
    assert.strictEqual(r.settings['ui.font'], 'custom'); assert.match(r.settings['ui.font_file'], /^local:\d+$/);
    const f = await app.handle({ method: 'GET', query: new URLSearchParams('uifont=1') });
    assert.strictEqual(f.status, 200); assert.strictEqual(f.headers['Content-Type'], 'font/woff2');
    await assert.rejects(app.post({ act: 'tools_settings_save', data: JSON.stringify({ 'ui.font_file': 'https://boese.example/x.ttf' }) }, {}), /ungültig/);
    const s = await app.post({ act: 'tools_settings_save', data: JSON.stringify({ 'ui.density': 'compact', 'ui.radius': 99, 'ui.cvd': 'quatsch', 'ui.text_size': 120 }) }, {});
    assert.strictEqual(s.settings['ui.density'], 'compact'); assert.strictEqual(s.settings['ui.cvd'], 'none'); assert.strictEqual(s.settings['ui.text_size'], 120);
    assert.ok(s.settings['ui.radius'] <= 18, 'Ecken begrenzt');
    const c = await app.post({ act: 'ui_font_clear' }, {});
    assert.strictEqual(c.settings['ui.font'], 'default'); assert.strictEqual((await app.handle({ method: 'GET', query: new URLSearchParams('uifont=1') })).status, 404);
});

test('5.6: Lizenzen 2.0 – Sperrliste der Webseite gilt überall, eigene Lizenz, Ablauf-Erinnerung, Verlängern, Abgleich (nur Mocks)', async () => {
    const http = require('http');
    const { NexusApp } = require('../backend/app');
    const { hashId } = require('../backend/nsfw');
    const OWNER = 'usr_' + 'e'.repeat(8) + '-1111-2222-3333-444444444444', FRIEND = 'usr_' + 'f'.repeat(8) + '-1111-2222-3333-444444444444';
    process.env.NEXUS_OWNER_HASH = hashId(OWNER);
    const site = { revoked: [], synced: null, checks: 0 };
    const srv = http.createServer((req, res) => {
        let b = ''; req.on('data', d => b += d); req.on('end', () => {
            const j = b ? JSON.parse(b) : {}, a = new URL(req.url, 'http://x').searchParams.get('a');
            res.setHeader('Content-Type', 'application/json');
            if (a === 'revoked') return res.end(JSON.stringify({ ids: site.revoked }));
            if (a === 'check') { site.checks++; return res.end(JSON.stringify({ valid: true, reason: '' })); }
            if (a === 'sync') { site.synced = j; return res.end(JSON.stringify({ count: j.entries.length, revoked: site.revoked })); }
            res.statusCode = 400; res.end('{}');
        });
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    process.env.NEXUS_LIC_BASE = 'http://127.0.0.1:' + srv.address().port;
    const alerts = [];
    const mk = async uid => {
        const db = await openDatabase(null);
        const app = new NexusApp({ db, crypt: { encrypt: s => 'E:' + s, decrypt: s => String(s).replace(/^E:/, '') }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-560-')) } });
        app.game.osc.stopListen();
        app.vrc.account = () => ({ vrc_id: uid, me: {} });
        app.tools.alert = (t, b) => alerts.push(b);
        return app;
    };
    try {
        const own = await mk(OWNER), fr = await mk(FRIEND);
        const kp = await own.post({ act: 'nsfw_admin_keypair' }, {});
        const iss = await own.post({ act: 'nsfw_admin_issue', uid: FRIEND, name: 'Foxy', days: '10', features: 'supporter,creator,beta' }, {});
        assert.deepStrictEqual(iss.items[0].f, ['supporter', 'creator', 'beta'], 'neue Rollen Creator & Beta');
        fr.nsfw.trusted.push(kp.pub);
        await fr.post({ act: 'nsfw_unlock', token: iss.token }, {});
        let l = (await fr.post({ act: 'lic_get' }, {})).license;
        assert.strictEqual(l.status, 'expiring'); assert.strictEqual(l.days_left, 10); assert.deepStrictEqual(l.role_names, ['Supporter', 'Creator', 'Beta-Tester']);
        // Erinnerung genau einmal je Stufe
        fr.license.remind(); fr.license.remind();
        assert.strictEqual(alerts.filter(a => /läuft in 10 Tagen ab/.test(a)).length, 1, 'Erinnerung 14 Tage vorher, nur einmal');
        // Abgleich: Besitzer meldet Schlüssel, fremde Apps dürfen das nicht
        const sy = await own.post({ act: 'lic_sync' }, {});
        assert.strictEqual(sy.synced, 1); assert.strictEqual(site.synced.entries[0].uid, FRIEND); assert.ok(/^NXK1\./.test(site.synced.key), 'kurzlebiger Besitzer-Schlüssel');
        assert.ok(!JSON.stringify(site.synced).includes(JSON.parse(own.db.setting('nsfw_owner_key', '').replace(/^E:/, '')).priv), 'privater Schlüssel geht nie raus');
        await assert.rejects(fr.post({ act: 'lic_sync' }, {}), /Besitzer/);
        // Verlängern: gleiche ID, neues Datum
        const ex = await own.post({ act: 'nsfw_admin_extend', id: iss.entry.id, days: 90 }, {});
        assert.ok(ex.entry.exp > iss.entry.exp + 89 * 86400);
        await fr.post({ act: 'nsfw_unlock', token: ex.token }, {});
        l = (await fr.post({ act: 'lic_get' }, {})).license;
        assert.strictEqual(l.status, 'ok'); assert.strictEqual(l.id, iss.entry.id);
        // Sperre auf der Webseite → gilt nach dem Abgleich auch in der App des Freundes
        site.revoked = [iss.entry.id];
        await fr.post({ act: 'lic_refresh' }, {});
        l = (await fr.post({ act: 'lic_get' }, {})).license;
        assert.strictEqual(l.status, 'revoked', 'Web-Sperre wirkt überall');
        assert.strictEqual((await fr.post({ act: 'nsfw_state' }, {})).access.key, false, 'Rollen weg');
        // Abgleich übernimmt Web-Sperren in die Liste der Besitzerin
        const sy2 = await own.post({ act: 'lic_sync' }, {});
        assert.ok(own.nsfw.issued()[0].revoked, 'Sperre aus der Webseite übernommen');
        assert.ok(sy2.synced >= 1);
        const before = site.checks;   // 9.9: der 6-h-Abgleich prüft (mit Gerät) jetzt auch selbst
        const ck = await fr.post({ act: 'lic_check' }, {});
        assert.ok(ck.online && site.checks === before + 1, 'Online-Prüfung (genau einmal, kein zweiter Aufruf durch den Abgleich danach)');
    } finally { delete process.env.NEXUS_LIC_BASE; delete process.env.NEXUS_OWNER_HASH; srv.close(); }
});

test('8.4: Tags vergeben – signierte Schlüssel, Zustellung per Abgleich + a=mine, Entziehen, optische Tags ohne Rechte, Besitzer nicht vergebbar (nur Mocks)', async () => {
    const http = require('http');
    const { NexusApp } = require('../backend/app');
    const { hashId } = require('../backend/nsfw');
    const id = c => 'usr_' + c.repeat(8) + '-1111-2222-3333-444444444444';
    const OWNER = id('a'), FRIEND = id('b'), OTHER = id('c'), MODP = id('d');
    process.env.NEXUS_OWNER_HASH = hashId(OWNER);
    // Mock der Webseite: speichert beim Abgleich die mitgeschickten Schlüssel, „mine“ gibt nur die des Kontos zum Token heraus
    const site = { revoked: [], rows: {}, syncs: 0, mineCalls: 0, accounts: { tokF: FRIEND, tokO: OTHER, tokM: MODP } };
    const srv = http.createServer((req, res) => {
        let b = ''; req.on('data', d => b += d); req.on('end', () => {
            const j = b ? JSON.parse(b) : {}, a = new URL(req.url, 'http://x').searchParams.get('a');
            res.setHeader('Content-Type', 'application/json');
            if (a === 'revoked') return res.end(JSON.stringify({ ids: site.revoked.concat(Object.values(site.rows).filter(r => r.revoked).map(r => r.id)) }));
            if (a === 'sync') { site.syncs++; for (const e of j.entries) site.rows[e.id] = { id: e.id, uid: e.uid, f: e.f, revoked: e.revoked, token: e.token || '' }; return res.end(JSON.stringify({ count: j.entries.length, revoked: site.revoked })); }
            if (a === 'mine') {
                site.mineCalls++;
                const uid = site.accounts[j.token];
                if (!uid) { res.statusCode = 401; return res.end(JSON.stringify({ error: 'Nicht angemeldet.' })); }
                return res.end(JSON.stringify({ keys: Object.values(site.rows).filter(r => r.uid === uid && !r.revoked && r.token).map(r => ({ id: r.id, token: r.token })).concat(site.extra || []) }));
            }
            res.statusCode = 400; res.end('{}');
        });
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    process.env.NEXUS_LIC_BASE = 'http://127.0.0.1:' + srv.address().port;
    const alerts = [];
    const mk = async (uid, tok) => {
        const db = await openDatabase(null);
        const app = new NexusApp({ db, crypt: { encrypt: s => 'E:' + s, decrypt: s => String(s).replace(/^E:/, '') }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-840-')) } });
        app.game.osc.stopListen();
        app.vrc.account = () => ({ vrc_id: uid, me: {} });
        app.tools.alert = (t, b) => alerts.push(b);
        if (tok) app.account.current = () => ({ token: tok, account: { vrc_id: uid } });
        return app;
    };
    try {
        const own = await mk(OWNER), fr = await mk(FRIEND, 'tokF'), other = await mk(OTHER, 'tokO'), modp = await mk(MODP, 'tokM');
        const kp = await own.post({ act: 'nsfw_admin_keypair' }, {});
        for (const a of [fr, other, modp]) a.nsfw.trusted.push(kp.pub);
        // Besitzer/Besitzerin ist kein vergebbares Tag, auch nicht für das Besitzer-Konto selbst
        for (const bad of ['owner', 'supporter,besitzerin', 'Besitzer', 'admin']) await assert.rejects(own.post({ act: 'nsfw_admin_issue', uid: FRIEND, features: bad }, {}), /kein vergebbares Tag/);
        await assert.rejects(own.post({ act: 'nsfw_admin_issue', uid: OWNER, features: 'vip' }, {}), /Besitzer-Konto/);
        await assert.rejects(fr.post({ act: 'nsfw_admin_issue', uid: OTHER, features: 'vip' }, {}), /Nur für den Besitzer/);
        // Vergeben: Rolle + optische Tags → signierter NXK1-Schlüssel, unbekannte Tags fallen weg
        const iss = await own.post({ act: 'nsfw_admin_issue', uid: FRIEND, name: 'Foxy', days: '30', note: 'Discord foxy', features: 'creator,vip,partner,quatsch' }, {});
        assert.match(iss.token, /^NXK1\./); assert.deepStrictEqual(iss.entry.f, ['creator', 'vip', 'partner']); assert.ok(iss.deliver, 'ohne Moderator: automatisch zustellbar');
        assert.ok(!fr.nsfw.check(iss.token, FRIEND).error, 'Signatur gültig'); assert.match(fr.nsfw.check(iss.token, OTHER).error, /anderen VRChat-Konto/);
        assert.ok(!JSON.stringify((await own.post({ act: 'nsfw_state' }, {})).issued).includes(iss.token), 'Oberfläche bekommt die Schlüssel selbst nicht');
        // Moderator: signiert, aber nie automatisch zugestellt (Nexus-Konten ohne VRChat-Nachweis)
        const issM = await own.post({ act: 'nsfw_admin_issue', uid: MODP, name: 'Moddy', days: '0', features: 'mod,event' }, {});
        assert.strictEqual(issM.deliver, false); assert.match(issM.msg, /selbst weitergeben/);
        // Abgleich schickt die Schlüssel mit (außer Moderator), privater Schlüssel nie
        await own.post({ act: 'lic_sync' }, {});
        assert.strictEqual(site.rows[iss.entry.id].token, iss.token, 'Sync enthält den signierten Schlüssel');
        assert.strictEqual(site.rows[issM.entry.id].token, '', 'Moderator-Schlüssel geht nicht zur Zustellung raus');
        // Empfänger holt per „mine“ – ohne etwas einzutippen
        assert.strictEqual((await fr.post({ act: 'nsfw_state' }, {})).access.key, false);
        let r = await fr.post({ act: 'lic_fetch' }, {});
        assert.match(r.msg, /Neue Tags erhalten: Creator, VIP, Partner/);
        assert.ok(alerts.some(a => /Neue Tags erhalten/.test(a)), 'Hinweis');
        let l = r.license;
        assert.deepStrictEqual(l.tags, ['creator', 'vip', 'partner']); assert.deepStrictEqual(l.roles, ['creator'], 'Rechte-Rollen nur aus ROLES');
        let acc = (await fr.post({ act: 'nsfw_state' }, {})).access;
        assert.ok(acc.key); assert.deepStrictEqual(acc.roles, ['creator']); assert.deepStrictEqual(acc.tags, ['creator', 'vip', 'partner']);
        assert.strictEqual(acc.mod, false, 'optische Tags geben keine Moderator-Rechte'); assert.strictEqual(acc.unlocked, false, 'Tags ersetzen keine 18+-Freigabe');
        assert.strictEqual(fr.comm.auth().key, '', 'kein Moderator-Schlüssel an die Community');
        r = await fr.post({ act: 'lic_fetch' }, {});
        assert.match(r.msg, /Keine neuen Tags/, 'zweiter Abruf ändert nichts');
        // andere Person bekommt nichts (auch wenn der Server versehentlich einen fremden Schlüssel schicken würde)
        site.extra = [{ id: iss.entry.id, token: iss.token }];
        r = await other.post({ act: 'lic_fetch' }, {});
        assert.strictEqual((await other.post({ act: 'nsfw_state' }, {})).access.key, false, 'fremder Schlüssel wird nicht übernommen');
        site.extra = [];
        // Moderator-Person bekommt über „mine“ nichts, Eintippen bleibt möglich und gibt die Rechte wie bisher
        await modp.post({ act: 'lic_fetch' }, {});
        assert.strictEqual((await modp.post({ act: 'nsfw_state' }, {})).access.mod, false);
        await modp.post({ act: 'nsfw_unlock', token: issM.token }, {});
        acc = (await modp.post({ act: 'nsfw_state' }, {})).access;
        assert.ok(acc.mod); assert.deepStrictEqual(acc.tags, ['mod', 'event']);
        await own.post({ act: 'nsfw_admin_issue', uid: MODP, features: 'vip' }, {}); await own.post({ act: 'lic_sync' }, {});
        r = await modp.post({ act: 'lic_fetch' }, {});
        assert.ok((await modp.post({ act: 'nsfw_state' }, {})).access.mod, 'zugestellter Schlüssel ohne „mod“ ersetzt den Moderator-Schlüssel nicht'); assert.match(r.msg, /Moderator-Schlüssel bleibt aktiv/);
        // Bearbeiten: neu ausstellen ersetzt den alten Schlüssel (alter gesperrt), Empfänger bekommt den neuen
        const ed = await own.post({ act: 'nsfw_admin_issue', uid: FRIEND, days: '90', features: 'creator,artist', replace: iss.entry.id }, {});
        assert.ok(own.nsfw.issued().find(x => x.id === iss.entry.id).revoked, 'alter Schlüssel gesperrt');
        assert.strictEqual(ed.entry.name, 'Foxy', 'Name bleibt');
        await assert.rejects(own.post({ act: 'nsfw_admin_issue', uid: OTHER, features: 'vip', replace: ed.entry.id }, {}), /bleibt die Person gleich/);
        await own.post({ act: 'lic_sync' }, {});
        await fr.post({ act: 'lic_refresh' }, {});   // Start/6-h-Abgleich: Sperrliste + eigene Tags
        l = (await fr.post({ act: 'lic_get' }, {})).license;
        assert.strictEqual(l.id, ed.entry.id); assert.deepStrictEqual(l.tags, ['creator', 'artist']);
        // Verlängern: gleiche ID, neuer Schlüssel wird mitgeschickt
        const ex = await own.post({ act: 'nsfw_admin_extend', id: ed.entry.id, days: 365 }, {});
        await own.post({ act: 'lic_sync' }, {});
        assert.strictEqual(site.rows[ed.entry.id].token, ex.token);
        await fr.post({ act: 'lic_fetch' }, {});
        assert.ok((await fr.post({ act: 'lic_get' }, {})).license.days_left > 400, 'verlängerter Schlüssel übernommen');
        // Entziehen wirkt (Sperre über die Webseite)
        await own.post({ act: 'nsfw_admin_revoke', id: ed.entry.id, on: '1' }, {});
        await own.post({ act: 'lic_sync' }, {});
        assert.strictEqual(site.rows[ed.entry.id].token, '', 'gesperrter Schlüssel wird nicht mehr zugestellt');
        await fr.post({ act: 'lic_refresh' }, {});
        acc = (await fr.post({ act: 'nsfw_state' }, {})).access;
        assert.strictEqual(acc.key, false); assert.deepStrictEqual(acc.tags, [], 'Tags weg');
        assert.strictEqual((await fr.post({ act: 'lic_get' }, {})).license.status, 'revoked');
        // ungültiges Konto-Token → Fehler, nichts übernommen
        const bad = await mk(FRIEND, 'falsch'); bad.nsfw.trusted.push(kp.pub);
        await assert.rejects(bad.post({ act: 'lic_fetch' }, {}), /Nicht angemeldet/);
        // Besitzerin: Owner-Lock unverändert, holt nichts ab
        const mineBefore = site.mineCalls;
        const ol = (await own.post({ act: 'lic_get' }, {})).license;
        assert.ok(ol.owner); assert.deepStrictEqual(ol.tags, ['owner']);
        await own.post({ act: 'lic_fetch' }, {});
        assert.strictEqual(site.mineCalls, mineBefore, 'Besitzer-App fragt „mine“ nicht');
    } finally { delete process.env.NEXUS_LIC_BASE; delete process.env.NEXUS_OWNER_HASH; srv.close(); }
});

test('9.0: Lizenzen über die Webseite – Server-Schlüssel (Kreuztest mit PHP), nie Moderator/Besitzer, Spiegel in der Besitzer-App, neue Tags = Liste der Webseite (nur Mocks)', async () => {
    const http = require('http');
    const crypto = require('crypto');
    const vm = require('vm');
    const { NexusApp } = require('../backend/app');
    const { hashId, ALL_TAGS, ROLES, TAGS, SERVER_TRUSTED, TRUSTED } = require('../backend/nsfw');
    // fester TEST-Server-Schlüssel – derselbe Seed/Schlüssel steht im Test der Webseite (tools/tests/nexuslic_admin_test.php); nie der echte
    const T_SEED = crypto.createHash('sha256').update('vrc-nexus-test-server-key-do-not-use').digest();
    const T_PUB = 'MCowBQYDK2VwAyEA1vBTrGia5cJ3cr3kdXs5E6NZsTWyl4hyj24hZy71Vk4=';
    // von PHP (nl_sign, sodium) unterschrieben – muss hier ohne Änderung gültig sein
    const T_FIXTURE = 'NXK1.eyJ2IjoxLCJpZCI6IndlYjAwMDAwMDAwMSIsInVpZCI6InVzcl9iYmJiYmJiYi0xMTExLTIyMjItMzMzMy00NDQ0NDQ0NDQ0NDQiLCJmIjpbImNyZWF0b3IiLCJ2aXAiLCJ0cmFuc2xhdG9yIl0sImlhdCI6MTc2NDI4ODAwMCwiZXhwIjowLCJuIjoiVGVzdCJ9.547Q9SdnUxYz-GZdROhhotGDDMMr2vCMNJYXPBmtNTqMjVh9CUVqLbtJC6dtShKIogzhjt0G3ehosxU9AOwuAg';
    /** kanonische Tag-Liste – identisch im Test der Webseite (NL_TAGS) */
    const T_TAGS = 'supporter,mod,creator,beta,vip,partner,event,artist,translator,dev,streamer,og';
    const priv = crypto.createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), T_SEED]), format: 'der', type: 'pkcs8' });
    assert.strictEqual(crypto.createPublicKey(priv).export({ type: 'spki', format: 'der' }).toString('base64'), T_PUB, 'Test-Seed passt zum öffentlichen Test-Schlüssel');
    const b64u = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const srvSign = p => { const body = b64u(JSON.stringify(p)); return 'NXK1.' + body + '.' + b64u(crypto.sign(null, Buffer.from(body), priv)); };
    assert.strictEqual(srvSign({ v: 1, id: 'web000000001', uid: 'usr_bbbbbbbb-1111-2222-3333-444444444444', f: ['creator', 'vip', 'translator'], iat: 1764288000, exp: 0, n: 'Test' }), T_FIXTURE, 'Node und PHP unterschreiben gleich (Ed25519 deterministisch)');
    // Tags: gleiche Liste wie die Webseite, Rollen unverändert, Oberfläche = Backend, Kontrast
    assert.strictEqual(Object.keys(ALL_TAGS).join(','), T_TAGS, 'ALL_TAGS = NL_TAGS der Webseite');
    assert.deepStrictEqual(Object.keys(ROLES), ['supporter', 'mod', 'creator', 'beta'], 'Rechte-Rollen unverändert');
    for (const t of ['translator', 'dev', 'streamer', 'og']) assert.ok(TAGS[t] && !ROLES[t], t + ' ist nur optisch');
    const box = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'renderer', 'js', 'nexus-tags.js'), 'utf8'), box);
    const META = box.window.NexusTags.META;
    assert.deepStrictEqual(Object.keys(META).filter(k => k !== 'owner'), Object.keys(ALL_TAGS), 'Oberfläche kennt dieselben Tags');
    for (const [k, name] of Object.entries(ALL_TAGS)) { assert.strictEqual(META[k][1], name, 'Name ' + k); assert.strictEqual(META[k][3], ROLES[k] ? 'role' : 'look', 'Art ' + k); }
    assert.ok(!box.window.NexusTags.ISSUABLE.includes('owner') && box.window.NexusTags.ISSUABLE.join(',') === T_TAGS, 'alles außer „owner“ vergebbar');
    const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
    const cr = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    for (const [k, m] of Object.entries(META)) for (const bg of ['#0b1118', '#131d2b']) assert.ok(cr(m[2], bg) >= 4.5, 'Kontrast ' + k + ' auf ' + bg);
    const web = process.env.NEXUS_WEB_DIR && path.join(process.env.NEXUS_WEB_DIR, 'inc', 'modules', 'nexuslic.php');
    if (web && fs.existsSync(web)) {   // optional: direkt gegen den Quelltext der Webseite
        const src = fs.readFileSync(web, 'utf8'), block = src.slice(src.indexOf('const NL_TAGS'), src.indexOf('];', src.indexOf('const NL_TAGS')));
        assert.deepStrictEqual([...block.matchAll(/'(\w+)' => \['[^']+', '([^']+)', '(#[0-9a-f]{6})'\]/g)].map(m => [m[1], m[2], m[3]]), Object.keys(ALL_TAGS).map(k => [k, META[k][1], META[k][2]]), 'Webseite: gleiche Tags, Namen, Farben');
    }
    // angeheftete Schlüssel: nur gültige SPKI, nie der Test-Schlüssel
    for (const k of SERVER_TRUSTED.concat(TRUSTED)) assert.ok(crypto.createPublicKey({ key: Buffer.from(k, 'base64'), format: 'der', type: 'spki' }).asymmetricKeyType === 'ed25519');
    assert.ok(!SERVER_TRUSTED.includes(T_PUB) && !TRUSTED.includes(T_PUB), 'Test-Schlüssel ist nie angeheftet');

    const id = c => 'usr_' + c.repeat(8) + '-1111-2222-3333-444444444444';
    const OWNER = id('a'), FRIEND = id('b'), MODP = id('d');
    process.env.NEXUS_OWNER_HASH = hashId(OWNER);
    const now = Math.floor(Date.now() / 1000);
    const webKey = srvSign({ v: 1, id: 'web000000002', uid: FRIEND, f: ['supporter', 'dev', 'og'], iat: now, exp: now + 30 * 86400, n: '' });
    const site = { revoked: [], synced: [], web: [{ id: 'web000000002', uid: FRIEND, name: 'Foxy', f: ['supporter', 'dev', 'og'], iat: now, exp: now + 30 * 86400, note: 'Web', revoked: false, replaced_by: '', ext: 0, by: 'web:Ghost' }], keys: { tokF: [{ id: 'web000000002', token: webKey }] } };
    const srv = http.createServer((req, res) => {
        let b = ''; req.on('data', d => b += d); req.on('end', () => {
            const j = b ? JSON.parse(b) : {}, a = new URL(req.url, 'http://x').searchParams.get('a');
            res.setHeader('Content-Type', 'application/json');
            if (a === 'revoked') return res.end(JSON.stringify({ ids: site.revoked }));
            if (a === 'sync') { site.synced.push(j); return res.end(JSON.stringify({ count: j.entries.length, revoked: site.revoked, web: site.web, server_pub: T_PUB })); }
            if (a === 'mine') return res.end(JSON.stringify({ keys: site.keys[j.token] || [] }));
            res.statusCode = 400; res.end('{}');
        });
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    process.env.NEXUS_LIC_BASE = 'http://127.0.0.1:' + srv.address().port;
    const mk = async (uid, tok, pin = true) => {
        const db = await openDatabase(null);
        const app = new NexusApp({ db, crypt: { encrypt: s => 'E:' + s, decrypt: s => String(s).replace(/^E:/, '') }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-900-')) } });
        app.game.osc.stopListen();
        app.vrc.account = () => ({ vrc_id: uid, me: {} });
        app.tools.alert = () => {};
        if (tok) app.account.current = () => ({ token: tok, account: { vrc_id: uid } });
        if (pin) app.nsfw.serverTrusted.push(T_PUB);   // wie ein in SERVER_TRUSTED angehefteter Schlüssel
        return app;
    };
    try {
        const fr = await mk(FRIEND, 'tokF'), unpinned = await mk(FRIEND, 'tokF', false), own = await mk(OWNER), modp = await mk(MODP);
        // Kreuztest: PHP-Schlüssel gilt, Herkunft „server“
        const c = fr.nsfw.check(T_FIXTURE, FRIEND);
        assert.ok(!c.error && c.by === 'server' && c.payload.id === 'web000000001', 'PHP-signierter Schlüssel gültig');
        assert.match(unpinned.nsfw.check(T_FIXTURE, FRIEND).error, /Unterschrift ungültig/, 'ohne angehefteten Server-Schlüssel ungültig');
        assert.match(fr.nsfw.check(T_FIXTURE, MODP).error, /anderen VRChat-Konto/);
        // nie Moderator, nie das Besitzer-Konto über den Server-Schlüssel
        assert.match(modp.nsfw.check(srvSign({ v: 1, id: 'webmod000001', uid: MODP, f: ['mod'], iat: now, exp: 0 }), MODP).error, /darf diesen Schlüssel nicht/, 'Server-Schlüssel gibt nie Moderator-Rechte');
        assert.match(own.nsfw.check(srvSign({ v: 1, id: 'webown000001', uid: OWNER, f: ['vip'], iat: now, exp: 0 }), OWNER).error, /darf diesen Schlüssel nicht/, 'Server-Schlüssel nie für das Besitzer-Konto');
        await assert.rejects(modp.post({ act: 'nsfw_unlock', token: srvSign({ v: 1, id: 'webmod000002', uid: MODP, f: ['mod', 'vip'], iat: now, exp: 0 }) }, {}), /darf diesen Schlüssel nicht/);
        assert.strictEqual((await modp.post({ act: 'nsfw_state' }, {})).access.mod, false);
        // Empfänger: Web-Schlüssel kommt automatisch über a=mine; Rechte nur aus Rollen, kein 18+
        const r = await fr.post({ act: 'lic_fetch' }, {});
        assert.match(r.msg, /Neue Tags erhalten: Supporter, Entwickler:in, Early Supporter/);
        const acc = (await fr.post({ act: 'nsfw_state' }, {})).access;
        assert.deepStrictEqual(acc.roles, ['supporter']); assert.deepStrictEqual(acc.tags, ['supporter', 'dev', 'og']);
        assert.strictEqual(acc.mod, false); assert.strictEqual(acc.unlocked, false, 'Lizenz ersetzt nie Verified 18+');
        await unpinned.post({ act: 'lic_fetch' }, {});
        assert.strictEqual((await unpinned.post({ act: 'nsfw_state' }, {})).access.key, false, 'nicht angehefteter Server-Schlüssel wird nicht übernommen');
        // Besitzer-App: Abgleich spiegelt die Web-Verwaltung
        await own.post({ act: 'nsfw_admin_keypair' }, {});
        const iss = await own.post({ act: 'nsfw_admin_issue', uid: FRIEND, name: 'Foxy', days: '30', features: 'creator,streamer' }, {});
        const sy = await own.post({ act: 'lic_sync' }, {});
        const wk = sy.items.find(k => k.id === 'web000000002');
        assert.ok(wk && wk.web && wk.f.includes('og') && wk.name === 'Foxy' && !('tok' in wk), 'Web-Schlüssel erscheint in der Besitzer-App (ohne Schlüssel selbst)');
        assert.ok(sy.items.find(k => k.id === iss.entry.id && !k.web), 'eigene App-Schlüssel bleiben');
        assert.strictEqual(sy.server_key.pub, T_PUB); assert.strictEqual(sy.server_key.known, true);
        assert.ok(!site.synced[0].entries.some(e => e.id === 'web000000002'), 'Web-Schlüssel werden nicht zurückgeschickt');
        await assert.rejects(own.post({ act: 'nsfw_admin_extend', id: 'web000000002', days: 30 }, {}), /auf der Webseite verwaltet/);
        await assert.rejects(own.post({ act: 'nsfw_admin_issue', uid: FRIEND, features: 'vip', replace: 'web000000002' }, {}), /auf der Webseite verwaltet/);
        // Sperren aus der App gilt auch für Web-Schlüssel (nur die Sperre geht an die Webseite), Entsperren nur dort
        await own.post({ act: 'nsfw_admin_revoke', id: 'web000000002', on: '1' }, {});
        await own.post({ act: 'lic_sync' }, {});
        const last = site.synced[site.synced.length - 1].entries.find(e => e.id === 'web000000002');
        assert.deepStrictEqual(last, { id: 'web000000002', uid: FRIEND, f: ['supporter', 'dev', 'og'], revoked: true }, 'nur Sperre, kein Inhalt/Schlüssel');
        assert.ok((await own.post({ act: 'nsfw_state' }, {})).issued.find(k => k.id === 'web000000002').revoked);
        await assert.rejects(own.post({ act: 'nsfw_admin_revoke', id: 'web000000002', on: '0' }, {}), /dort entsperren/);
        // Webseite übernimmt einen App-Schlüssel (z. B. dort verlängert) → Besitzer-App zeigt den Web-Stand und schickt ihn nicht mehr voll
        site.web.push({ id: iss.entry.id, uid: FRIEND, name: 'Foxy', f: ['creator', 'streamer'], iat: iss.entry.iat, exp: now + 400 * 86400, note: '', revoked: false, replaced_by: '', ext: 1, by: 'web:Ghost' });
        const sy3 = await own.post({ act: 'lic_sync' }, {});
        const taken = sy3.items.filter(k => k.id === iss.entry.id);
        assert.strictEqual(taken.length, 1); assert.ok(taken[0].web && taken[0].exp === now + 400 * 86400, 'Web-Stand gewinnt');
        await own.post({ act: 'lic_sync' }, {});
        const e3 = site.synced[site.synced.length - 1].entries.find(e => e.id === iss.entry.id);
        assert.ok(e3 && !('token' in e3) && !('exp' in e3), 'von der Webseite übernommener Schlüssel: nur Sperr-Status');
        // Besitzer-Lock bleibt
        const ol = (await own.post({ act: 'lic_get' }, {})).license;
        assert.ok(ol.owner); assert.deepStrictEqual(ol.tags, ['owner']);
    } finally { delete process.env.NEXUS_LIC_BASE; delete process.env.NEXUS_OWNER_HASH; srv.close(); }
});
test('9.0: Zertifikat der Besitzerin für den Schlüssel der Webseite – bestätigen, abgelaufen, falscher Unterzeichner, zurückziehen (Kreuztest mit PHP, nur Mocks)', async () => {
    const http = require('http');
    const crypto = require('crypto');
    const { NexusApp } = require('../backend/app');
    const { hashId, fingerprint } = require('../backend/nsfw');
    // feste TEST-Schlüssel (nie die echten) – gleiche Seeds/Fixtures wie tools/tests/nexuslic_admin_test.php der Webseite
    const seed = s => crypto.createHash('sha256').update(s).digest();
    const pkcs8 = sd => Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), sd]);
    const O_PRIV = pkcs8(seed('vrc-nexus-test-owner-key-do-not-use')), S_PRIV = crypto.createPrivateKey({ key: pkcs8(seed('vrc-nexus-test-server-key-do-not-use')), format: 'der', type: 'pkcs8' });
    const T_OWNER_PUB = 'MCowBQYDK2VwAyEAqW5BKpJ1LK0ytyZaKxxeilH5SXRwbygScomqOd3+7ac=', T_PUB = 'MCowBQYDK2VwAyEA1vBTrGia5cJ3cr3kdXs5E6NZsTWyl4hyj24hZy71Vk4=';
    const T_CERT = 'NXS1.eyJ2IjoxLCJwdWIiOiJNQ293QlFZREsyVndBeUVBMXZCVHJHaWE1Y0ozY3Iza2RYczVFNk5ac1RXeWw0aHlqMjRoWnk3MVZrND0iLCJpYXQiOjE3NjQyODgwMDAsImV4cCI6NDEwMjQ0NDgwMCwicHVycG9zZSI6Im5leHVzLWxpYyJ9.BEgihYTr_6ujF4dFSIHg4rRbvx_xIFF8afpYySgfW-6WA3x6oyxsVrJxNFm1Cro1dvw48BN0zfcMK5hSHQC0DA';
    const T_CERT_EXPIRED = 'NXS1.eyJ2IjoxLCJwdWIiOiJNQ293QlFZREsyVndBeUVBMXZCVHJHaWE1Y0ozY3Iza2RYczVFNk5ac1RXeWw0aHlqMjRoWnk3MVZrND0iLCJpYXQiOjE3MDAwMDAwMDAsImV4cCI6MTcwMDAwMDAwMSwicHVycG9zZSI6Im5leHVzLWxpYyJ9.7zQtiE040TVyZxFm28rEwcTsFK_a8gqQMcDP85pcHOQ9XwMpKke5RUPF1XUF2FytLaow5rgAJqhGbTaA4f9iBg';
    const T_CERT_WRONG = 'NXS1.eyJ2IjoxLCJwdWIiOiJNQ293QlFZREsyVndBeUVBMXZCVHJHaWE1Y0ozY3Iza2RYczVFNk5ac1RXeWw0aHlqMjRoWnk3MVZrND0iLCJpYXQiOjE3NjQyODgwMDAsImV4cCI6NDEwMjQ0NDgwMCwicHVycG9zZSI6Im5leHVzLWxpYyJ9.wdl6yJCbG3fC48SUbvFw6QGFpzNhN7eEuqLqvnPq8xb5foEwldDhKF2G24n4M7btwRUpvCvRNOOrDyFifhH1Bw';
    assert.strictEqual(fingerprint(T_PUB), '36FD D24F 7591 8661 3533 6B80 EC13 F408', 'Fingerabdruck wie nl_fingerprint der Webseite');
    const b64u = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const srvSign = p => { const body = b64u(JSON.stringify(p)); return 'NXK1.' + body + '.' + b64u(crypto.sign(null, Buffer.from(body), S_PRIV)); };
    const id = c => 'usr_' + c.repeat(8) + '-1111-2222-3333-444444444444';
    const OWNER = id('a'), FRIEND = id('b'), MODP = id('d');
    process.env.NEXUS_OWNER_HASH = hashId(OWNER);
    const now = Math.floor(Date.now() / 1000);
    const webKey = srvSign({ v: 1, id: 'web000000003', uid: FRIEND, f: ['beta', 'translator'], iat: now, exp: 0, n: '' });
    const site = { cert: '', revokedCert: false, old: false, syncs: [] };
    const certFields = () => site.old ? {} : { server_cert: site.cert, server_cert_revoked: site.revokedCert, server_pub: T_PUB };
    const srv = http.createServer((req, res) => {
        let b = ''; req.on('data', d => b += d); req.on('end', () => {
            const j = b ? JSON.parse(b) : {}, a = new URL(req.url, 'http://x').searchParams.get('a');
            res.setHeader('Content-Type', 'application/json');
            if (a === 'revoked') return res.end(JSON.stringify(Object.assign({ ids: [] }, certFields())));
            if (a === 'serverkey') return res.end(JSON.stringify(Object.assign({ pub: T_PUB, configured: true, pinned: false }, certFields())));
            if (a === 'mine') return res.end(JSON.stringify({ keys: j.token === 'tokF' ? [{ id: 'web000000003', token: webKey }] : [] }));
            if (a === 'sync') {
                site.syncs.push(j);
                let cert = '';
                if (j.server_cert_revoked) { site.cert = ''; site.revokedCert = true; cert = 'withdrawn'; }
                else if (j.server_cert) { site.cert = j.server_cert; site.revokedCert = false; cert = 'stored'; }
                return res.end(JSON.stringify(Object.assign({ count: j.entries.length, revoked: [], web: [], server_pub: T_PUB, cert }, certFields())));
            }
            res.statusCode = 400; res.end('{}');
        });
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    process.env.NEXUS_LIC_BASE = 'http://127.0.0.1:' + srv.address().port;
    const mk = async (uid, tok) => {
        const db = await openDatabase(null);
        const app = new NexusApp({ db, crypt: { encrypt: s => 'E:' + s, decrypt: s => String(s).replace(/^E:/, '') }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-901-')) } });
        app.game.osc.stopListen();
        app.vrc.account = () => ({ vrc_id: uid, me: {} });
        app.tools.alert = () => {};
        if (tok) app.account.current = () => ({ token: tok, account: { vrc_id: uid } });
        app.nsfw.trusted.push(T_OWNER_PUB);   // wie der fest eingebaute Besitzer-Schlüssel (TRUSTED) – SERVER_TRUSTED bleibt leer
        return app;
    };
    try {
        const own = await mk(OWNER), fr = await mk(FRIEND, 'tokF'), modp = await mk(MODP), stranger = await mk(FRIEND, 'tokF');
        stranger.nsfw.trusted = stranger.nsfw.trusted.filter(k => k !== T_OWNER_PUB);   // kennt den Test-Besitzer nicht
        own.db.setSetting('nsfw_owner_key', 'E:' + JSON.stringify({ pub: T_OWNER_PUB, priv: O_PRIV.toString('base64'), at: now }));
        // Kreuztest: Zertifikat aus der App (Node) = Fixture, die die Webseite (PHP, sodium) prüft
        assert.strictEqual(own.nsfw.sign({ v: 1, pub: T_PUB, iat: 1764288000, exp: 4102444800, purpose: 'nexus-lic' }, 'NXS1'), T_CERT, 'App unterschreibt das Zertifikat wie die Fixture der Webseite');
        assert.ok(fr.nsfw.verifyCert(T_CERT).ok && fr.nsfw.verifyCert(T_CERT).pub === T_PUB);
        // ohne Zertifikat: Webseiten-Schlüssel ungültig (mit klarem Grund)
        await fr.post({ act: 'lic_refresh' }, {});
        assert.match(fr.nsfw.check(webKey, FRIEND).error, /nicht von der Besitzerin bestätigt/);
        assert.strictEqual((await fr.post({ act: 'nsfw_state' }, {})).access.key, false);
        // nur die Besitzerin bestätigt
        await assert.rejects(fr.post({ act: 'lic_srv_confirm', pub: T_PUB, fp: fingerprint(T_PUB) }, {}), /Nur für den Besitzer/);
        await assert.rejects(fr.post({ act: 'lic_srv_withdraw' }, {}), /Nur für den Besitzer/);
        const f = await own.post({ act: 'lic_srv_fetch' }, {});
        assert.strictEqual(f.pub, T_PUB); assert.strictEqual(f.fp, '36FD D24F 7591 8661 3533 6B80 EC13 F408');
        await assert.rejects(own.post({ act: 'lic_srv_confirm', pub: T_PUB, fp: 'AAAA' }, {}), /geändert/, 'falscher Fingerabdruck');
        await assert.rejects(own.post({ act: 'lic_srv_confirm', pub: T_OWNER_PUB, fp: fingerprint(T_OWNER_PUB) }, {}), /geändert/, 'anderer Schlüssel als die Webseite meldet');
        const c = await own.post({ act: 'lic_srv_confirm', pub: f.pub, fp: f.fp }, {});
        assert.match(c.msg, /bestätigt/); assert.ok(c.server_key.cert_ok && c.server_key.known);
        const vc = fr.nsfw.verifyCert(site.cert);
        assert.ok(vc.ok && vc.pub === T_PUB && vc.exp - now > 729 * 86400 && vc.exp - now <= 730 * 86400 + 5, 'Zertifikat hochgeladen, 2 Jahre gültig');
        assert.ok(!JSON.stringify(site.syncs).includes(O_PRIV.toString('base64')), 'privater Besitzer-Schlüssel geht nie raus');
        assert.ok(own.nsfw.signCert && (() => { try { own.nsfw.signCert(T_OWNER_PUB); return false; } catch (e) { return /Besitzer-Schlüssel/.test(e.message); } })(), 'Besitzer-Schlüssel wird nie als Server-Schlüssel bestätigt');
        await own.post({ act: 'lic_sync' }, {});
        assert.ok(!('server_cert' in site.syncs[site.syncs.length - 1]), 'Zertifikat nur einmal hochladen (bis zur Bestätigung)');
        // alle Apps: 6-h-Abgleich holt das Zertifikat → Webseiten-Schlüssel gilt, Rechte nur aus Rollen, kein 18+
        await fr.post({ act: 'lic_refresh' }, {});
        assert.strictEqual(fr.nsfw.check(webKey, FRIEND).by, 'server');
        const acc = (await fr.post({ act: 'nsfw_state' }, {})).access;
        assert.ok(acc.key); assert.deepStrictEqual(acc.roles, ['beta']); assert.deepStrictEqual(acc.tags, ['beta', 'translator']);
        assert.strictEqual(acc.mod, false); assert.strictEqual(acc.unlocked, false, 'nie 18+ über eine Lizenz');
        await modp.post({ act: 'lic_refresh' }, {});
        assert.match(modp.nsfw.check(srvSign({ v: 1, id: 'webmod000003', uid: MODP, f: ['mod'], iat: now, exp: 0 }), MODP).error, /darf diesen Schlüssel nicht/, 'auch mit Zertifikat nie Moderator');
        await own.post({ act: 'lic_refresh' }, {});
        assert.match(own.nsfw.check(srvSign({ v: 1, id: 'webown000003', uid: OWNER, f: ['vip'], iat: now, exp: 0 }), OWNER).error, /darf diesen Schlüssel nicht/, 'auch mit Zertifikat nie das Besitzer-Konto');
        await stranger.post({ act: 'lic_refresh' }, {});
        assert.match(stranger.nsfw.check(webKey, FRIEND).error, /nicht von der Besitzerin unterschrieben/, 'Zertifikat eines unbekannten Besitzer-Schlüssels zählt nicht');
        // Besitzer-Schlüssel bleiben von allem unberührt
        const ownKey = (await own.post({ act: 'nsfw_admin_issue', uid: FRIEND, features: 'supporter', days: '0' }, {})).token;
        // ältere Webseite ohne Zertifikat-Felder: Stand bleibt
        site.old = true; await fr.post({ act: 'lic_refresh' }, {}); site.old = false;
        assert.strictEqual(fr.nsfw.check(webKey, FRIEND).by, 'server', 'ohne Felder bleibt das gespeicherte Zertifikat');
        // abgelaufenes Zertifikat
        const good = site.cert;
        site.cert = T_CERT_EXPIRED; await fr.post({ act: 'lic_refresh' }, {});
        assert.match(fr.nsfw.check(webKey, FRIEND).error, /abgelaufen/);
        assert.ok(!fr.nsfw.check(ownKey, FRIEND).error, 'Besitzer-Schlüssel gilt weiter');
        // falscher Unterzeichner (Server unterschreibt sich selbst)
        site.cert = T_CERT_WRONG; await fr.post({ act: 'lic_refresh' }, {});
        assert.match(fr.nsfw.check(webKey, FRIEND).error, /nicht von der Besitzerin unterschrieben/);
        // wieder gültig, dann zurückziehen
        site.cert = good; await fr.post({ act: 'lic_refresh' }, {});
        assert.ok(!fr.nsfw.check(webKey, FRIEND).error);
        const w = await own.post({ act: 'lic_srv_withdraw' }, {});
        assert.match(w.msg, /zurückgezogen/); assert.ok(site.revokedCert && !site.cert && site.syncs[site.syncs.length - 1].server_cert_revoked === true);
        assert.match(own.nsfw.check(srvSign({ v: 1, id: 'web000000004', uid: FRIEND, f: ['vip'], iat: now, exp: 0 }), FRIEND).error, /zurückgezogen/, 'gilt in der Besitzer-App sofort');
        await fr.post({ act: 'lic_refresh' }, {});
        assert.match(fr.nsfw.check(webKey, FRIEND).error, /zurückgezogen/, 'andere Apps nach dem nächsten Abgleich');
        const acc2 = (await fr.post({ act: 'nsfw_state' }, {})).access;
        assert.ok(!fr.nsfw.check(ownKey, FRIEND).error, 'Besitzer-Schlüssel unberührt');
        assert.ok(!acc2.tags.includes('translator'), 'Tags aus dem Webseiten-Schlüssel weg');
    } finally { delete process.env.NEXUS_LIC_BASE; delete process.env.NEXUS_OWNER_HASH; srv.close(); }
});
test('1.8: Chatbox-Module (Status, Zeit, Wetter, Rechner, Netzwerk, Twitch, Puls, VR/Desktop)', async () => {
    const http = require('http');
    // Nachbildungen: Open-Meteo (Wetter + Orte), decapi.me (Twitch), Pulsoid
    const srv = http.createServer((req, res) => {
        const u = new URL(req.url, 'http://x');
        const j = o => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
        if (u.pathname === '/v1/search') return j({ results: [{ name: 'Leipzig', admin1: 'Sachsen', country_code: 'DE', latitude: 51.34, longitude: 12.37 }] });
        if (u.pathname === '/v1/forecast') return j({ current: { temperature_2m: 7.4, apparent_temperature: 4.1, relative_humidity_2m: 81, wind_speed_10m: 13.2, weather_code: 61 } });
        if (u.pathname === '/twitch/uptime/luna') return res.end('2 hours, 5 minutes');
        if (u.pathname === '/twitch/viewercount/luna') return res.end('42');
        if (u.pathname === '/twitch/game/luna') return res.end('VRChat');
        if (u.pathname === '/api/v1/data/heart_rate/latest') return req.headers.authorization === 'Bearer pulsoid-token-1234567890abcdef' ? j({ measured_at: Date.now(), data: { heart_rate: 88 } }) : (res.statusCode = 403, j({}));
        res.statusCode = 404; res.end('');
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const B = 'http://127.0.0.1:' + srv.address().port;
    Object.assign(process.env, { NEXUS_OPENMETEO_BASE: B, NEXUS_GEO_BASE: B, NEXUS_DECAPI_BASE: B, NEXUS_PULSOID_BASE: B, NEXUS_FAKE_VR: '0' });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nxcm-'));
    // nvidia-smi + Netzwerkzähler nachbilden
    const smi = path.join(dir, 'nvidia-smi.js');
    fs.writeFileSync(smi, 'console.log("57, 63, 6144, 12288, 180.5, NVIDIA GeForce RTX 4070");\n');
    process.env.NEXUS_NVIDIA_SMI = smi;
    const netdev = path.join(dir, 'netdev');
    const net = (rx, tx) => fs.writeFileSync(netdev, 'Inter-|   Receive\n face |bytes\n    lo: 999 0 0 0 0 0 0 0 999 0 0 0 0 0 0 0\n  eth0: ' + rx + ' 0 0 0 0 0 0 0 ' + tx + ' 0 0 0 0 0 0 0\n');
    net(1000000, 500000);
    process.env.NEXUS_NETDEV = netdev;
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => 'enc:' + s, decrypt: s => s.replace(/^enc:/, '') }, host: { userData: dir } });
    app.game.osc.stopListen();
    const sent = [];
    app.game.osc.send = async (a, ...x) => { sent.push(a + ' ' + JSON.stringify(x)); };
    app.game.osc.chatbox = async t => { sent.push('/chatbox/input ' + t); };
    app.game.saveCfg({ rotator_enabled: '1', rotator_texts: 'Hallo Welt 🦊\nBin am Basteln', rotator_seconds: 5 });
    const post = (act, d) => app.post(Object.assign({ act }, d || {}), {});
    let r = await post('cm_get');
    assert.ok(r.modules.weather && r.cfg.mods.status.on && !r.cfg.on);
    await post('cm_place', { city: 'Leipzig' });
    for (const k of ['weather', 'system', 'network', 'twitch', 'heart', 'vrchat']) await post('cm_save', { mod: k, mod_on: '1' });
    await post('cm_save', { twitch: 'https://twitch.tv/luna', sep: 'line', on: '1', seconds: 3, only_game: '0' });
    await assert.rejects(post('cm_hr_key', { token: 'kurz' }), /Pulsoid/);
    await post('cm_hr_key', { token: 'pulsoid-token-1234567890abcdef' });
    assert.ok(db.setting('chatmods_hr', '').startsWith('enc:'), 'Token nicht verschlüsselt');
    app.game.state.worldName = 'Testwelt';
    await post('cm_get', { refresh: '1' });
    net(3000000, 1500000);
    await U.sleep(2100);
    r = await post('cm_get', { refresh: '1' });
    const v = r.values;
    assert.strictEqual(v.temp, '7'); assert.strictEqual(v.wetter_symbol, '🌧'); assert.strictEqual(v.gpu, '57'); assert.strictEqual(v.gpu_temp, '63');
    assert.strictEqual(v.twitch_zuschauer, '42'); assert.strictEqual(v.twitch_spiel, 'VRChat'); assert.strictEqual(v.puls, '88');
    assert.ok(/MB\/s|KB\/s/.test(v.netz_down) && v.cpu !== undefined, JSON.stringify(v));
    assert.ok(sent.some(x => x.startsWith('/avatar/parameters/HeartRate [88]')), 'Puls nicht als Avatar-Parameter gesendet');
    let p = r.preview.text;
    // zu lang für 144 Zeichen → ganze Module am Ende fallen weg (hier der Puls), nichts wird mitten im Text abgeschnitten
    assert.ok(Array.from(p).length <= 144 && r.preview.dropped.includes('heart') && !p.includes('💓'), JSON.stringify(r.preview));
    await post('cm_save', { mod: 'system', mod_on: '0' }); await post('cm_save', { mod: 'vrchat', mod_on: '0' });
    r = await post('cm_get'); p = r.preview.text;
    for (const part of ['🌧 7°C', '🔴 LIVE · 👀 42 · VRChat', '💓 88 bpm', '📶 ↓']) assert.ok(p.includes(part), 'fehlt: ' + part + ' in ' + p);
    assert.ok(!r.preview.dropped.length && Array.from(p).length <= 144);
    // Reihenfolge ändern: Puls nach vorn
    await post('cm_save', { order: 'heart,status' });
    r = await post('cm_get');
    assert.ok(r.preview.text.startsWith('💓 88 bpm'), r.preview.text);
    // nur-Desktop-Module verschwinden in VR, Fenster zeigt „In VR“
    await post('cm_save', { mod: 'window', mod_on: '1', where: 'both' });
    process.env.NEXUS_FAKE_VR = '1'; app.chatmods.last.vr = 0;
    r = await post('cm_get');
    assert.ok(!r.preview.text.includes('📶') && r.preview.text.includes('🥽 In VR'), r.preview.text);
    // Senden + Rotator pausiert, solange Module an sind
    sent.length = 0;
    await post('cm_send');
    assert.ok(sent.some(x => x.startsWith('/chatbox/input ') && x.includes('💓 88 bpm')));
    assert.ok(app.game.suppressRotator);
    app.game.lastRot = 0; sent.length = 0; app.game.tick();
    assert.ok(!sent.some(x => x.includes('Hallo Welt')), 'Rotator lief trotz Modulen');
    // AFK ersetzt den Status-Text
    app.auto.afkSince = Date.now() - 5 * 60000;
    r = await post('cm_get');
    assert.ok(r.preview.text.includes('💤 AFK seit 5 min'), r.preview.text);
    // Platzhalter auch im Rotator/Makros nutzbar
    assert.ok(app.game.fill('{temp}°C {puls}').includes('7°C 88'));
    await post('cm_save', { on: '0' });
    assert.ok(!app.game.suppressRotator);
    app.chatmods.stop(); app.tools.stop(); srv.close();
    for (const k of ['NEXUS_OPENMETEO_BASE', 'NEXUS_GEO_BASE', 'NEXUS_DECAPI_BASE', 'NEXUS_PULSOID_BASE', 'NEXUS_FAKE_VR', 'NEXUS_NVIDIA_SMI', 'NEXUS_NETDEV']) delete process.env[k];
});

test('1.9: Sprachausgabe (Windows, Piper, Google, Azure, ElevenLabs, OpenAI) + nach Spracheingabe sprechen', async () => {
    const http = require('http');
    const seen = [];
    const srv = http.createServer(async (req, res) => {
        let body = ''; for await (const c of req) body += c;
        const u = new URL(req.url, 'http://x');
        seen.push(req.method + ' ' + u.pathname);
        const mp3 = () => { res.setHeader('Content-Type', 'audio/mpeg'); res.end(Buffer.from('ID3fakeaudio')); };
        res.setHeader('Content-Type', 'application/json');
        if (u.pathname === '/v1/voices' && u.searchParams.get('key') === 'gkey-1234567890abcdef') return res.end(JSON.stringify({ voices: [{ name: 'de-DE-Neural2-B', ssmlGender: 'MALE', languageCodes: ['de-DE'] }] }));
        if (u.pathname === '/v1/text:synthesize') { const j = JSON.parse(body); return res.end(JSON.stringify({ audioContent: Buffer.from('G:' + j.input.text).toString('base64') })); }
        if (u.pathname === '/cognitiveservices/voices/list') return req.headers['ocp-apim-subscription-key'] === 'azkey-1234567890abcdef' ? res.end(JSON.stringify([{ ShortName: 'de-DE-KatjaNeural', LocalName: 'Katja', Gender: 'Female', Locale: 'de-DE' }])) : (res.statusCode = 401, res.end('{}'));
        if (u.pathname === '/cognitiveservices/v1') { assert.ok(body.includes('<voice name="de-DE-KatjaNeural">') && body.includes('&lt;3')); return mp3(); }
        if (u.pathname === '/v1/voices') return res.end(JSON.stringify({ voices: [{ voice_id: 'v123', name: 'Rachel', labels: { gender: 'female' } }] }));
        if (u.pathname === '/v1/text-to-speech/v123') { assert.strictEqual(req.headers['xi-api-key'], 'elkey-1234567890abcdef'); return mp3(); }
        if (u.pathname === '/audio/speech') { const j = JSON.parse(body); assert.strictEqual(j.voice, 'nova'); return mp3(); }
        res.statusCode = 404; res.end('{}');
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const B = 'http://127.0.0.1:' + srv.address().port;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nxtts-'));
    const piper = path.join(dir, 'piper.js');
    fs.writeFileSync(piper, "let t='';process.stdin.on('data',d=>t+=d);process.stdin.on('end',()=>{const a=process.argv;require('fs').writeFileSync(a[a.indexOf('--output_file')+1],Buffer.concat([Buffer.from('RIFF'),Buffer.from(t)]))});");
    Object.assign(process.env, { NEXUS_GTTS_BASE: B, NEXUS_AZURE_BASE: B, NEXUS_EL_BASE: B, NEXUS_OPENAI_BASE: B, NEXUS_FAKE_SAPI: '1', NEXUS_PIPER_BIN: piper });
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => 'enc:' + s, decrypt: s => s.replace(/^enc:/, '') }, host: { userData: dir } });
    app.game.osc.stopListen();
    const sent = [];
    app.game.osc.chatbox = async t => { sent.push(t); };
    const post = (act, d) => app.post(Object.assign({ act }, d || {}), {});
    await assert.rejects(post('tts_say', { text: 'Hallo' }), /aus/);
    await post('tts_cfg', { enabled: '1', provider: 'windows' });
    let v = await post('tts_voices', { provider: 'windows' });
    assert.ok(v.voices.some(x => x.id === 'Microsoft Hedda Desktop'));
    let r = await post('tts_say', { text: 'Hallo Welt', chatbox: '1' });
    assert.strictEqual(r.item.mime, 'audio/wav');
    assert.ok(sent.includes('Hallo Welt'), 'nicht in die Chatbox');
    // Piper: Text kommt per stdin an, WAV zurück
    await post('tts_cfg', { provider: 'piper', voice: 'de_DE-thorsten-medium' });
    r = await post('tts_say', { text: 'Guten Abend' });
    assert.strictEqual(Buffer.from(r.item.b64, 'base64').toString(), 'RIFFGuten Abend');
    // Anbieter mit Schlüssel (verschlüsselt gespeichert)
    await post('tts_cfg', { provider: 'google' });
    await assert.rejects(post('tts_say', { text: 'x' }), /Schlüssel fehlt/);
    await post('tts_key', { provider: 'google', key: 'gkey-1234567890abcdef' });
    assert.ok(db.setting('tts_keys', '').startsWith('enc:'));
    v = await post('tts_voices', { provider: 'google' });
    assert.strictEqual(v.voices[0].id, 'de-DE-Neural2-B');
    r = await post('tts_say', { text: 'Google spricht' });
    assert.strictEqual(Buffer.from(r.item.b64, 'base64').toString(), 'G:Google spricht');
    await post('tts_key', { provider: 'azure', key: 'azkey-1234567890abcdef' });
    await post('tts_cfg', { provider: 'azure', voice: 'de-DE-KatjaNeural' });
    assert.strictEqual((await post('tts_voices', { provider: 'azure' })).voices[0].id, 'de-DE-KatjaNeural');
    r = await post('tts_say', { text: 'Ich hab euch <3 lieb' });
    assert.strictEqual(r.item.mime, 'audio/mpeg');
    await post('tts_key', { provider: 'elevenlabs', key: 'elkey-1234567890abcdef' });
    await post('tts_cfg', { provider: 'elevenlabs' });
    assert.strictEqual((await post('tts_voices', { provider: 'elevenlabs' })).voices[0].id, 'v123');
    await post('tts_cfg', { voice: 'v123' });
    await post('tts_say', { text: 'Eleven' });
    await post('tts_key', { provider: 'openai', key: 'sk-test1234567890abcdef' });
    await post('tts_cfg', { provider: 'openai', voice: 'nova' });
    await post('tts_say', { text: 'OpenAI' });
    // Oberfläche holt fertige Audios ab
    const q = await post('tts_poll', { since: 0 });
    assert.ok(q.items.length >= 6 && q.items[q.items.length - 1].text === 'OpenAI');
    // nach der Spracheingabe: Übersetzung sprechen
    await post('tts_cfg', { provider: 'piper', on_speech: '1', speak: 'sent' });
    const fakeW = path.join(dir, 'w.js');
    fs.writeFileSync(fakeW, 'console.log("[00:00:00.000 --> 00:00:01.000]  Guten Morgen");');
    if (process.platform !== 'win32') {
        fs.writeFileSync(path.join(dir, 'w.sh'), '#!/bin/sh\nexec "' + process.execPath + '" "' + fakeW + '"\n', { mode: 0o755 });
        process.env.NEXUS_WHISPER_BIN = path.join(dir, 'w.sh');
        app.speech.saveCfg({ enabled: '1', prefix: '' });
        const before = (await post('tts_poll', { since: 0 })).seq;
        await app.speech.transcribe(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(3000)]));
        await U.sleep(300);
        const n = await post('tts_poll', { since: before });
        assert.ok(n.items.some(x => x.text === 'Guten Morgen' && x.via === 'sprache'), JSON.stringify(n.items.map(x => x.text)));
        delete process.env.NEXUS_WHISPER_BIN;
    }
    // Makro-Schritt „speak“ nutzt die Sprachausgabe
    const before2 = (await post('tts_poll', { since: 0 })).seq;
    await app.macros.run('speak Makro spricht');
    await U.sleep(300);
    assert.ok((await post('tts_poll', { since: before2 })).items.some(x => x.text === 'Makro spricht'));
    app.tools.stop(); srv.close();
    for (const k of ['NEXUS_GTTS_BASE', 'NEXUS_AZURE_BASE', 'NEXUS_EL_BASE', 'NEXUS_OPENAI_BASE', 'NEXUS_FAKE_SAPI', 'NEXUS_PIPER_BIN']) delete process.env[k];
});

test('Versionsschema: bis 9.x Major.Minor.Patch (je Stelle 0–99), danach Jahr.Version.Patch (2026.1.0) – überall gleich', () => {
    const v = require('../backend/vrchat').VERSION, V = require('../backend/version');
    assert.ok(V.valid(v), 'Version ' + v + ' – bis 9.x wie 5.10.0, danach Jahr.Version.Patch wie 2026.1.0');
    for (const x of ['2026.1.0', '2026.1.1', '2026.12.34', '2027.1.0']) { assert.ok(V.valid(x), x); assert.strictEqual(V.display(x), x); assert.strictEqual(V.norm('vrc-nexus-v' + x), x); }
    assert.ok(!V.valid('2026.0.1') && !V.valid('2026.01.0') && !V.valid('2026.1') && !V.valid('2026.1.00'), 'keine führende Null, immer drei Teile');
    assert.ok(V.newer('2026.1.0', '9.9.9') && V.newer('2026.1.0', '9.99.99') && V.newer('2026.1.1', '2026.1.0') && V.newer('2026.10.0', '2026.9.9') && V.newer('2027.1.0', '2026.99.99') && !V.newer('9.9.9', '2026.1.0'));
    const yc = ['9.9.9', '9.99.99', '2026.1.0', '2026.1.1', '2026.2.0', '2026.99.99', '2027.1.0'].map(V.code);
    assert.deepStrictEqual(yc.slice().sort((a, b) => a - b), yc, 'versionCode steigt auch im Jahres-Schema'); assert.strictEqual(new Set(yc).size, yc.length);
    // Datums-Schema: Anzeige, Vergleich mit alten Nummern, Android-versionCode wächst immer, Windows-Grenze 65535 je Teil
    assert.strictEqual(V.display('2026.1127.1'), 'v2026.11.27.1'); assert.strictEqual(V.display('2027.105.12'), 'v2027.01.05.12'); assert.strictEqual(V.display('8.0.1'), '8.0.1');
    assert.strictEqual(V.norm('v2026.11.27.1'), '2026.1127.1'); assert.strictEqual(V.norm('v20261127.1'), '2026.1127.1'); assert.ok(!V.valid('10.0.0'), 'statt 10.0.0 kommt das Datum');
    assert.ok(!V.valid('2026.230.1') && !V.valid('2026.0105.1'), 'kein 30. Februar, keine führende Null');
    assert.ok(V.newer('2026.1127.1', '9.99.99') && V.newer('2027.101.1', '2026.1231.99') && V.newer('2026.1127.2', 'v2026.11.27.1'));
    const codes = ['8.0.1', '9.99.99', '2026.1127.1', '2026.1127.2', '2026.1231.99', '2027.101.1'].map(V.code);
    assert.deepStrictEqual(codes.slice().sort((a, b) => a - b), codes, 'versionCode steigt immer'); assert.ok(Math.max(...codes) < 2100000000);
    assert.ok('2099.1231.99'.split('.').every(n => +n <= 65535), 'Windows-Datei-Version: jeder Teil ≤ 65535');
    assert.deepStrictEqual([V.nextDate('9.5.0', new Date(2026, 10, 27)), V.nextDate('2026.1127.1', new Date(2026, 10, 27)), V.nextDate('2026.1127.4', new Date(2026, 10, 28))], ['2026.1127.1', '2026.1127.2', '2026.1128.1']);
    const pk = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8')).version;
    const lock = JSON.parse(fs.readFileSync(path.join(__dirname, '../package-lock.json'), 'utf8'));
    assert.strictEqual(pk, v, 'package.json'); assert.strictEqual(lock.version, v, 'package-lock.json'); assert.strictEqual(lock.packages[''].version, v, 'package-lock.json (packages)');
    const andr = path.join(__dirname, '../../vrc-nexus-android/package.json');
    if (fs.existsSync(andr)) assert.strictEqual(JSON.parse(fs.readFileSync(andr, 'utf8')).version, v, 'Android-App');
});

test('1.9.1: Über-Seite – Changelog aktuell (aus der README gebaut) und letzte 2 Versionen', async () => {
    const { build } = require('../scripts/changelog-build');
    const fresh = build(), saved = require('../backend/changelog.json');
    assert.deepStrictEqual(saved, fresh, 'backend/changelog.json ist veraltet – node scripts/changelog-build.js ausführen');
    const { VERSION } = require('../backend/vrchat');
    assert.strictEqual(fresh[0].version, VERSION, 'README hat keinen Abschnitt „### Neu in ' + VERSION + '“');
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir() } });
    app.game.osc.stopListen();
    const r = await app.post({ act: 'about' }, {});
    assert.strictEqual(r.changelog.length, 2); assert.strictEqual(r.version, VERSION); assert.ok(r.changelog[0].body.length > 20);
    app.tools.stop();
});

test('1.10: VRChat-Store (Store-ID aus /config, Regale, Restzeit, Artikelart), Meldungen mit Beschreibung, Artikel-Markdown', async () => {
    const U = require('../backend/util');
    const h = U.formatText('# Titel\n**fett** [Hilfe](https://help.vrchat.com/a) <b>x</b>\n- Punkt', true);
    assert.ok(h.includes('<b class="md-h">Titel</b>') && h.includes('<b>fett</b>') && h.includes('href="https://help.vrchat.com/a"') && h.includes('&lt;b&gt;') && h.includes('• Punkt'), h);
    assert.ok(!U.formatText('**a**').includes('<b>'), 'ohne md bleibt Text unverändert');
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir() } });
    app.game.osc.stopListen();
    const SID = 'esto_11111111-2222-3333-4444-555555555555', end = new Date(Date.now() + 35.5 * 86400000).toISOString(), calls = [];
    app.x.vrc.call = async (acc, m, p, q) => {
        calls.push(p);
        if (p === '/config') return { a: { vrchatStoreId: SID }, junk: 'esto_kaputt' };
        if (p === '/economy/store') { assert.strictEqual(q.storeId, SID); return { displayName: 'VRChat Store', listings: [] }; }
        if (p === '/economy/store/shelves') return [{ shelfTitle: 'Spookality', shelfBannerImageUrl: 'https://assets.vrchat.com/b.png', listings: [
            { id: 'prod_1', displayName: 'Paket', priceTokens: 1000, vrcPlusDiscountPrice: 900, endDate: end, hydratedProducts: [{ inventoryItem: { itemType: 'portal' } }, { inventoryItem: { itemType: 'prop' } }] },
            { id: 'prod_2', displayName: 'Hut', priceTokens: 300, hydratedProducts: [{ itemType: 'Accessory' }] }] }];
        throw new Error('unerwartet ' + p);
    };
    const r = await app.x.shopStore({ vrc_id: 'usr_x' });
    assert.ok(r.found && r.id === SID && r.title === 'VRChat Store');
    const [a, b] = r.shelves[0].listings;
    assert.strictEqual(r.shelves[0].banner, 'https://assets.vrchat.com/b.png');
    assert.deepStrictEqual(a.items, ['bundle', 'portal', 'prop']); assert.strictEqual(a.ends, end); assert.strictEqual(a.vrcplus_price, 900);
    assert.deepStrictEqual(b.items, ['accessory']); assert.strictEqual(b.ends, '');
    await app.x.shopStore({ vrc_id: 'usr_x' });
    assert.strictEqual(calls.filter(c => c === '/config').length, 1, '/config wird zwischengespeichert');
    app.settings.save({ 'social.store_id': 'https://vrchat.com/home/store/esto_99999999-2222-3333-4444-555555555555' });
    app.x.vrc.call = async (acc, m, p, q) => { if (p === '/config') throw new Error('nicht fragen'); return p === '/economy/store' ? { displayName: q.storeId } : []; };
    assert.strictEqual((await app.x.shopStore({})).id, 'esto_99999999-2222-3333-4444-555555555555', 'Store-ID aus Einstellung');
    // Merken (Artikel & Shops)
    const P = 'prod_00000001-1111-2222-3333-444444444444', S = 'usr_00000001-1111-2222-3333-444444444444';
    let sv = app.x.saveToggle('item', { id: P, name: 'Hut', price: 300, vrcplus_price: 270, image: 'https://assets.vrchat.com/h.png', evil: '<script>' });
    assert.ok(sv.saved && sv.items.length === 1 && sv.items[0].name === 'Hut' && sv.items[0].evil === undefined, 'Artikel gemerkt (nur bekannte Felder)');
    sv = app.x.saveToggle('shop', { target: S, title: 'Shop von Fuchs' });
    assert.strictEqual(sv.shops[0].target, S);
    assert.deepStrictEqual(app.x.saved().items.map(x => x.id), [P], 'bleibt gespeichert');
    sv = app.x.saveToggle('item', { id: P });
    assert.ok(!sv.saved && !sv.items.length, 'zweites Mal = entfernen');
    assert.throws(() => app.x.saveToggle('item', { id: '../x' }));
    assert.throws(() => app.x.saveToggle('shop', { target: 'javascript:1' }));
    // Meldungen
    app.tools.call = async (m, p) => ({ hasNext: false, totalCount: 1, results: [{ id: 'modr_1', type: 'avatar', category: 'inappropriate', reason: 'sexual', contentId: 'avtr_1', contentName: 'A', created: '2026-11-01', status: 'open', description: 'Text  der Meldung' }] });
    app.tools.acc = () => ({ vrc_id: 'usr_x' });
    const rep = (await app.tools.reports()).reports[0];
    assert.strictEqual(rep.description, 'Text  der Meldung'); assert.strictEqual(rep.type, 'avatar'); assert.strictEqual(rep.image, '');
    app.tools.stop();
});

test('1.10.2: Spielt gerade über die Windows-Mediensteuerung (Sitzungen, Platzhalter, ⏯ ⏭, Fallback)', async () => {
    const path = require('path');
    const { appName, PS } = require('../backend/media');
    assert.strictEqual(appName('308046B0AF4A39CB'), 'Firefox'); assert.strictEqual(appName('Microsoft.ZuneMusic_8wekyb3d8bbwe!Microsoft.ZuneMusic'), 'Medienwiedergabe');
    assert.ok(PS.includes("IAsyncOperation`1") && PS.includes('TryTogglePlayPauseAsync'), 'PowerShell-Skript vollständig');
    process.env.NEXUS_MEDIA_PS = path.join(__dirname, 'fixtures', 'fake-media.js');
    delete process.env.NEXUS_MUSIC;
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir() } });
    app.game.osc.stopListen();
    try {
        app.media.start();
        const wait = async f => { for (let i = 0; i < 60 && !f(); i++) await new Promise(r => setTimeout(r, 100)); assert.ok(f(), 'Zeitüberschreitung bei ' + f.toString().slice(0, 90)); };
        await wait(() => app.media.now());
        const n = app.media.now();
        assert.strictEqual(n.app, 'Spotify'); assert.strictEqual(n.status, 'playing'); assert.strictEqual(n.title, 'Harder, Better, Faster, Stronger');
        assert.strictEqual(app.media.sessions.length, 2, 'auch pausierter Browser wird gelistet');
        app.auto.refreshMusic();
        assert.strictEqual(app.auto.music, 'Daft Punk – Harder, Better, Faster, Stronger');
        const v = app.auto.vars();
        assert.strictEqual(v.musik_kuenstler, 'Daft Punk'); assert.strictEqual(v.musik_app, 'Spotify'); assert.ok(/^\d+:\d\d\/3:44$/.test(v.musik_zeit), v.musik_zeit);
        await app.post({ act: 'media_ctl', cmd: 'next', id: 'Spotify.exe' }, {});
        await wait(() => app.media.now() && app.media.now().title === 'Snowfall');
        await app.post({ act: 'media_ctl', cmd: 'toggle' }, {});
        await wait(() => app.media.sessions[0] && app.media.sessions[0].status === 'paused');
        assert.strictEqual(app.media.text(), '', 'pausiert = nichts „spielt gerade“');
        assert.strictEqual(app.auto.vars().musik_titel, '–');
        const st = await app.post({ act: 'media_status' }, {});
        assert.ok(st.available && st.running && st.now.status === 'paused');
        await assert.rejects(app.post({ act: 'media_ctl', cmd: 'rm -rf' }, {}));
        const h = await app.post({ act: 'home_data' }, {}).catch(() => null);
        if (h && h.media !== undefined) assert.ok(h.media_on);
    } finally {
        app.media.stop(); app.tools.stop();
        delete process.env.NEXUS_MEDIA_PS;
    }
});

test('1.10.3: echtes PowerShell-Skript der Mediensteuerung antwortet (nur Windows)', async () => {
    if (process.platform !== 'win32') return;
    const { Media } = require('../backend/media');
    const m = new Media({ mobile: false });
    try {
        m.start();
        for (let i = 0; i < 400 && !m.at && !m.error; i++) await new Promise(r => setTimeout(r, 100));
        console.log('   Mediensteuerung:', m.at ? 'antwortet, ' + m.sessions.length + ' Sitzung(en)' : 'Fehler: ' + m.error, m.stderr ? '| stderr: ' + m.stderr.slice(-200) : '');
        assert.ok(m.at || m.error, 'Das PowerShell-Skript hat in 40 s nichts gemeldet (hängt es?)');
        if (m.at) {   // Befehlsdatei wird abgeholt (blockiert nicht)
            m.control('pause');
            for (let i = 0; i < 50 && require('fs').existsSync(m.cmdFile); i++) await new Promise(r => setTimeout(r, 100));
            assert.ok(!require('fs').existsSync(m.cmdFile), 'Befehlsdatei wurde nicht abgeholt');
            const at = m.at;
            for (let i = 0; i < 60 && m.at === at; i++) await new Promise(r => setTimeout(r, 100));
            assert.ok(m.at > at, 'nach einem Befehl kommen weiter Meldungen');
        }
    } finally { m.stop(); }
});

test('2.1.0: Datenbank aufräumen – „für immer“ löscht nichts, Zeiträume greifen, offene Benachrichtigungen bleiben', async () => {
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir() } });
    app.game.osc.stopListen();
    const old = Math.floor(Date.now() / 1000) - 400 * 86400, fresh = Math.floor(Date.now() / 1000) - 3600;
    for (const ts of [old, fresh]) {
        db.prepare("INSERT INTO feed (user_id, ts, type, vrc_id) VALUES (1, ?, 'online', 'usr_x')").run(ts);
        db.prepare('INSERT INTO stats (user_id, ts, online, active, total) VALUES (1, ?, 1, 1, 1)').run(ts);
        db.prepare("INSERT INTO user_cache (vrc_id, data, fetched) VALUES (?, '{}', ?)").run('usr_' + ts, ts);
    }
    db.prepare("INSERT INTO notif_log (user_id, id, type, created, active) VALUES (1, 'not_a', 'invite', ?, 1)").run(old);
    db.prepare("INSERT INTO notif_log (user_id, id, type, created, active) VALUES (1, 'not_b', 'invite', ?, 0)").run(old);
    const rows = k => app.tools.dbInfo().tables.find(t => t.key === k).rows;
    app.settings.save({ 'sys.keep_feed': '0', 'sys.keep_stats': '0' });
    let r = app.tools.cleanup(false);
    assert.strictEqual(rows('feed'), 2, '„für immer“ löscht keinen Verlauf');
    assert.strictEqual(rows('stats'), 2);
    assert.strictEqual(rows('cache'), 1, 'nur Zwischenspeicher älter als 30 Tage weg');
    app.settings.save({ 'sys.keep_feed': '365', 'sys.keep_stats': '365', 'sys.keep_notifs': '365' });
    r = app.tools.cleanup(true);
    assert.strictEqual(rows('feed'), 1); assert.strictEqual(rows('stats'), 1);
    assert.strictEqual(rows('notifs'), 1, 'offene Benachrichtigung bleibt');
    assert.ok(r.total >= 3 && /gelöscht/.test(r.msg));
    app.tools.stop();
});

test('2.0.0: Updater findet 1.10.x, obwohl GitHub die Releases als Text sortiert (Seitenweise)', async () => {
    const http = require('http');
    const { Updater, newer } = require('../backend/updater');
    assert.ok(newer('1.10.0', '1.9.2') && newer('1.10.10', '1.10.9') && !newer('1.9.9', '1.10.0'));
    // wie GitHub: Textsortierung absteigend → 1.9.x, 1.8.x … zuerst, 1.10.x hinten
    const vers = []; for (let mi = 4; mi <= 9; mi++) for (let pa = 0; pa <= 4; pa++) vers.push('1.' + mi + '.' + pa); for (let pa = 0; pa <= 8; pa++) vers.push('1.10.' + pa);
    const all = vers.sort().reverse().map(v => ({ tag_name: 'vrc-nexus-v' + v, draft: false, prerelease: false, body: v, html_url: 'https://github.com/x/' + v,
        assets: [{ name: 'VRC-Nexus-' + v + '-Setup.exe', size: 1, browser_download_url: 'https://github.com/x/' + v + '/s.exe', state: 'uploaded' }, { name: 'VRC-Nexus-' + v + '-Setup.exe.sig', size: 1, browser_download_url: 'https://github.com/x/' + v + '/s.exe.sig', state: 'uploaded' }, { name: 'VRC-Nexus-' + v + '-android.apk', size: 1, browser_download_url: 'https://github.com/x/' + v + '/a.apk', state: 'uploaded' }] }));
    assert.ok(all.findIndex(r => r.tag_name.endsWith('1.10.8')) >= 20, 'Testaufbau: 1.10.x liegt hinter den ersten 20');
    const pages = [];
    const srv = http.createServer((req, res) => {
        const u = new URL(req.url, 'http://x'), per = Math.min(100, +u.searchParams.get('per_page') || 30), pg = +u.searchParams.get('page') || 1;
        pages.push(per + '/' + pg);
        res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(all.slice((pg - 1) * per, pg * per)));
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    process.env.NEXUS_UPDATE_API = 'http://127.0.0.1:' + srv.address().port;
    try {
        const db = await openDatabase(null);
        const fake = { mobile: false, settings: { get: () => true }, db, tools: { host: {} } };
        const st = await new Updater(fake).check();
        assert.strictEqual(st.version, '1.10.8', 'höchste Version gefunden (nicht 1.9.4)');
        const mob = await new Updater(Object.assign({}, fake, { mobile: true })).check();
        assert.strictEqual(mob.version, '1.10.8', 'auch auf Android');
    } finally { delete process.env.NEXUS_UPDATE_API; srv.close(); }
});

test('2.1: Chatbox-Extras (Schnelltexte, Verlauf, Planen, Vorschau) & OSC-Werkzeuge (Port-Test, Weiterleitung, Szenen, Aufnahme)', async () => {
    const dgram = require('dgram');
    const { oscEncode, oscDecode } = require('../backend/gamelog');
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir() } });
    const g = app.game, o = g.osc, t = app.osctools;
    // „VRChat“ = UDP-Empfänger für das, was VRC Nexus sendet
    const vr = dgram.createSocket('udp4'), got = [];
    vr.on('message', m => { try { for (const [a, args] of oscDecode(m)) got.push([a, args[0]]); } catch (e) { /* egal */ } });
    await new Promise(r => vr.bind(0, '127.0.0.1', r));
    const lp = 39000 + Math.floor(Math.random() * 2000);
    g.saveCfg({ osc_listen_port: lp, osc_listen: false });   // Empfangsport für den Port-Test; danach Ziel auf den Test-Empfänger
    o.configure('127.0.0.1', vr.address().port);
    o.listen(lp);
    t.start();
    const wait = async f => { for (let i = 0; i < 50 && !f(); i++) await new Promise(r => setTimeout(r, 50)); assert.ok(f(), 'Zeitüberschreitung bei ' + f.toString().slice(0, 90)); };
    const toNexus = (a, v) => new Promise(r => { const s = dgram.createSocket('udp4'); s.send(oscEncode(a, v), lp, '127.0.0.1', () => { s.close(); r(); }); });
    try {
        // Chatbox: Vorschau mit Platzhalter, Senden → Verlauf, Schnelltexte, Planen
        const pv = await app.post({ act: 'cbx_preview', text: 'Hallo /n {zufall:x|x}' }, {});
        assert.ok(pv.text.includes('x') && pv.len > 5, JSON.stringify(pv));
        let d = await app.post({ act: 'cbx_quick_save', text: 'Bin AFK {uhr}', label: 'AFK' }, {});
        assert.strictEqual(d.quick[0].label, 'AFK');
        d = await app.post({ act: 'cbx_send', text: 'Hallo Welt' }, {});
        await wait(() => got.some(x => x[0] === '/chatbox/input' && x[1] === 'Hallo Welt'));
        assert.strictEqual(d.hist[0].text, 'Hallo Welt');
        d = await app.post({ act: 'cbx_sched_add', text: 'Gleich gehts los', mins: '5' }, {});
        assert.strictEqual(d.sched.length, 1); assert.ok(d.sched[0].at > Date.now() + 4 * 60000);
        await assert.rejects(app.post({ act: 'cbx_sched_add', text: 'x', at: '25:99' }, {}));
        db.setSetting('cbx_sched', JSON.stringify([{ id: 'a', text: 'Jetzt fällig', at: Date.now() - 1000 }]));
        t.tick();
        await wait(() => got.some(x => x[1] === 'Jetzt fällig'));
        assert.strictEqual(t.cbx().sched.length, 0, 'fällige Nachricht gesendet und entfernt');
        // Port-Test: Selbsttest über den Empfangsport
        const pt = await app.post({ act: 'osct_test' }, {});
        assert.ok(pt.listen.open && pt.listen.self && pt.send.ok, JSON.stringify(pt));
        // Szenen: empfangene Parameter (ohne VRChat-eigene) speichern und wieder setzen
        await toNexus('/avatar/parameters/Ears', true); await toNexus('/avatar/parameters/Hue', 0.25); await toNexus('/avatar/parameters/VelocityX', 1.5);
        await wait(() => o.params.Ears === true && o.params.Hue === 0.25);
        d = await app.post({ act: 'osct_scene_save', name: 'Test' }, {});
        assert.strictEqual(d.scenes[0].n, 2, 'VelocityX (VRChat-eigen) nicht gespeichert');
        got.length = 0;
        await app.post({ act: 'osct_scene_apply', id: d.scenes[0].id }, {});
        await wait(() => got.some(x => x[0] === '/avatar/parameters/Ears' && x[1] === true) && got.some(x => x[0] === '/avatar/parameters/Hue' && Math.abs(x[1] - 0.25) < 1e-6));
        // Weiterleitung: eingehende Pakete gehen zusätzlich an ein anderes Programm
        const other = dgram.createSocket('udp4'), fwd = [];
        other.on('message', m => { for (const [a] of oscDecode(m)) fwd.push(a); });
        await new Promise(r => other.bind(0, '127.0.0.1', r));
        await assert.rejects(app.post({ act: 'osct_fwd', on: '1', targets: '8.8.8.8:9000' }, {}), /eigenen Netz/);
        await assert.rejects(app.post({ act: 'osct_fwd', on: '1', targets: '127.0.0.1:' + lp }, {}), /Schleife/);
        await app.post({ act: 'osct_fwd', on: '1', targets: '127.0.0.1:' + other.address().port }, {});
        await toNexus('/avatar/parameters/Tail', 3);
        await wait(() => fwd.includes('/avatar/parameters/Tail'));
        other.close();
        // Aufnahme & Wiedergabe
        await app.post({ act: 'osct_rec_start', name: 'Wedeln', max: 10 }, {});
        await toNexus('/avatar/parameters/Wag', 1); await new Promise(r => setTimeout(r, 120)); await toNexus('/avatar/parameters/Wag', 0);
        await new Promise(r => setTimeout(r, 100));
        d = await app.post({ act: 'osct_rec_stop' }, {});
        assert.ok(d.recs[0].n >= 2, JSON.stringify(d.recs));
        got.length = 0;
        await app.post({ act: 'osct_rec_play', id: d.recs[0].id, speed: 4 }, {});
        await wait(() => got.filter(x => x[0] === '/avatar/parameters/Wag').length >= 2);
    } finally { t.stop(); o.stopListen(); vr.close(); app.tools.stop(); }
});

test('2.2: neue Chatbox-Module (Countdown, Freunde, Laufschrift, Animation, Akku, Ping) + GPU ohne NVIDIA', async () => {
    const net = require('net');
    const srv = net.createServer(c => c.end());
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    Object.assign(process.env, { NEXUS_BATTERY: '15,0', NEXUS_GPU_WIN: '37|2147483648|AMD Radeon RX 7800 XT', NEXUS_PING_HOST: '127.0.0.1:' + srv.address().port });
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir() } });
    app.game.osc.stopListen();
    try {
        const cm = app.chatmods;
        const soon = new Date(Date.now() + (2 * 86400 + 5 * 3600) * 1000 + 10 * 60000);   // +10 min Puffer: Uhrzeit wird auf Minuten gekürzt, Windows-GPU-Abfrage dauert Sekunden
        const loc = soon.getFullYear() + '-' + String(soon.getMonth() + 1).padStart(2, '0') + '-' + String(soon.getDate()).padStart(2, '0') + 'T' + String(soon.getHours()).padStart(2, '0') + ':' + String(soon.getMinutes()).padStart(2, '0');
        cm.save({ cd_name: 'Stream', cd_at: loc, mq_text: 'Willkommen in meiner Welt, schön dass du da bist', mq_width: 12, an_frames: 'A\nB\nC' });
        assert.throws(() => cm.save({ cd_at: 'morgen irgendwann' }), /ungültig/);
        app.vrc.friendList = () => [{ state: 'online' }, { state: 'online' }, { state: 'active' }, { state: 'offline' }];
        for (const k of ['status', 'time', 'media']) cm.save({ mod: k, mod_on: '0' });
        for (const k of ['countdown', 'friends', 'marquee', 'anim', 'battery', 'ping', 'system']) cm.save({ mod: k, mod_on: '1' });
        cm.readCpu();   // CPU-Auslastung braucht zwei Messungen mit etwas Abstand
        await new Promise(r => setTimeout(r, 300));
        cm.readCpu(); cm.last.sys = Date.now(); await cm.readGpu();
        if (!cm.v.cpu) cm.v.cpu = '0';   // sehr ruhige Maschine: Zähler hat sich nicht bewegt
        await cm.refresh(cm.cfg(), true);
        const r1 = cm.compose(cm.cfg(), true), r2 = cm.compose(cm.cfg(), true);
        assert.ok(/⏳ Stream in 2 T 5 h/.test(r1.per.countdown), r1.per.countdown);
        assert.strictEqual(r1.per.friends, '👥 2 im Spiel · 1 online');
        assert.ok(r1.per.marquee !== r2.per.marquee && Array.from(r1.per.marquee.replace('📜 ', '')).length <= 12, 'Laufschrift läuft weiter: ' + r1.per.marquee + ' / ' + r2.per.marquee);
        assert.ok(r1.per.anim !== r2.per.anim && ['A', 'B', 'C'].includes(r2.per.anim), 'Animation wechselt');
        assert.strictEqual(r1.per.battery, '🪫 15%');
        assert.ok(/^📡 \d+ ms$/.test(r1.per.ping), r1.per.ping);
        assert.ok(/GPU 37%/.test(r1.per.system), 'GPU ohne NVIDIA: ' + r1.per.system);
        assert.strictEqual(cm.vars().gpu_name, 'AMD Radeon RX 7800 XT');
        assert.strictEqual(app.game.vars().countdown_name, 'Stream', 'Countdown auch als Platzhalter für Rotator & Co.');
        const g = await app.post({ act: 'cm_get' }, {});
        assert.ok(g.gpu && g.gpu_win && g.battery && g.modules.countdown);
        // ohne Akku / Ping-Ziel nicht erreichbar → Modul fällt weg
        process.env.NEXUS_BATTERY = ','; process.env.NEXUS_PING_HOST = '127.0.0.1:1';
        await cm.readBattery(); await cm.readPing();
        const r3 = cm.compose(cm.cfg(), false);
        assert.ok(!r3.per.battery && !r3.per.ping, JSON.stringify(r3.per));
    } finally {
        for (const k of ['NEXUS_BATTERY', 'NEXUS_GPU_WIN', 'NEXUS_PING_HOST']) delete process.env[k];
        srv.close(); app.tools.stop();
    }
});

test('2.3: Stream-Deck-Schnittstelle – Schnelltext, Chatbox-Module, Aufnahme, Vorlesen, Werte für die Info-Taste', async () => {
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir() } });
    app.game.osc.stopListen();
    const sent = [];
    app.game.osc.send = async (a, ...args) => { sent.push([a, args[0]]); };
    app.game.osc.lastChat = 0;
    const t = app.tools;
    try {
        app.osctools.quickSave('Hallo {zeit}', 'Gruß');
        const st = t.apiState();
        assert.strictEqual(st.quick.list[0].name, 'Gruß');
        assert.ok(/^\d\d:\d\d$/.test(st.vars.zeit) && st.vars.uhr, 'Uhrzeit-Platzhalter für die Info-Taste');
        let r = await t.apiAction('quicktext', { id: st.quick.list[0].id });
        assert.ok(/^Hallo/.test(r.text));
        r = await t.apiAction('quicktext', { mode: 'last' });
        assert.ok(/^Hallo/.test(r.text), 'letzte Nachricht erneut');
        r = await t.apiAction('chatmods', { mod: 'countdown' });
        assert.strictEqual(r.value, true); assert.strictEqual(t.apiState().chatmods.mods.countdown, true);
        r = await t.apiAction('chatmods', {});
        assert.strictEqual(r.value, true); assert.strictEqual(app.chatmods.cfg().on, true);
        await t.apiAction('chatmods', { on: false });
        await assert.rejects(t.apiAction('chatmods', { mod: 'gibtsnicht' }));
        // Aufnahme: Start → Parameter kommt rein → Stopp → Abspielen
        app.game.osc.params = { Ears: true };
        r = await t.apiAction('record', { name: 'SD' }); assert.strictEqual(r.value, true);
        assert.ok(t.apiState().recs.recording);
        r = await t.apiAction('record', {}); assert.strictEqual(r.value, false);
        const rec = t.apiState().recs.list[0];
        assert.strictEqual(rec.name, 'SD');
        sent.length = 0;
        r = await t.apiAction('record', { op: 'play', id: rec.id, speed: 4 }); assert.strictEqual(r.value, true);
        for (let i = 0; i < 20 && !sent.some(x => x[0] === '/avatar/parameters/Ears'); i++) await new Promise(res => setTimeout(res, 25));
        assert.ok(sent.some(x => x[0] === '/avatar/parameters/Ears'), 'Wiedergabe sendet');
        // Vorlesen: TTS aus → verständlicher Fehler
        await assert.rejects(t.apiAction('tts', { text: '' }), /Text fehlt/);
        await assert.rejects(t.apiAction('scene', { id: 'x' }), /nicht gefunden/);
        await assert.rejects(t.apiAction('media', { cmd: 'toggle' }));
    } finally { app.osctools.stopPlay(); app.tools.stop(); }
});

test('2.3.1: GPU-Abfrage ohne NVIDIA wählt keinen virtuellen Adapter (echt nur auf Windows)', async () => {
    const { GPU_PS } = require('../backend/chatmods');
    assert.ok(GPU_PS.includes("PNPDeviceID -like 'PCI\\*'") && /Virtual\|/.test(GPU_PS), 'Filter für echte Grafikkarten');
    if (process.platform !== 'win32') return;
    const out = require('child_process').execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', GPU_PS], { encoding: 'utf8', timeout: 30000 }).trim();
    console.log('   GPU-Abfrage:', JSON.stringify(out));
    const m = /^(\d+)\|(\d*)\|(.*)$/m.exec(out);
    assert.ok(m, 'Ausgabeformat Auslastung|VRAM|Name: ' + out);
    assert.ok(!/Virtual|Hyper-V|Basic|Remote/i.test(m[3]), 'virtueller Adapter gewählt: ' + m[3]);
});

test('2.7.1: Discord-Status (Video/Musik, Privat, Plattform, Bilder) & VRChat-Wächter (Absturz → Neustart, hart beenden, Cache)', async () => {
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-vrc-'));
    const launched = [];
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: tmp, openExternal: async u => launched.push(u) } });
    app.game.osc.stopListen();
    const t = app.tools, st = app.game.state;
    t.call = async (m, p) => (/^\/worlds\//.test(p) ? { thumbnailImageUrl: 'https://api.vrchat.cloud/file/w.png' } : {});
    t.fetchJson = async () => ({ title: 'Never Gonna Give You Up', thumbnail_url: '' });
    t.alert = () => {};
    const W = 'wrld_' + '1'.repeat(8) + '-1111-2222-3333-444444444444';
    st.running = true; st.worldId = W; st.instance = '123~region(eu)'; st.worldName = 'Popcorn Palace'; st.since = 1; st.players.set('a', { name: 'a' }); st.players.set('b', { name: 'b' });
    app.settings.save({ 'int.rpc_join': true });
    let a = await t.rpcActivity();
    assert.strictEqual(a.details, 'Popcorn Palace'); assert.ok(/2 Spieler/.test(a.state)); assert.strictEqual(a.assets.large_image, 'https://api.vrchat.cloud/file/w.png');
    assert.ok(a.buttons && /launch\?worldId=/.test(a.buttons[0].url), 'Beitreten-Knopf bei öffentlich');
    st.video = { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', at: Math.floor(Date.now() / 1000) };
    a = await t.rpcActivity();
    assert.strictEqual(a.type, 3); assert.ok(/Never Gonna/.test(a.state)); assert.ok(/i\.ytimg\.com\/vi\/dQw4w9WgXcQ/.test(a.assets.large_image), 'Medienbild');
    st.video = { url: 'https://soundcloud.com/x/y', at: Math.floor(Date.now() / 1000) };
    assert.strictEqual((await t.rpcActivity()).type, 2, 'Musik = Hört');
    st.instance = '123~private(usr_x)~region(eu)';
    a = await t.rpcActivity();
    assert.strictEqual(a.details, 'In VRChat'); assert.ok(!a.buttons); assert.strictEqual(a.assets.large_image, 'vrchat'); assert.ok(!a.type, 'privat: kein Video');
    app.settings.save({ 'int.rpc_private': false, 'int.rpc_world_activity': true });
    a = await t.rpcActivity();
    assert.strictEqual(a.name, 'Popcorn Palace'); assert.ok(!a.buttons, 'privat: kein Beitreten');
    // Absturz: Prozess zweimal weg → Neustart in die letzte Instanz
    app.settings.save({ 'vrc.relaunch': true });
    let alive = true; t.procCheck = () => alive;
    await t.vrcWatch(); assert.ok(t.lastLoc.startsWith(W));
    alive = false; t.lastAliveCheck = 0; await t.vrcWatch(); assert.strictEqual(launched.length, 0, 'einmal weg reicht nicht');
    t.lastAliveCheck = 0; await t.vrcWatch();
    assert.strictEqual(st.running, false);
    assert.ok(launched.length === 1 && /steam:\/\/run\/438100\/\/.*vrchat%3A%2F%2Flaunch/.test(launched[0]), 'Neustart über Steam mit letzter Instanz');
    // Cache aufräumen: ältestes zuerst, bis unter der Grenze
    const cache = path.join(tmp, 'Cache-WindowsPlayer'); process.env.NEXUS_VRC_CACHE = cache;
    for (const [n, age] of [['alt', 3], ['mittel', 2], ['neu', 1]]) { const d = path.join(cache, n); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'data'), Buffer.alloc(600 * 1024 * 1024 / 1024)); const tt = Date.now() / 1000 - age * 86400; fs.utimesSync(d, tt, tt); }
    const r = t.cacheTrim(0.0012);   // ≈ 1,2 MB → zwei der drei (je 0,6 MB) bleiben übrig? nein: Grenze 1,29 MB → eins muss weg
    assert.strictEqual(r.deleted, 1); assert.ok(!fs.existsSync(path.join(cache, 'alt')) && fs.existsSync(path.join(cache, 'neu')));
    delete process.env.NEXUS_VRC_CACHE;
    t.stop();
});

test('2.7.2: Prints/Sticker/Emoji aus dem Log erkennen und als Datei speichern', async () => {
    const { LogParser } = require('../backend/gamelog');
    const { NexusApp } = require('../backend/app');
    const P = 'prnt_' + 'a'.repeat(8) + '-1111-2222-3333-444444444444', F = 'file_' + 'b'.repeat(8) + '-1111-2222-3333-444444444444', U = 'usr_' + 'c'.repeat(8) + '-1111-2222-3333-444444444444';
    const lp = new LogParser();
    const L = m => '2026.11.14 21:30:00 Debug      -  ' + m;
    assert.strictEqual(lp.feed(L('[API] Requesting Get prints/' + P + ' {{}}'))[0].kind, 'print');
    assert.strictEqual(lp.feed(L('[API] Requesting Get prints/' + P + ' {{}}')).length, 0, 'gleicher Print nur einmal');
    const st = lp.feed(L('[StickersManager] User ' + U + ' (Foxy) spawned sticker ' + F));
    assert.strictEqual(st[0].kind, 'sticker'); assert.strictEqual(st[0].detail, F); assert.strictEqual(st[0].player_name, 'Foxy');
    assert.strictEqual(lp.feed(L('[EmojiManager] Spawning emoji ' + F.replace('b', 'd')))[0].kind, 'emoji');
    assert.strictEqual(lp.feed(L('[Behaviour] Something with ' + F)).length, 0, 'Datei-ID ohne Stichwort zählt nicht');
    // Speichern
    const db = await openDatabase(null);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-pr-'));
    process.env.NEXUS_PHOTO_DIR = tmp;
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: tmp } });
    app.game.osc.stopListen();
    const t = app.tools;
    t.acc = () => ({ vrc_id: 'usr_me', me: {} });
    t.call = async (m, p) => (/^\/prints\//.test(p) ? { authorName: 'Luna', files: { image: 'https://api.vrchat.cloud/api/1/file/' + F + '/3/file' } } : { versions: [{ version: 0 }, { version: 1, status: 'complete', file: {} }] });
    const got = []; t.fetchFile = async (fid, v) => { got.push(fid + '/' + v); return { type: 'image/png', body: Buffer.from('PNG') }; };
    const ev = { ts: Math.floor(Date.now() / 1000), kind: 'print', detail: P, player_name: '' };
    assert.strictEqual(await t.saveInstanceFile(ev), null, 'aus = nichts speichern');
    app.settings.save({ 'media.save_prints': true, 'media.save_stickers': true });
    const f1 = await t.saveInstanceFile(ev);
    assert.ok(f1 && fs.existsSync(f1) && /Prints/.test(f1) && /VRChat_Print_.*_Luna_/.test(path.basename(f1)), f1);
    const f2 = await t.saveInstanceFile({ ts: ev.ts, kind: 'sticker', detail: F, player_name: 'Foxy' });
    assert.ok(f2 && /Stickers/.test(f2) && /_Foxy_/.test(f2));
    assert.deepStrictEqual(got, [F + '/3', F + '/1']);
    assert.strictEqual(await t.saveInstanceFile({ ts: ev.ts, kind: 'emoji', detail: F }), null, 'Emoji aus');
    delete process.env.NEXUS_PHOTO_DIR;
    t.stop();
});

test('2.8.0: Sprache automatisch erkennen (whisper-Ausgabe), Sprachbefehle → OSC, Übersetzer „VRChat → Text“', async () => {
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-sp-'));
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: tmp } });
    app.game.osc.stopListen();
    const sent = []; app.game.osc.send = async (a, ...v) => { sent.push([a, ...v]); };
    app.game.oscSend = async (k, d) => { if (k === 'chatbox') sent.push(['chatbox', d.text]); };
    app.tr.translate = async (text, target) => ({ text: '[' + target + '] ' + text });
    app.tr.chat = async (text, target) => ({ text: '[' + target + '] ' + text });
    const wav = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(3000)]);
    if (process.platform !== 'win32') {
        // echtes Ausgabeformat von whisper-cli mit -l auto (Sprache steht in stderr)
        const fake = path.join(tmp, 'w.js');
        fs.writeFileSync(fake, '#!/usr/bin/env node\nconst a=process.argv.join(" ");console.error("whisper_full_with_state: auto-detected language: en (p = 0.973218)");console.log("[00:00:00.000 --> 00:00:02.000]  Hello, how are you?");if(!/-l auto/.test(a))process.exit(3);\n', { mode: 0o755 });
        process.env.NEXUS_WHISPER_BIN = fake;
        const r = await app.speech.recognize(wav, { lang: 'auto' });
        assert.deepStrictEqual([r.text, r.lang, r.prob], ['Hello, how are you?', 'en', 0.973218]);
        delete process.env.NEXUS_WHISPER_BIN;
    }
    assert.strictEqual(app.speech.cfg().lang, 'auto', 'Mikro-Sprache standardmäßig automatisch');
    // Sprachbefehle
    await assert.rejects(app.post({ act: 'speech_cmd_add', phrase: 'Ohren', addr: 'kein/slash', type: 'bool', value: 'true' }, {}), /Adresse/);
    await app.post({ act: 'speech_cmd_add', phrase: 'Ohren hoch', addr: '/avatar/parameters/Ears', type: 'bool', value: 'toggle' }, {});
    await app.post({ act: 'speech_cmd_add', phrase: 'Outfit zwei', addr: '/avatar/parameters/Outfit', type: 'int', value: '2' }, {});
    const imp = await app.post({ act: 'speech_cmd_import', data: JSON.stringify([{ Phrase: 'tail wag', Address: '/avatar/parameters/Tail', Type: 'Float', Value: '0.5' }, { phrase: '', addr: '/x' }]) }, {});
    assert.strictEqual(imp.items.length, 3, 'ungültiger Eintrag übersprungen');
    process.env.NEXUS_FAKE_WHISPER = JSON.stringify({ text: 'Okay, Ohren hoch bitte!', lang: 'de', prob: 0.99 });
    app.speech.saveCfg({ enabled: '1', prefix: '', translate: false });
    sent.length = 0;
    let r = await app.post({ act: 'speech_transcribe', audio: wav.toString('base64') }, {});
    assert.ok(r.command && r.command.addr === '/avatar/parameters/Ears');
    assert.deepStrictEqual(sent, [['/avatar/parameters/Ears', true]], 'Befehl gesendet, nichts in die Chatbox');
    sent.length = 0; await app.post({ act: 'speech_transcribe', audio: wav.toString('base64') }, {});
    assert.deepStrictEqual(sent, [['/avatar/parameters/Ears', false]], 'Umschalten');
    // eigene Sprache: schon Zielsprache → nicht übersetzen; Untertitel „ich“
    process.env.NEXUS_FAKE_WHISPER = JSON.stringify({ text: 'Hallo zusammen', lang: 'de', prob: 0.95 });
    app.speech.saveCfg({ translate: true, target: 'DE' });
    sent.length = 0; r = await app.post({ act: 'speech_transcribe', audio: wav.toString('base64') }, {});
    assert.deepStrictEqual(sent, [['chatbox', 'Hallo zusammen']]);
    process.env.NEXUS_FAKE_WHISPER = JSON.stringify({ text: 'Bonjour', lang: 'fr', prob: 0.95 });
    sent.length = 0; await app.post({ act: 'speech_transcribe', audio: wav.toString('base64') }, {});
    assert.deepStrictEqual(sent, [['chatbox', '[DE] Bonjour']]);
    // Übersetzer: Spielton
    await assert.rejects(app.post({ act: 'subs_listen', audio: wav.toString('base64') }, {}), /aus/);
    await app.post({ act: 'subs_cfg', enabled: '1', src: 'auto', target: '', min_prob: '60', ignore: 'ru, xx' }, {});
    assert.strictEqual(app.subs.cfg().ignore, 'ru');
    process.env.NEXUS_FAKE_WHISPER = JSON.stringify({ text: 'Where are you from?', lang: 'en', prob: 0.9 });
    r = await app.post({ act: 'subs_listen', audio: wav.toString('base64') }, {});
    assert.strictEqual(r.line.tr, '[DE] Where are you from?'); assert.strictEqual(r.line.flag, '🇬🇧');
    process.env.NEXUS_FAKE_WHISPER = JSON.stringify({ text: 'Ich komme aus Leipzig', lang: 'de', prob: 0.9 });
    r = await app.post({ act: 'subs_listen', audio: wav.toString('base64') }, {});
    assert.strictEqual(r.line.tr, '', 'Zielsprache → keine Übersetzung');
    process.env.NEXUS_FAKE_WHISPER = JSON.stringify({ text: 'привет', lang: 'ru', prob: 0.9 });
    r = await app.post({ act: 'subs_listen', audio: wav.toString('base64') }, {});
    assert.ok(r.ignored, 'ignorierte Sprache');
    process.env.NEXUS_FAKE_WHISPER = JSON.stringify({ text: 'mmh ja', lang: 'nl', prob: 0.3 });
    r = await app.post({ act: 'subs_listen', audio: wav.toString('base64') }, {});
    assert.ok(r.line.unsure && !r.line.tr, 'unsicher → nicht übersetzen, markieren');
    app.settings.save({ 'ui.lang': 'en' });
    assert.strictEqual(app.subs.target(app.subs.cfg()), 'EN-GB', 'Ziel folgt der App-Sprache');
    const hud = await app.post({ act: 'hud_state' }, {});
    assert.ok(hud.items.some(i => i.key === 'zeit') && hud.lines.length === 3 && hud.lines[2].unsure, 'HUD: Infos + letzte 3 Untertitel');
    app.settings.save({ 'vr.overlay_hud_subs': false, 'vr.overlay_hud_items': 'freunde' });
    const hud2 = await app.post({ act: 'hud_state' }, {});
    assert.strictEqual(hud2.lines.length, 0); assert.deepStrictEqual(hud2.items.map(i => i.key), ['freunde']);
    const st = await app.post({ act: 'subs_state' }, {});
    assert.ok(st.lines.some(l => l.who === 'me' && l.tr === '[DE] Bonjour'), 'eigene Untertitel');
    delete process.env.NEXUS_FAKE_WHISPER;
    app.tools.stop();
});

test('2.8.4: Kopieren über die App, Avatarbild für Stream Deck, Instanz-Taste, FPS-Modul', async () => {
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-284-'));
    let copied = '';
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: tmp, copy: t => { copied = t; } } });
    app.game.osc.stopListen();
    await app.post({ act: 'clipboard_write', text: 'avtr_123' }, {});
    assert.strictEqual(copied, 'avtr_123');
    const t = app.tools;
    const A = 'avtr_' + 'a'.repeat(8) + '-1111-2222-3333-444444444444', F = 'file_' + 'b'.repeat(8) + '-1111-2222-3333-444444444444';
    let calls = 0;
    t.call = async (m, p) => { calls++; return { thumbnailImageUrl: 'https://api.vrchat.cloud/api/1/file/' + F + '/2/file' }; };
    app.image = async (id, v, size) => ({ status: 200, headers: { 'Content-Type': 'image/png' }, body: Buffer.from(id + '/' + v + '/' + size) });
    const im = await t.avatarImage(A);
    assert.strictEqual(Buffer.from(im.b64, 'base64').toString(), F + '/2/256'); await t.avatarImage(A);
    assert.strictEqual(calls, 1, 'Bildadresse wird gemerkt');
    await assert.rejects(t.avatarImage('avtr_x'), /Ungültige/);
    t.thumbCache = new Map();
    t.call = async () => ({ name: 'Japan Shrine', thumbnailImageUrl: 'https://api.vrchat.cloud/api/1/file/' + F + '/5/file' });
    const wi = await t.worldImage('wrld_' + 'd'.repeat(8) + '-1111-2222-3333-444444444444');
    assert.strictEqual(Buffer.from(wi.b64, 'base64').toString(), F + '/5/256'); assert.strictEqual(wi.name, 'Japan Shrine');
    // Instanz-Taste: „current“ ohne Welt → verständlicher Fehler; mit Welt → instance_create mit Einladung
    await assert.rejects(t.apiAction('instance_create', { world: 'current' }), /keine Welt|in keiner Instanz/i);
    const W = 'wrld_' + 'c'.repeat(8) + '-1111-2222-3333-444444444444';
    app.game.state.worldId = W;
    let got = null; const orig = app.post.bind(app);
    app.post = async (input, files) => { if (input.act === 'instance_create') { got = input; return { msg: 'Instanz erstellt – Einladung an dich ist unterwegs.', location: W + ':1~hidden(usr_x)' }; } return orig(input, files); };
    const r = await t.apiAction('instance_create', { world: 'current', type: 'friends+', region: 'eu', invite_me: '1' });
    assert.ok(r.ok && got.world === W && got.invite_me === '1' && got.type === 'friends+');
    await t.apiAction('instance_create', { world: 'https://vrchat.com/home/world/' + W + '/info', type: 'invite+' });
    assert.strictEqual(got.world, W, 'Welt-ID aus vrchat.com-Link');
    // FPS-Modul
    process.env.NEXUS_FAKE_FPS = '72.4';
    app.chatmods.readFps();
    assert.strictEqual(app.chatmods.vars().fps, '72');
    delete process.env.NEXUS_FAKE_FPS; app.chatmods.readFps();
    assert.strictEqual(app.chatmods.vars().fps, undefined, 'ohne SteamVR kein Wert → Modul fällt weg');
    t.stop();
});

test('2.8.7: Stream-Deck-Plugin – Version melden und Update starten', async () => {
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-287-'));
    const file = path.join(tmp, 'VRC-Nexus.streamDeckPlugin'); fs.writeFileSync(file, 'PK');
    const opened = [];
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: tmp, pluginFile: file, openPath: async f => opened.push(f) } });
    app.game.osc.stopListen();
    const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'streamdeck', 'de.ghostnode.vrcnexus.sdPlugin', 'manifest.json'), 'utf8'));
    const st = app.tools.apiState();
    assert.strictEqual(st.plugin.version, manifest.Version, 'Version stimmt mit dem Plugin-Manifest überein (npm run streamdeck schreibt sie)');
    assert.strictEqual(st.plugin.file, true);
    const r = await app.tools.apiAction('plugin_update', {});
    assert.ok(r.ok && opened[0] === file && /installiert/.test(r.msg));
    fs.rmSync(file);
    await assert.rejects(app.tools.apiAction('plugin_update', {}), /nicht gefunden/);
    // Discord-Status: ohne eigene Client-ID die von VRC Nexus
    const ids = []; app.tools.rpc.connect = async id => { ids.push(id); }; app.tools.rpc.setActivity = () => {};
    await app.tools.updateRpc();
    app.settings.save({ 'int.rpc_client': '123456789012345678' }); await app.tools.updateRpc();
    assert.deepStrictEqual(ids, ['1571341160172232884', '123456789012345678']);
    app.tools.stop();
});

test('2.9.0: Besitzer-Sperre, Freischalt-Schlüssel (an User-ID gebunden), NSFW-Werkzeuge, Intiface + OGB, Handy-Fernbedienung', async () => {
    const { NexusApp } = require('../backend/app');
    const { hashId } = require('../backend/nsfw');
    const OWNER = 'usr_' + 'a'.repeat(8) + '-1111-2222-3333-444444444444', FRIEND = 'usr_' + 'b'.repeat(8) + '-1111-2222-3333-444444444444', OTHER = 'usr_' + 'c'.repeat(8) + '-1111-2222-3333-444444444444';
    process.env.NEXUS_OWNER_HASH = hashId(OWNER);
    const mk = async uid => {
        const db = await openDatabase(null);
        const app = new NexusApp({ db, crypt: { encrypt: s => 'E:' + s, decrypt: s => String(s).replace(/^E:/, '') }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-290-')) } });
        app.game.osc.stopListen();
        app.vrc.account = () => (uid ? { vrc_id: uid, me: { currentAvatar: '' } } : null);
        return app;
    };
    const own = await mk(OWNER), fr = await mk(FRIEND), ot = await mk(OTHER);
    // Besitzer
    let st = await own.post({ act: 'nsfw_state' }, {});
    assert.ok(st.access.owner && !st.access.unlocked, 'seit 3.0: auch der Besitzer braucht Verified 18+');
    grant18(own);
    st = await own.post({ act: 'nsfw_state' }, {});
    assert.ok(st.access.owner && st.access.unlocked);
    assert.strictEqual((await fr.post({ act: 'nsfw_state' }, {})).access.unlocked, false);
    await assert.rejects(fr.post({ act: 'nsfw_admin_keypair' }, {}), /Besitzer/);
    await assert.rejects(fr.post({ act: 'backup_status' }, {}), /Besitzer/, 'Dashboard/Cloud nur für den Besitzer');
    const kp = await own.post({ act: 'nsfw_admin_keypair' }, {});
    assert.ok(kp.pub && kp.owner_key === kp.pub);
    const iss = await own.post({ act: 'nsfw_admin_issue', uid: 'https://vrchat.com/home/user/' + FRIEND, name: 'Foxy', days: '30', features: 'supporter,mod' }, {});
    assert.ok(/^NXK1\./.test(iss.token) && iss.items[0].uid === FRIEND);
    // andere Apps kennen den öffentlichen Schlüssel (kommt in TRUSTED)
    fr.nsfw.trusted.push(kp.pub); ot.nsfw.trusted.push(kp.pub);
    await assert.rejects(ot.post({ act: 'nsfw_unlock', token: iss.token }, {}), /anderen VRChat-Konto/, 'weitergeben bringt nichts');
    const forged = iss.token.replace(/\.([\w-]+)\./, (m, b) => '.' + Buffer.from(JSON.stringify(Object.assign(JSON.parse(Buffer.from(b.replace(/-/g, '+').replace(/_/g, '/'), 'base64')), { uid: OTHER }))).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') + '.');
    await assert.rejects(ot.post({ act: 'nsfw_unlock', token: forged }, {}), /Unterschrift/, 'umschreiben geht nicht');
    { const pr = await fr.post({ act: 'nsfw_panic' }, {}); assert.ok(pr && !(pr.access && pr.access.unlocked), '9.4: Panik geht immer, schaltet aber nichts frei'); }
    st = await fr.post({ act: 'nsfw_unlock', token: iss.token }, {});
    assert.ok(st.access.key && st.access.mod && !st.access.unlocked, 'NXK1 schaltet kein NSFW mehr frei');
    grant18(fr, false);
    assert.ok(!(await fr.post({ act: 'nsfw_state' }, {})).access.unlocked, 'Verified 18+ ohne Schalter: gesperrt');
    grant18(fr);
    st = await fr.post({ act: 'nsfw_state' }, {});
    assert.ok(st.access.unlocked && st.access.features.includes('toys'));
    // Werkzeuge
    const A1 = 'avtr_' + '1'.repeat(8) + '-1111-2222-3333-444444444444', A2 = 'avtr_' + '2'.repeat(8) + '-1111-2222-3333-444444444444', SAFE = 'avtr_' + '3'.repeat(8) + '-1111-2222-3333-444444444444';
    const sel = []; fr.tools.call = async (m, p) => { if (/select$/.test(p)) sel.push(p.split('/')[2]); return {}; };
    const chat = []; fr.game.osc.chatbox = async t => { chat.push(t); };
    await fr.post({ act: 'nsfw_cfg', safe_avatar: SAFE, pairs: JSON.stringify([{ name: 'Fuchs', sfw: A1, nsfw: A2 }, { name: 'kaputt', sfw: 'x', nsfw: A2 }]), yes: 'Kuscheln', no: 'Fotos' }, {});
    assert.strictEqual(fr.nsfw.cfg().pairs.length, 1);
    let r = await fr.post({ act: 'nsfw_avatar', i: '0' }, {}); assert.ok(r.nsfw && sel.pop() === A2);
    r = await fr.post({ act: 'nsfw_avatar', i: '0' }, {}); assert.ok(!r.nsfw && sel.pop() === A1);
    r = await fr.post({ act: 'nsfw_boundaries' }, {}); assert.ok(/🟢 Kuscheln/.test(chat.pop()) && /🔴 Fotos/.test(r.text));
    // Intiface (nachgebaut) + OGB
    const sent = [];
    class FakeWS { constructor() { this.readyState = 0; setTimeout(() => { this.readyState = 1; this.onopen(); }, 5); }
        send(t) { const m = JSON.parse(t)[0], k = Object.keys(m)[0], id = m[k].Id; sent.push(m);
            const reply = k === 'RequestServerInfo' ? { ServerInfo: { Id: id, ServerName: 'Fake Intiface', MaxPingTime: 0 } }
                : k === 'RequestDeviceList' ? { DeviceList: { Id: id, Devices: [{ DeviceIndex: 0, DeviceName: 'Testgerät', DeviceMessages: { ScalarCmd: [{ StepCount: 20, ActuatorType: 'Vibrate' }] } }] } } : { Ok: { Id: id } };
            setTimeout(() => this.onmessage({ data: JSON.stringify([reply]) }), 1); }
        close() { this.readyState = 3; } }
    fr.toys.WebSocket = FakeWS;
    fr.toys.probeHook = (h) => h === '127.0.0.1';
    await fr.post({ act: 'toys_cfg', url: 'ws://192.168.2.119:12345/' }, {});
    st = await fr.post({ act: 'toys_connect' }, {});
    assert.ok(st.connected && st.devices[0].name === 'Testgerät');
    assert.strictEqual(fr.toys.cfg().url, 'ws://127.0.0.1:12345', 'LAN-IP ohne Antwort → automatisch 127.0.0.1');
    await fr.post({ act: 'toys_cfg', url: 'ws://0.0.0.0:12345' }, {});
    assert.strictEqual(fr.toys.cfg().url, 'ws://127.0.0.1:12345', '0.0.0.0 aus Intiface → 127.0.0.1');
    assert.ok(/umgestellt/.test(st.msg));
    // anderer Client schon verbunden: TCP offen, WebSocket wird sofort geschlossen
    const fr2 = await mk(FRIEND); fr2.nsfw.trusted.push(kp.pub); await fr2.post({ act: 'nsfw_unlock', token: iss.token }, {}); grant18(fr2);
    fr2.toys.probeHook = () => true;
    fr2.toys.WebSocket = class { constructor() { setTimeout(() => this.onclose && this.onclose({}), 5); } close() {} };
    await assert.rejects(fr2.post({ act: 'toys_connect' }, {}), /anderes Programm/);
    fr2.toys.probeHook = () => false;
    await assert.rejects(fr2.post({ act: 'toys_connect' }, {}), /Start Server/);
    fr2.toys.stop(); fr2.tools.stop();
    await fr.post({ act: 'toys_set', device: '0', level: '0.5' }, {});
    assert.strictEqual(sent.filter(m => m.ScalarCmd).pop().ScalarCmd.Scalars[0].Scalar, 0.5);
    await fr.post({ act: 'toys_cfg', ogb: '1', ogb_self: '0', ogb_min: '0' }, {});
    fr.toys.onOsc('/avatar/parameters/OGB/Orf/Vag/PenOthers', [0.8]); await U.sleep(150);
    assert.strictEqual(sent.filter(m => m.ScalarCmd).pop().ScalarCmd.Scalars[0].Scalar, 0.8, 'OGB: Nähe → Stärke');
    const n0 = sent.length; fr.toys.onOsc('/avatar/parameters/OGB/Pen/Dick/TouchSelf', [1]); await U.sleep(150);
    assert.strictEqual(sent.length, n0, 'Self ignoriert');
    r = await fr.post({ act: 'nsfw_panic' }, {});
    assert.ok(fr.nsfw.private && sent.some(m => m.StopAllDevices) && sel.pop() === SAFE && /Panik/.test(r.msg));
    assert.strictEqual(await fr.tools.rpcActivity(), null, 'Privat-Modus: kein Discord-Status');
    // Handy-Fernbedienung (nur 127.0.0.1 im Test)
    process.env.NEXUS_REMOTE_HOST = '127.0.0.1';
    const port = 17000 + Math.floor(Math.random() * 2000);
    const rs = await fr.post({ act: 'remote_cfg', on: '1', port: String(port) }, {});
    await U.sleep(100);
    assert.ok(rs.urls.length >= 0 && rs.token.length > 10);
    const base = 'http://127.0.0.1:' + port;
    // 9.4: Seite ohne Geheimnis, Schlüssel nur im #Fragment; jede Anfrage signiert (Zeit + Nonce), alter ?t=-Link geht nicht mehr
    assert.ok(rs.urls.every(u => /\/#k=[\w-]{43}$/.test(u) && !u.includes('?t=')), 'kein Schlüssel in der übertragenen Adresse');
    const page = await (await fetch(base + '/')).text();
    assert.ok(/PANIK/.test(page) && !page.includes(rs.token), 'Seite enthält keinen Schlüssel');
    const { remoteSig } = require('../backend/remote');
    const rq = (p, body, o = {}) => { const ts = String(o.ts || Date.now()), n = o.n || require('crypto').randomBytes(16).toString('hex'), b = body === undefined ? '' : JSON.stringify(body), m = body === undefined ? 'GET' : 'POST';
        return fetch(base + p, { method: m, headers: { 'X-Nexus-Ts': ts, 'X-Nexus-Nonce': n, 'X-Nexus-Sig': remoteSig(o.key || rs.token, m, p, ts, n, b) }, body: m === 'POST' ? b : undefined }); };
    let old = await (await fetch(base + '/state?t=' + rs.token)).json();
    assert.match(old.error, /Link veraltet/, 'Schlüssel in der URL zählt nicht mehr');
    assert.strictEqual((await rq('/state', undefined, { key: 'A'.repeat(43) })).status, 401, 'falscher Schlüssel');
    assert.strictEqual((await rq('/state', undefined, { ts: Date.now() - 600000 })).status, 401, 'zu alt');
    const once = { n: 'ab'.repeat(16) };
    const rst = await (await rq('/state', undefined, once)).json();
    assert.ok(rst.private === true && rst.pairs.length === 1 && rst.toys.connected);
    assert.strictEqual((await rq('/state', undefined, once)).status, 401, 'Wiederholen geht nicht');
    const bad = await rq('/act', { act: 'nsfw_admin_issue' });
    assert.strictEqual(bad.status, 400, 'nur erlaubte Befehle');
    const okr = await (await rq('/act', { act: 'nsfw_private', on: '0' })).json();
    assert.strictEqual(okr.private, false);
    // die Seite rechnet SHA-256/HMAC selbst – gleich wie Node
    { const js = page.slice(page.indexOf('<script>') + 8, page.indexOf('</script>')), f = new Function(js.slice(js.indexOf('const KH='), js.indexOf('const KB=')) + ';return {sha,hmac,HX};')(), c = require('crypto');
      for (const n of [0, 55, 56, 64, 300]) { const b = c.randomBytes(n), k = c.randomBytes(32); assert.strictEqual(f.HX(f.hmac(k, b)), c.createHmac('sha256', k).update(b).digest('hex')); } }
    // Sperren beim Besitzer
    const rv = await own.post({ act: 'nsfw_admin_revoke', id: iss.items[0].id }, {});
    assert.ok(rv.items[0].revoked);
    fr.remote.stopServer(); fr.toys.stop();
    for (const a of [own, fr, ot]) a.tools.stop();
    delete process.env.NEXUS_OWNER_HASH; delete process.env.NEXUS_REMOTE_HOST;
});

test('2.9.1: Admin (nur Besitzer) – Systeminfo, API-Konsole nur lesen, Ereignis simulieren, Spielereien', async () => {
    const { NexusApp } = require('../backend/app');
    const { hashId } = require('../backend/nsfw');
    const OWNER = 'usr_' + 'a'.repeat(8) + '-1111-2222-3333-444444444444';
    process.env.NEXUS_OWNER_HASH = hashId(OWNER);
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-291-')) } });
    app.game.osc.stopListen();
    let uid = 'usr_' + 'b'.repeat(8) + '-1111-2222-3333-444444444444';
    app.vrc.account = () => ({ vrc_id: uid, me: {} });
    await assert.rejects(app.post({ act: 'admin_sys' }, {}), /Besitzer/);
    uid = OWNER;
    const s = await app.post({ act: 'admin_sys' }, {});
    assert.ok(s.version && s.mem > 0);
    const calls = []; app.tools.call = async (m, p, q) => { calls.push([m, p, q]); return { ok: 1 }; };
    const r = await app.post({ act: 'admin_api', path: '/worlds?search=pug&n=5' }, {});
    assert.deepStrictEqual(calls[0], ['GET', '/worlds', { search: 'pug', n: '5' }]); assert.strictEqual(r.data.ok, 1);
    await assert.rejects(app.post({ act: 'admin_api', path: 'https://evil' }, {}), /ungültig/);
    await assert.rejects(app.post({ act: 'admin_api', path: '/a/../b' }, {}), /ungültig/);
    const seen = []; app.tools.onGameEvent = e => seen.push(e.kind);
    await app.post({ act: 'admin_sim', kind: 'player_join', name: 'Neko' }, {});
    assert.ok(seen.includes('player_join') && [...app.game.state.players.values()].some(p => p.name === 'Neko'));
    const chat = []; app.game.osc.chatbox = async t => { chat.push(t); };
    const d = await app.post({ act: 'admin_fun', kind: 'dice' }, {});
    assert.ok(/^🎲 [1-6]$/.test(chat[0]) && d.msg === chat[0]);
    delete process.env.NEXUS_OWNER_HASH;
    app.tools.stop();
});

test('9.0: Admin → Webseite – Ursprungs-Liste, Adressprüfung, Downloads, gehärtete Gast-Einstellungen', () => {
    const AW = require('../backend/adminweb');
    const allow = AW.origins(['https://ghostnode-labs.dev/', 'https://privat.sylvanclub.eu', 'http://unsicher.example', 'https://u:p@x.example', 'kaputt'], 'https://GhostNode-Labs.dev');
    assert.deepStrictEqual(allow, ['https://ghostnode-labs.dev', 'https://privat.sylvanclub.eu'], 'nur https, ohne Zugangsdaten, ohne Doppelte');
    assert.deepStrictEqual(AW.origins([], ''), []);
    assert.deepStrictEqual(AW.origins(null, null), []);
    // erlaubt
    for (const ok of ['https://ghostnode-labs.dev/admin.php', 'https://ghostnode-labs.dev/admin.php?tab=nx_warn#x', 'https://ghostnode-labs.dev/dashboard.php', 'https://privat.sylvanclub.eu/admin.php', 'https://GHOSTNODE-LABS.DEV/admin.php'])
        assert.ok(AW.allowed(ok, allow), ok);
    // nicht erlaubt: anderes Protokoll, Subdomain, ähnliche Domain, Port, Zugangsdaten, Steuerzeichen, kein String
    for (const bad of ['http://ghostnode-labs.dev/admin.php', 'https://evil.ghostnode-labs.dev/admin.php', 'https://ghostnode-labs.dev.evil.com/admin.php', 'https://ghostnode-labs.devx/',
        'https://ghostnode-labs.dev:8443/admin.php', 'https://user:pw@ghostnode-labs.dev/admin.php', 'https://ghostnode-labs.dev@evil.com/', 'javascript:alert(1)', 'file:///etc/passwd',
        'data:text/html,hi', 'https://ghostnode-labs.dev/\nadmin.php', 'https://ghostnode-labs.dev\\@evil.com', ' https://ghostnode-labs.dev/', '', null, undefined, 42, {}])
        assert.ok(!AW.allowed(bad, allow), String(bad));
    assert.ok(!AW.allowed('https://ghostnode-labs.dev/admin.php', []), 'leere Liste: nichts erlaubt');
    // Entscheidung bei Navigation
    assert.strictEqual(AW.decide('https://ghostnode-labs.dev/admin.php?tab=users', allow), 'allow');
    assert.strictEqual(AW.decide('https://discord.com/oauth2/authorize', allow), 'external');
    assert.strictEqual(AW.decide('http://example.org/', allow), 'external');
    for (const b of ['javascript:alert(1)', 'file:///C:/x', 'vrchat://launch', 'https://u:p@evil.com/', 'chrome://settings']) assert.strictEqual(AW.decide(b, allow), 'block', b);
    // Downloads nur Admin-Exporte
    assert.ok(AW.downloadAllowed('https://ghostnode-labs.dev/admin.php?tab=audit&export=1', allow));
    assert.ok(AW.downloadAllowed('https://ghostnode-labs.dev/backup.php?auto=x.zip', allow));
    for (const b of ['https://ghostnode-labs.dev/downloads.php', 'https://ghostnode-labs.dev/admin.php.exe', 'https://evil.com/admin.php', 'http://ghostnode-labs.dev/backup.php']) assert.ok(!AW.downloadAllowed(b, allow), b);
    // Startadresse und Bereich
    assert.strictEqual(AW.adminUrl('https://ghostnode-labs.dev/'), 'https://ghostnode-labs.dev/admin.php');
    assert.strictEqual(AW.adminUrl('https://ghostnode-labs.dev', 'nx_warn'), 'https://ghostnode-labs.dev/admin.php?tab=nx_warn');
    assert.strictEqual(AW.adminUrl('https://ghostnode-labs.dev', 'x&next=https://evil'), 'https://ghostnode-labs.dev/admin.php', 'ungültiger Bereich fällt weg');
    assert.strictEqual(AW.adminUrl('http://ghostnode-labs.dev'), '');
    // Anhängen nur Besitzer + Partition + erlaubte Adresse
    const src = 'https://ghostnode-labs.dev/admin.php';
    assert.ok(AW.attachOk({ owner: true, partition: AW.PARTITION, src }, allow));
    assert.ok(!AW.attachOk({ owner: false, partition: AW.PARTITION, src }, allow), 'kein Besitzer');
    assert.ok(!AW.attachOk({ owner: true, partition: 'persist:anders', src }, allow), 'fremde Partition');
    assert.ok(!AW.attachOk({ owner: true, partition: '', src }, allow), 'Standard-Sitzung');
    assert.ok(!AW.attachOk({ owner: true, partition: AW.PARTITION, src: 'https://evil.com/' }, allow), 'fremde Adresse');
    // gehärtete Einstellungen: Preload weg, Node aus, Isolation/Sandbox an
    const wp = AW.hardenPrefs({ preload: 'file:///x.js', preloadURL: 'file:///y.js', nodeIntegration: true, contextIsolation: false, sandbox: false, webSecurity: false, webviewTag: true, allowRunningInsecureContent: true });
    assert.ok(!('preload' in wp) && !('preloadURL' in wp));
    assert.strictEqual(wp.nodeIntegration, false); assert.strictEqual(wp.nodeIntegrationInSubFrames, false); assert.strictEqual(wp.contextIsolation, true); assert.strictEqual(wp.sandbox, true);
    assert.strictEqual(wp.webSecurity, true); assert.strictEqual(wp.webviewTag, false); assert.strictEqual(wp.allowRunningInsecureContent, false);
    assert.ok(Object.isFrozen(AW.GUEST_PREFS));
    assert.strictEqual(AW.PARTITION, 'persist:gnadmin');
});

test('9.0: Admin → Webseite – nur Besitzer, eingebettet nur mit Desktop-Host, Öffnen nur GhostNode-Adressen', async () => {
    const { NexusApp } = require('../backend/app');
    const { hashId } = require('../backend/nsfw');
    const S = require('../backend/servers');
    const OWNER = 'usr_' + 'a'.repeat(8) + '-1111-2222-3333-444444444444';
    process.env.NEXUS_OWNER_HASH = hashId(OWNER);
    const opened = [];
    const mk = async host => { const db = await openDatabase(null); const a = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: Object.assign({ userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-aw-')), openExternal: u => opened.push(u) }, host) }); a.game.osc.stopListen(); return a; };
    const app = await mk({});
    let uid = 'usr_' + 'b'.repeat(8) + '-1111-2222-3333-444444444444';
    app.vrc.account = () => ({ vrc_id: uid, me: {}, display_name: 'X' });
    try {
        await assert.rejects(app.post({ act: 'admin_site' }, {}), /Besitzer/);
        await assert.rejects(app.post({ act: 'admin_site_open' }, {}), /Besitzer/);
        uid = OWNER;
        const d = await app.post({ act: 'admin_site', check: '1' }, {});
        assert.strictEqual(d.embed, false, 'Test-Server/Android: nicht einbetten');
        assert.strictEqual(d.reachable, null, 'ohne Einbetten keine Netzanfrage');
        assert.strictEqual(d.url, S.nexus() + '/admin.php');
        assert.strictEqual(d.partition, 'persist:gnadmin');
        assert.ok(d.origins.includes(new URL(S.nexus()).origin));
        await app.post({ act: 'admin_site_open' }, {});
        await app.post({ act: 'admin_site_open', url: S.nexus() + '/admin.php?tab=nx_lic' }, {});
        assert.deepStrictEqual(opened, [S.nexus() + '/admin.php', S.nexus() + '/admin.php?tab=nx_lic']);
        for (const bad of ['https://evil.com/', 'javascript:alert(1)', 'file:///etc/passwd']) await assert.rejects(app.post({ act: 'admin_site_open', url: bad }, {}), /GhostNode/);
        assert.strictEqual(opened.length, 2);
        assert.ok(/nexus-admin-web\.js/.test(app.page()), 'Besitzer bekommt die Webseiten-Ansicht');
        uid = 'usr_' + 'c'.repeat(8) + '-1111-2222-3333-444444444444';
        const pg = app.page();
        assert.ok(!/nexus-admin-web\.js/.test(pg) && !/id="adminWeb"/.test(pg) && !/id="adSub"/.test(pg), 'fremdes Konto: Webseiten-Ansicht gar nicht in der Seite');
        const desk = await mk({ adminWeb: true });
        desk.vrc.account = () => ({ vrc_id: OWNER, me: {} });
        assert.strictEqual((await desk.post({ act: 'admin_site' }, {})).embed, true, 'Desktop-App: einbetten');
        desk.tools.stop();
    } finally { delete process.env.NEXUS_OWNER_HASH; app.tools.stop(); }
});

test('2.9.2: Spielzeug-Verknüpfungen (SPS-Plugs/Sockets/Touch, Ein-/Ausschließen, berührt von, Mutatoren) + Admin nur für Besitzer ausgeliefert', async () => {
    const { NexusApp } = require('../backend/app');
    const { hashId } = require('../backend/nsfw');
    const OWNER = 'usr_' + 'a'.repeat(8) + '-1111-2222-3333-444444444444';
    process.env.NEXUS_OWNER_HASH = hashId(OWNER);
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-292-')) } });
    app.game.osc.stopListen();
    let uid = OWNER;
    app.vrc.account = () => ({ vrc_id: uid, me: {}, display_name: 'X' });
    grant18(app);
    assert.ok(/data-tab="admin"/.test(app.page()) && /nexus-admin\.js/.test(app.page()), 'Besitzer bekommt Admin');
    uid = 'usr_' + 'b'.repeat(8) + '-1111-2222-3333-444444444444';
    const pg = app.page();
    assert.ok(!/data-tab="admin"/.test(pg) && !/data-pane="admin"/.test(pg) && !/nexus-admin\.js/.test(pg), 'fremdes Konto: Admin gar nicht in der Seite');
    uid = OWNER;
    const t = app.toys, sent = [];
    t.ws = { readyState: 1 }; t.req = async m => { sent.push(m); return {}; };
    t.devices.set(0, { index: 0, name: 'Power Masturbator', motors: [{ index: 0, type: 'Vibrate', steps: 100 }] });
    t.devices.set(1, { index: 1, name: 'Deep Diver', motors: [{ index: 0, type: 'Vibrate', steps: 100 }] });
    const last = i => { const l = sent.filter(m => m.ScalarCmd && m.ScalarCmd.DeviceIndex === i); return l.length ? l[l.length - 1].ScalarCmd.Scalars[0].Scalar : null; };
    app.toys.saveCfg({ links_on: '1', idle_stop: '5', links: JSON.stringify({
        'Power Masturbator': [{ type: 'plugs', include: [], exclude: ['Finger'], src: { pen_others: true, touch_others: false } }],
        'Deep Diver': [{ type: 'sockets', include: ['Vag'], src: { pen_others: true }, mut: [{ t: 'dead', v: 2 }, { t: 'scale', v: 2 }] }, { type: 'constant', value: 10 }] }) });
    const osc = (n, v) => t.onOsc('/avatar/parameters/' + n, [v]);
    osc('OGB/Pen/Dick/PenOthers', 0.6); osc('OGB/Pen/Finger/PenOthers', 0.9); osc('OGB/Pen/Dick/TouchOthers', 0.95);
    osc('OGB/Orf/Vag/PenOthers', 0.4); osc('OGB/Orf/Anal/PenOthers', 1);
    t.compute(); await U.sleep(20);
    assert.strictEqual(last(0), 0.6, 'Plug „Dick“ von fremdem Socket; Finger ausgeschlossen; Hände aus');
    assert.strictEqual(last(1), 0.5, 'Socket „Vag“: Totzone 20 % → 0,25, ×2 = 0,5 (Anal nicht eingeschlossen)');
    osc('OGB/Orf/Vag/PenOthers', 0);
    t.compute(); await U.sleep(20);
    assert.strictEqual(last(1), 0.1, 'nichts drin → Konstant 10 % bleibt');
    assert.ok(t.status().zones.plugs.includes('Dick') && t.status().zones.sockets.includes('Anal'), 'gefundene Zonen für die Auswahl');
    await app.post({ act: 'toys_stop' }, {});
    assert.strictEqual(app.toys.cfg().links_on, false, 'Not-Aus schaltet Verknüpfungen aus');
    delete process.env.NEXUS_OWNER_HASH;
    app.toys.stop(); app.tools.stop();
});

test('2.11.0: NSFW-Spielereien – Muster (alle 8), Dauer läuft ab, Überraschung, Statistik, Chatbox (Privat sperrt), Consent, Handy erlaubt', async () => {
    const { NexusApp } = require('../backend/app');
    const { hashId } = require('../backend/nsfw');
    const { PATTERNS } = require('../backend/toys');
    const { ALLOWED } = require('../backend/remote');
    const OWNER = 'usr_' + 'c'.repeat(8) + '-1111-2222-3333-444444444444';
    process.env.NEXUS_OWNER_HASH = hashId(OWNER);
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-211-')) } });
    app.game.osc.stopListen();
    app.vrc.account = () => ({ vrc_id: OWNER, me: {}, display_name: 'X' });
    grant18(app);
    const t = app.toys, sent = [], chat = [];
    app.game.osc.chatbox = async (x) => { chat.push(x); };
    await assert.rejects(app.post({ act: 'toys_pattern', id: 'welle' }, {}), /verbinden/);
    t.ws = { readyState: 1 }; t.req = async m => { sent.push(m); return {}; };
    t.devices.set(0, { index: 0, name: 'Testgerät', motors: [{ index: 0, type: 'Vibrate', steps: 100 }] });
    const last = () => { const l = sent.filter(m => m.ScalarCmd); return l.length ? l[l.length - 1].ScalarCmd.Scalars[0].Scalar : null; };
    // jedes Muster liefert Werte 0…1
    for (const [id, p] of Object.entries(PATTERNS)) { const s = {}; for (let x = 0; x < 30; x += 0.37) { const v = p.f(x, s); assert.ok(v >= 0 && v <= 1, id + ' @' + x + ' = ' + v); } }
    await assert.rejects(app.post({ act: 'toys_pattern', id: 'quatsch' }, {}), /Unbekannt/);
    let st = await app.post({ act: 'toys_pattern', id: 'puls', speed: '1', strength: '50', seconds: '0' }, {});
    assert.ok(/Puls/.test(st.msg) && st.pattern.id === 'puls' && st.pattern.left === 0, 'endlos');
    t.compute(); await U.sleep(10);
    assert.strictEqual(last(), 0.5, 'Puls-Spitze × 50 %');
    // Dauer abgelaufen → aus
    await app.post({ act: 'toys_pattern', id: 'welle', seconds: '1' }, {});
    t.pat.until = Date.now() - 1; t.compute(); await U.sleep(10);
    assert.strictEqual(t.pat, null); assert.strictEqual(last(), 0, 'nach Ablauf aus');
    st = await app.post({ act: 'toys_surprise' }, {});
    assert.ok(st.pattern && st.pattern.name.includes('Überraschung') && st.pattern.left >= 19 && st.pattern.left <= 60, 'Überraschung 20–60 s, Muster geheim');
    st = await app.post({ act: 'toys_stop' }, {});
    assert.strictEqual(st.pattern, null, 'Not-Aus beendet Muster');
    t.idle();
    assert.ok(st.stats.peak >= 50 && st.stats.patterns === 3, 'Statistik: Spitze & Anzahl');
    st = await app.post({ act: 'toys_stats_reset' }, {});
    assert.strictEqual(st.stats.patterns, 0);
    // Chatbox-Spielereien
    await app.post({ act: 'nsfw_chat', text: '  🔥   in Stimmung ' }, {});
    assert.strictEqual(chat.pop(), '🔥 in Stimmung');
    await app.post({ act: 'nsfw_consent' }, {});
    assert.ok(/Alles okay/.test(chat.pop()));
    await app.post({ act: 'nsfw_private', on: '1' }, {});
    await assert.rejects(app.post({ act: 'nsfw_chat', text: 'x' }, {}), /Privat/);
    await app.post({ act: 'nsfw_chat', text: 'x'.repeat(300) }, {}).catch(() => {});
    await app.post({ act: 'nsfw_private', on: '0' }, {});
    await app.post({ act: 'nsfw_chat', text: 'y'.repeat(300) }, {});
    assert.strictEqual(chat.pop().length, 144, 'auf 144 Zeichen gekürzt');
    for (const a of ['toys_surprise', 'toys_pattern', 'toys_pattern_stop', 'nsfw_consent']) assert.ok(ALLOWED.includes(a), 'Handy darf ' + a);
    assert.ok(!ALLOWED.includes('nsfw_chat'), 'freier Chatbox-Text nicht übers Handy');
    // Fremde ohne Schlüssel: gesperrt
    app.vrc.account = () => ({ vrc_id: 'usr_' + 'd'.repeat(8) + '-1111-2222-3333-444444444444', me: {}, display_name: 'Y' });
    await assert.rejects(app.post({ act: 'toys_surprise' }, {}), /freigeschaltet/);
    await assert.rejects(app.post({ act: 'nsfw_chat', text: 'x' }, {}), /freigeschaltet/);
    delete process.env.NEXUS_OWNER_HASH;
    app.toys.stop(); app.tools.stop();
});

test('2.12.0 / 9.4: Spielzeug-Fernsteuerung über User-ID – Schlüssel je Partner-Paar (E2E-Chat), Signatur, Server trägt Absender ein, Heimnetz-Kopplung, Doppelt, Höchststärke, Panik', async () => {
    const http = require('http');
    const { NexusApp } = require('../backend/app');
    const { hashId } = require('../backend/nsfw');
    const OWN = 'usr_' + 'e'.repeat(8) + '-1111-2222-3333-444444444444', PART = 'usr_' + 'f'.repeat(8) + '-1111-2222-3333-444444444444', EVIL = 'usr_' + 'd'.repeat(8) + '-1111-2222-3333-444444444444';
    process.env.NEXUS_OWNER_HASH = hashId(OWN); process.env.NEXUS_REMOTE_HOST = '127.0.0.1'; process.env.NEXUS_TOY_UDP = '17991';
    // Briefkasten wie toyrelay.php ab 9.4: der Server setzt „from“ aus dem Konto-Token (mitgeschicktes „from“ zählt nicht)
    const boxes = {}, who = { ['b'.repeat(64)]: OWN, ['c'.repeat(64)]: PART, ['9'.repeat(64)]: EVIL };
    const relay = http.createServer(async (req, res) => {
        let raw = ''; for await (const c of req) raw += c; const d = JSON.parse(raw), a = new URL(req.url, 'http://x').searchParams.get('a'), out = o => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
        if (a === 'send') { if (!boxes[d.to]) return out({ error: 'Empfänger hat die Fernsteuerung über diese Webseite nicht an.' }); const m = JSON.parse(d.msg); delete m.from; m.from = who[d.token] || ''; boxes[d.to].m.push(JSON.stringify(m)); return out({ ok: true }); }
        const b = boxes[d.to] = boxes[d.to] || { k: d.key, m: [] }; if (b.k !== d.key) return out({ error: 'fremd' }); const m = b.m; b.m = []; out({ msgs: m });
    });
    await new Promise(r => relay.listen(0, '127.0.0.1', r));
    process.env.NEXUS_RELAY_BASE = process.env.NEXUS_TEST_RELAY || 'http://127.0.0.1:' + relay.address().port;   // NEXUS_TEST_RELAY = echtes toyrelay.php (php -S)
    const mk = async uid => { const db = await openDatabase(null); const a = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-212-')) } }); a.game.osc.stopListen(); a.vrc.account = () => ({ vrc_id: uid, me: {}, display_name: uid === OWN ? 'Besitzer' : 'Partner' }); return a; };
    const O = await mk(OWN), P = await mk(PART);
    const pub = O.nsfw.makeOwnerKey(); P.nsfw.trusted.push(pub);
    grant18(O); grant18(P);
    O.account.store(Object.assign(O.account.load(), { token: 'b'.repeat(64) })); P.account.store(Object.assign(P.account.load(), { token: 'c'.repeat(64) }));
    // E2E-Chat (Mock): Steuer-Nachricht kommt beim Gegenüber an, Absender = echte Kontoseite
    const apps = { [OWN]: O, [PART]: P }, chatLog = [];
    for (const [me, a] of Object.entries(apps)) a.chat.sendPayload = async (uid, msg) => { chatLog.push([me, uid, msg]); const to = apps[uid]; if (!to) throw new Error('Diese Person hat den Chat noch nicht eingerichtet'); to.chat.handle({ from: me, at: Math.floor(Date.now() / 1000) }, JSON.parse(JSON.stringify(msg)), uid); return msg; };
    const peers = new Set([PART, OWN]);   // GhostNode-Abfrage „ist Verified 18+ mit NSFW an?“ (Mock)
    O.account.peer = P.account.peer = async uid => peers.has(uid);
    const t = O.toys, sent = []; t.ws = { readyState: 1 }; t.req = async m => { sent.push(m); return {}; };
    t.devices.set(0, { index: 0, name: 'Testgerät', motors: [{ index: 0, type: 'Vibrate', steps: 100 }] });
    const last = () => { const l = sent.filter(m => m.ScalarCmd); return l.length ? l[l.length - 1].ScalarCmd.Scalars[0].Scalar : null; };
    // nicht auf der Liste → kein Schlüssel, nichts geht raus
    await O.post({ act: 'tremote_cfg', recv_on: '1', lan_port: '17990', max: '60', allow: '' }, {});
    await U.sleep(150);
    await P.post({ act: 'tremote_cfg', t_uid: 'https://vrchat.com/home/user/' + OWN }, {});
    await assert.rejects(P.post({ act: 'tremote_send', c: 'ping' }, {}), /Noch kein gemeinsamer Schlüssel/);
    assert.strictEqual((await P.post({ act: 'tremote_state' }, {})).t_key, 'none');
    // auf die Liste → Schlüssel geht automatisch über den E2E-Chat an genau diese Person
    await O.post({ act: 'tremote_cfg', allow: PART + ' | Partner' }, {});
    for (let i = 0; i < 60 && !chatLog.some(x => x[0] === OWN && x[1] === PART && x[2].t === 'toykey'); i++) await U.sleep(50);   // Schlüsselversand läuft asynchron (unter Last langsamer)
    const grant = chatLog.find(x => x[0] === OWN && x[1] === PART && x[2].t === 'toykey' && x[2].op === 'grant');
    assert.ok(grant, 'chat: ' + JSON.stringify(chatLog) + ' keys ' + JSON.stringify(O.toyremote.keys()) + ' acc ' + !!O.account.current() + ' ' + O.toyremote.allowed());
    assert.ok(grant && O.toyremote.hostKey(PART) && P.toyremote.ctlKey(OWN).equals(O.toyremote.hostKey(PART)), 'Schlüssel übergeben');
    assert.strictEqual((await O.post({ act: 'tremote_state' }, {})).keys[0].state, 'sent');
    assert.ok(!O.db.setting('toyremote_cfg', '').includes(grant[2].k), 'Schlüssel nicht in den Einstellungen');
    let st = await P.post({ act: 'tremote_send', c: 'ping' }, {});
    assert.strictEqual(P.toyremote.status().ctrl.via, 'lan', 'im Heimnetz per UDP gefunden');
    assert.ok(st.ctrl.ack.ok && /verbunden mit Besitzer/.test(st.ctrl.ack.msg), st.ctrl.ack.msg);
    await P.post({ act: 'tremote_send', c: 'set', lv: '1' }, {});
    assert.strictEqual(last(), 0.6, 'Höchststärke 60 %');
    assert.strictEqual(O.toyremote.status().active.name, 'Partner');
    // 9.4: ohne Signatur (alte Version / gefälscht) → abgewiesen; „Stopp“ geht immer
    const raw = { v: 1, from: PART, to: OWN, tok: '', ts: Date.now(), c: 'set', a: { lv: 1 } };
    await assert.rejects(O.toyremote.receive(Object.assign({}, raw, { n: '01'.repeat(10) }), 'lan'), /Partner muss VRC Nexus aktualisieren/);
    const evilKey = require('crypto').randomBytes(32);
    await assert.rejects(O.toyremote.receive(P.toyremote.signCmd(Object.assign({}, raw, { n: '02'.repeat(10) }), evilKey), 'lan'), /nicht echt/, 'falscher Schlüssel');
    const forged = P.toyremote.signCmd(Object.assign({}, raw, { n: '03'.repeat(10) }), P.toyremote.ctlKey(OWN)); forged.p = JSON.stringify({ c: 'set', a: { lv: 1, x: 1 } });
    await assert.rejects(O.toyremote.receive(forged, 'lan'), /nicht echt/, 'veränderter Befehl');
    await O.toyremote.receive(Object.assign({}, raw, { c: 'stop', n: '04'.repeat(10) }), 'lan');
    assert.strictEqual(last(), 0, 'Stopp ohne Signatur wirkt');
    // LAN-Endpunkt ohne Anmeldung: nichts
    const lanPost = body => fetch('http://127.0.0.1:17990/toy', { method: 'POST', body: JSON.stringify(body) }).then(async x => ({ status: x.status, j: await x.json() }));
    assert.strictEqual((await lanPost(Object.assign({}, raw, { n: '05'.repeat(10) }))).status, 403);
    // Doppelt, Absender ohne Verified 18+, zu alt
    const signed = o => P.toyremote.signCmd(Object.assign({ v: 1, from: PART, to: OWN, ts: Date.now(), c: 'stop', a: {} }, o), P.toyremote.ctlKey(OWN));
    const m = signed({ n: 'ab'.repeat(10) });
    await O.toyremote.receive(m, 'lan');
    await assert.rejects(O.toyremote.receive(m, 'lan'), /doppelt/);
    peers.delete(PART);
    await assert.rejects(O.toyremote.receive(signed({ n: 'cd'.repeat(10), c: 'set', a: { lv: 1 } }), 'lan'), /keine NSFW-Freigabe/);
    assert.ok((await O.toyremote.receive(signed({ n: 'ce'.repeat(10) }), 'lan')).ok, '„Stopp“ geht auch, wenn die Freigabe des Partners weg ist');
    peers.add(PART);
    await assert.rejects(O.toyremote.receive(signed({ n: 'ef'.repeat(10), ts: Date.now() - 61000 }), 'lan'), /zu alt/);
    // ohne Lebenszeichen → aus
    await P.post({ act: 'tremote_send', c: 'set', lv: '0.5' }, {});
    assert.strictEqual(last(), 0.3);
    P.toyremote.ctrl.lv = 0; O.toyremote.remoteAt = Date.now() - 16000; O.toyremote.tick();
    await U.sleep(20); assert.strictEqual(last(), 0, 'nach 15 s ohne Signal aus');
    // 9.4: falscher „PC“ im WLAN (antwortet auf die Suche) – Antwort ohne gültige Signatur wird verworfen
    const fake = http.createServer((q, r) => { r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify({ ok: true, msg: '✔ verbunden mit Besitzer', lv: 0 })); });
    await new Promise(r => fake.listen(0, '127.0.0.1', r));
    await P.post({ act: 'tremote_cfg', t_addr: '127.0.0.1:' + fake.address().port }, {});
    await assert.rejects(P.post({ act: 'tremote_send', c: 'ping' }, {}), /Antwort nicht echt/);
    await P.post({ act: 'tremote_cfg', t_addr: '' }, {}); fake.close();
    // Internet: Heimnetz beim Besitzer aus → Weg über den Briefkasten
    await O.post({ act: 'tremote_cfg', lan: '0' }, {});
    await O.toyremote.pollWeb();
    P.toyremote.ctrl.via = ''; P.toyremote.ctrl.addr = '';
    st = await P.post({ act: 'tremote_send', c: 'pattern', id: 'welle', strength: '100' }, {});
    assert.strictEqual(st.ctrl.via, 'web', 'nicht im Heimnetz → Internet');
    for (let i = 0; i < 40 && !(t.pat && t.pat.id === 'welle'); i++) { await U.sleep(50); await O.toyremote.pollWeb(); }   // unter Last (Windows-CI) langsamer
    assert.ok(t.pat && t.pat.id === 'welle' && t.pat.strength <= 0.6 && t.pat.until - t.pat.start <= 600000, 'Muster gedeckelt');
    const ackOk = () => { const a = P.toyremote.status().ctrl.ack; return !!(a && a.via === 'web' && a.ok); };
    for (let i = 0; i < 40 && !ackOk(); i++) { await P.toyremote.pollWeb(); if (!ackOk()) await U.sleep(50); }
    assert.ok(ackOk(), 'Antwort über den Briefkasten');
    // 9.4: fremdes Konto schickt über den Briefkasten mit „from“ = Partner → Server trägt den echten Absender ein → abgewiesen
    const { uidHash } = require('../backend/toyremote');
    const logN = O.toyremote.log.length;
    await fetch(process.env.NEXUS_RELAY_BASE + '/toyrelay.php?a=send', { method: 'POST', body: JSON.stringify({ token: '9'.repeat(64), to: uidHash(OWN), msg: JSON.stringify(signed({ n: '77'.repeat(10), c: 'set', a: { lv: 1 } })) }) });
    t.pat = null; const before = last();
    await O.toyremote.pollWeb(); await U.sleep(30);
    assert.strictEqual(last(), before, 'nichts ausgeführt');
    assert.ok(O.toyremote.log.slice(0, O.toyremote.log.length - logN + 1).some(l => /Freigabeliste/.test(l.txt) && l.who === EVIL), 'als fremdes Konto erkannt');
    // fremder Briefkasten-Schlüssel kann nicht mitlesen
    const r = await fetch(process.env.NEXUS_RELAY_BASE + '/toyrelay.php?a=poll', { method: 'POST', body: JSON.stringify({ to: uidHash(OWN), key: 'x'.repeat(48) }) }).then(x => x.json());
    assert.ok(r.error, 'Briefkasten nur mit Schlüssel');
    // 9.4: Heimnetz-Kopplung mit einmaligem Code (ohne Chat): Schlüssel neu aushandeln
    await O.post({ act: 'tremote_cfg', lan: '1' }, {});
    await U.sleep(150);
    { const ko = O.toyremote.keys(); delete ko.host[PART.toLowerCase()]; O.toyremote.saveKeys(ko); const kp = P.toyremote.keys(); delete kp.ctl[OWN.toLowerCase()]; P.toyremote.saveKeys(kp); }
    O.chat.sendPayload = async () => { throw new Error('Diese Person hat den Chat noch nicht eingerichtet'); };
    let os1 = await O.post({ act: 'tremote_lan_code' }, {});
    assert.ok(/^[a-z0-9]{4}-[a-z0-9]{4}$/.test(os1.lan_code.code));
    await assert.rejects(P.post({ act: 'tremote_lan_pair', code: 'aaaa-aaaa' }, {}), /Falscher Code/);
    const pr = await P.post({ act: 'tremote_lan_pair', code: os1.lan_code.code }, {});
    assert.ok(/Gekoppelt/.test(pr.msg) && pr.t_key === 'lan', JSON.stringify(pr.t_key));
    assert.ok(O.toyremote.hostKey(PART).equals(P.toyremote.ctlKey(OWN)), 'gleicher Schlüssel auf beiden Seiten');
    assert.strictEqual(O.toyremote.status().lan_code, null, 'Code nur einmal');
    P.toyremote.ctrl.via = ''; P.toyremote.ctrl.addr = '';
    st = await P.post({ act: 'tremote_send', c: 'ping' }, {});
    assert.ok(st.ctrl.ack.ok && st.ctrl.via === 'lan', 'nach Heimnetz-Kopplung: ' + JSON.stringify(st.ctrl));
    // Partner von der Liste → Schlüssel weg (und Entzug geht an den Partner, wenn er per Chat kam)
    await O.post({ act: 'tremote_cfg', allow: '' }, {}); await U.sleep(30);
    assert.strictEqual(O.toyremote.hostKey(PART), null, 'Schlüssel entfernt');
    await assert.rejects(O.toyremote.receive(signed({ n: '99'.repeat(10) }), 'lan'), /Freigabeliste/);
    // Selbsttest mit der eigenen ID (ohne Freigabeliste, direkt auf diesem PC, eigener Schlüssel)
    await O.post({ act: 'tremote_cfg', lan: '1', allow: '', t_uid: OWN }, {});
    await U.sleep(150);
    st = await O.post({ act: 'tremote_send', c: 'ping' }, {});
    assert.ok(st.ctrl.ack.ok && st.ctrl.via === 'lan', 'Selbsttest: ' + JSON.stringify(st.ctrl));
    await O.post({ act: 'tremote_send', c: 'set', lv: '1' }, {});
    assert.strictEqual(last(), 0.6, 'Selbsttest steuert eigenes Spielzeug (gedeckelt)');
    assert.strictEqual(O.toyremote.status().active.name, 'Du (Selbsttest)');
    // Panik
    await O.post({ act: 'nsfw_panic' }, {});
    assert.strictEqual(O.toyremote.cfg().recv_on, false, 'Panik schaltet Empfang aus');
    await assert.rejects(O.toyremote.receive(Object.assign({}, m, { n: '12'.repeat(10), ts: Date.now() }), 'lan'), /aus/);
    for (const a of [O, P]) { a.toyremote.stop(); a.toys.stop(); a.tools.stop(); }
    relay.close();
    for (const k of ['NEXUS_OWNER_HASH', 'NEXUS_REMOTE_HOST', 'NEXUS_TOY_UDP', 'NEXUS_RELAY_BASE']) delete process.env[k];
});

test('2.13.0: 🔞 NSFW-Changelog getrennt – öffentlich „***“, in der App nur freigeschaltet; Release-Notizen & Discord', async () => {
    const http = require('http');
    const { NexusApp } = require('../backend/app');
    const { hashId } = require('../backend/nsfw');
    const { buildNsfw } = require('../scripts/changelog-build');
    assert.deepStrictEqual(require('../backend/changelog-nsfw.json'), buildNsfw(), 'changelog-nsfw.json ist veraltet');
    const cl = require.resolve('../backend/changelog.json'), cn = require.resolve('../backend/changelog-nsfw.json');
    const keep = [require.cache[cl].exports, require.cache[cn].exports];
    require.cache[cl].exports = [{ version: '9.9.9', title: 'Test', body: '- 🎉 Öffentlich\n- 🔞 *** (nur in der App sichtbar, wenn NSFW freigeschaltet ist)' }];
    require.cache[cn].exports = [{ version: '9.9.9', title: 'Geheim', body: '- 💋 Geheime Neuerung' }];
    const OWN = 'usr_' + '1'.repeat(8) + '-1111-2222-3333-444444444444';
    process.env.NEXUS_OWNER_HASH = hashId(OWN);
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-213-')) } });
    app.game.osc.stopListen();
    let uid = 'usr_' + '2'.repeat(8) + '-1111-2222-3333-444444444444';
    app.vrc.account = () => ({ vrc_id: uid, me: {}, display_name: 'X' });
    let b = app.about({ n: 5 }).changelog[0].body;
    assert.ok(/🔞 \*\*\*/.test(b) && !/Geheim/.test(b), 'gesperrt: nur ***');
    uid = OWN;
    b = app.about({ n: 5 }).changelog[0].body;
    assert.ok(/🔞 \*\*\*/.test(b), 'auch Besitzer ohne Verified 18+: nur ***');
    grant18(app);
    b = app.about({ n: 5 }).changelog[0].body;
    assert.ok(/Geheime Neuerung/.test(b) && /🔞 NSFW – Geheim/.test(b) && !/\*\*\* \(nur/.test(b) && /Öffentlich/.test(b), 'freigeschaltet: NSFW statt ***');
    require.cache[cl].exports = keep[0]; require.cache[cn].exports = keep[1];
    // Release-Notizen & Discord-Nachricht aus der README (öffentlicher Teil)
    const { section, discord } = require('../scripts/release-notes');
    const { VERSION } = require('../backend/vrchat');
    assert.ok(section(VERSION), 'aktuelle Version steht in der README');
    const d = discord(VERSION, 'https://github.com/x/releases/tag/v');
    assert.ok(d.embeds[0].title.includes(VERSION) && d.embeds[0].description.length <= 4096 && d.allowed_mentions.parse.length === 0);
    const { discordNsfw } = require('../scripts/release-notes');
    assert.strictEqual(discordNsfw('0.0.1'), null, 'ohne NSFW-Teil kein Post im NSFW-Kanal');
    // 💬 Discord-Einladung unter „Über“ und in der News
    assert.strictEqual(app.about().discord, require('../backend/links.json').discord);
    assert.ok(/^https:\/\/discord\.gg\//.test(app.about().discord));
    assert.strictEqual(app.about().patreon, 'https://www.patreon.com/cw/VRCNexusTools'); assert.ok(Array.isArray(app.about().supporters));
    { const srv = http.createServer((q, r) => r.end(JSON.stringify([{ name: 'Foxy', tier: 'Gold' }, { name: '', tier: 'x' }]))); await new Promise(r => srv.listen(0, '127.0.0.1', r));
      process.env.NEXUS_SUPPORTERS_URL = 'http://127.0.0.1:' + srv.address().port + '/s.json';
      const ls = await app.post({ act: 'about_supporters' }, {}); assert.ok(ls.live && ls.supporters.length === 1 && ls.supporters[0].name === 'Foxy', 'live Unterstützer');
      app._sup = null; srv.close(); process.env.NEXUS_SUPPORTERS_URL = 'http://127.0.0.1:9/x';
      const off = await app.post({ act: 'about_supporters' }, {}); assert.ok(!off.live && Array.isArray(off.supporters), 'offline → mitgelieferte Liste');
      delete process.env.NEXUS_SUPPORTERS_URL; }
    assert.ok(d.embeds[0].fields.some(f => f.name === '💬 Discord'), 'Discord-Link in der News');
    delete process.env.NEXUS_OWNER_HASH;
    app.tools.stop(); if (app.toys) app.toys.stop(); if (app.toyremote) app.toyremote.stop();
});

test('1.7: Wörterbuch (EN/FR/JA) vollständig und Platzhalter stimmen', () => {
    const fs = require('fs'), path = require('path'), vm = require('vm');
    const file = path.join(__dirname, '..', 'renderer', 'js', 'i18n-dict.js');
    const box = { window: {} };
    vm.runInNewContext(fs.readFileSync(file, 'utf8'), box);
    const d = box.window.NexusDict;
    assert.ok(d && d.en && d.fr && d.ja, 'Wörterbuch fehlt');
    const keys = Object.keys(d.en);
    assert.ok(keys.length > 1000, 'zu wenige Einträge: ' + keys.length);
    for (const l of ['fr', 'ja']) assert.deepStrictEqual(Object.keys(d[l]).sort(), keys.slice().sort(), l + ': Einträge fehlen');
    const n = s => (s.match(/#/g) || []).length;
    for (const k of keys) for (const l of ['en', 'fr', 'ja']) assert.strictEqual(n(d[l][k]), n(k), l + ': Platzhalter in „' + k + '“');
    // Datei ist aktuell gebaut (tsv neuer als js → vergessen zu bauen)
    const tsv = fs.readdirSync(path.join(__dirname, '..', 'renderer', 'i18n')).map(f => fs.statSync(path.join(__dirname, '..', 'renderer', 'i18n', f)).mtimeMs);
    if (!process.env.CI) assert.ok(Math.max(...tsv) <= fs.statSync(file).mtimeMs + 1000, 'i18n-dict.js ist veraltet – node scripts/i18n-build.js ausführen');
});

test('2.10.2 Handy-crypto kann alle Hashes, die das Backend nutzt', () => {
    const shim = path.join(__dirname, '..', '..', 'vrc-nexus-android', 'src', 'shims', 'crypto.js');
    if (!fs.existsSync(shim)) return;
    const sc = require(shim), nc = require('crypto'), dir = path.join(__dirname, '..', 'backend'), algs = new Set();
    for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.js'))) for (const m of fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/createHash\('([a-z0-9]+)'\)/g)) algs.add(m[1]);
    assert.ok(algs.has('sha256'));
    for (const a of algs) for (const n of [0, 3, 55, 56, 64, 200]) { const b = nc.randomBytes(n); assert.strictEqual(sc.createHash(a).update(b).digest('hex'), nc.createHash(a).update(b).digest('hex'), a + ' / ' + n); }
});

test('3.0.0: Puls – gemeinsame Quelle (OSC, HypeRate-Mock), Avatar-Parameter, Verlauf, Platzhalter, Stream Deck, HUD', async () => {
    const { NexusApp } = require('../backend/app');
    const { WebSocketServer } = require('ws');
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => 'enc:' + s, decrypt: s => s.replace(/^enc:/, '') }, host: { userData: os.tmpdir() } });
    app.game.osc.stopListen();
    const sent = [];
    app.game.osc.send = async (a, v) => { sent.push([a, v]); };
    const post = (act, d) => app.post(Object.assign({ act }, d || {}), {});
    let r = await post('hr_get');
    assert.strictEqual(r.cfg.source, 'off'); assert.strictEqual(r.bpm, 0);
    await assert.rejects(post('hr_save', { source: 'quatsch' }), /Quelle/);
    // OSC/Smartwatch: Parameter „HR“ kommt herein (Name tolerant), nichts wird zurückgeschickt (Schleife)
    await post('hr_save', { source: 'osc', osc_in: 'hr, HeartRate' });
    for (const f of app.game.osc.taps) f('/avatar/parameters/Heart_Rate', [77]);
    for (const f of app.game.osc.taps) f('/avatar/parameters/HR', [81]);
    r = await post('hr_get');
    assert.strictEqual(r.bpm, 81); assert.ok(r.active); assert.strictEqual(r.from, 'osc');
    assert.ok(!sent.length, 'bei OSC-Quelle darf nichts zurückgehen');
    assert.strictEqual(app.game.fill('{puls} bpm'), '81 bpm');
    for (const f of app.game.osc.taps) f('/avatar/parameters/HR', [0.4]);   // Float-Variante 0…1
    assert.strictEqual(app.heart.bpm, 102);
    // HypeRate-Mock (Phoenix-Kanal)
    const wss = new WebSocketServer({ port: 0 });
    let joined = '', token = '';
    wss.on('connection', (ws, req) => {
        token = new URL(req.url, 'http://x').searchParams.get('token');
        ws.on('message', m => { const j = JSON.parse(String(m)); if (j.event === 'phx_join') { joined = j.topic; ws.send(JSON.stringify({ topic: j.topic, event: 'phx_reply', payload: { status: 'ok' }, ref: j.ref })); setTimeout(() => ws.send(JSON.stringify({ topic: j.topic, event: 'hr_update', payload: { hr: 95 } })), 30); } });
    });
    await new Promise(res => wss.on('listening', res));
    process.env.NEXUS_HYPERATE_WS = 'ws://127.0.0.1:' + wss.address().port;
    await assert.rejects(post('hr_save', { hyperate_id: 'nicht gültig!' }), /HypeRate/);
    await assert.rejects(post('hr_hyperate_key', { token: 'x' }), /HypeRate/);
    await post('hr_hyperate_key', { token: 'test-hyperate-key-123' });
    assert.ok(db.setting('heart_hyperate', '').startsWith('enc:'), 'Schlüssel nicht verschlüsselt');
    await post('hr_save', { source: 'hyperate', hyperate_id: 'https://app.hyperate.io/ab12', min: 60, max: 160, param: 'HeartRate' });
    for (let i = 0; i < 50 && app.heart.bpm !== 95; i++) await U.sleep(20);
    assert.strictEqual(joined, 'hr:ab12'); assert.strictEqual(token, 'test-hyperate-key-123');
    assert.strictEqual(app.heart.bpm, 95);
    const got = Object.fromEntries(sent.map(([a, v]) => [a.replace('/avatar/parameters/', ''), v]));
    assert.strictEqual(got.HR, 95); assert.strictEqual(got.isHRActive, true); assert.strictEqual(got.tensHR, 9); assert.strictEqual(got.onesHR, 5);
    assert.strictEqual(got.HRPercent.float, 0.35); assert.strictEqual(got.HeartRate, 95);
    // Verlauf, Werte für Startseite, Stream Deck und SteamVR-HUD
    r = await post('hr_get');
    assert.ok(r.hist.length >= 1 && r.stats.max >= 95);
    assert.strictEqual(app.home.data().heart.bpm, 95);
    assert.strictEqual(app.tools.apiState().heart.bpm, 95);
    app.settings.save({ 'vr.overlay_hud_items': 'puls,zeit' });
    assert.ok(app.hudState().items.some(i => i.key === 'puls' && i.value === '95'));
    // Chatbox-Modul nutzt dieselbe Quelle
    await post('cm_save', { mod: 'heart', mod_on: '1' });
    r = await post('cm_get', { refresh: '1' });
    assert.strictEqual(r.values.puls, '95'); assert.strictEqual(r.hr_source, 'hyperate');
    // weg → „aus“ an den Avatar
    app.heart.at = Date.now() - 60000; sent.length = 0; await app.heart.refresh();
    assert.ok(sent.some(([a, v]) => a.endsWith('/isHRActive') && v === false));
    assert.strictEqual(app.game.fill('[{puls}]'), '[]');
    await post('hr_save', { source: 'off' });
    app.heart.stop(); app.chatmods.stop(); app.tools.stop(); wss.close();
    delete process.env.NEXUS_HYPERATE_WS;
});

test('3.0.0: Warnliste über GhostNode (Mock) – Schlüssel nötig, Kennzeichen, Alarm nie in Chatbox, Moderator schaltet kein NSFW frei', async () => {
    const crypto = require('crypto');
    const { NexusApp } = require('../backend/app');
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    const pub = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
    const b64u = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const tok = (uid, f) => { const body = b64u(JSON.stringify({ v: 1, id: 'k1', uid, f, iat: 1, exp: 0 })); return 'NXK1.' + body + '.' + b64u(crypto.sign(null, Buffer.from(body), privateKey)); };
    const ME = 'usr_00000000-0000-4000-8000-000000000001', BAD = 'usr_00000000-0000-4000-8000-000000000009';
    // Mock von nexuswarn.php
    const seen = [];
    const items = [{ id: BAD, name: 'Bad Guy', count: 2, reasons: { crasher: 2 }, reason: 'crasher', first: 1, last: 2, mine: false }];
    const srv = require('http').createServer((req, res) => {
        let b = ''; req.on('data', c => { b += c; }); req.on('end', () => {
            const a = new URL(req.url, 'http://x').searchParams.get('a'), j = JSON.parse(b);
            seen.push([a, j]);
            res.setHeader('Content-Type', 'application/json');
            if (!/^NXK1\./.test(j.token || '')) { res.statusCode = 400; return res.end(JSON.stringify({ error: 'Kein Schlüssel' })); }
            if (a === 'list') return res.end(JSON.stringify({ items, mine: [], me: { listed: false }, min: 2, admin: true }));
            if (a === 'report') return res.end(JSON.stringify({ ok: true }));
            if (a === 'admin_list') return res.end(JSON.stringify({ min: 2, revoked: [], reports: [], appeals: [], log: [] }));
            res.end(JSON.stringify({ ok: true }));
        });
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    process.env.NEXUS_WARN_BASE = 'http://127.0.0.1:' + srv.address().port;
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir(), notify: (t, b) => notes.push(t + ' ' + b) } });
    const notes = [], chat = [];
    app.game.osc.stopListen();
    app.game.osc.chatbox = async t => { chat.push(t); };
    app.nsfw.myId = () => ME;
    app.nsfw.trusted.push(pub);
    const post = (act, d) => app.post(Object.assign({ act }, d || {}), {});
    // ohne Schlüssel: verständlicher Fehler, nichts geht raus
    await assert.rejects(post('warn_list', { refresh: '1' }).then(r => { if (r.error) throw new Error(r.error); }), /Freischalt-Schlüssel/);
    // Moderator-Schlüssel: Warnliste ja, NSFW nein
    db.setSetting('nsfw_token', tok(ME, ['mod']));
    const acc = app.nsfw.access();
    assert.strictEqual(acc.unlocked, false); assert.strictEqual(acc.mod, true);
    let r = await post('warn_list', { refresh: '1' });
    assert.strictEqual(r.items.length, 1); assert.strictEqual(r.admin, true);
    assert.ok(seen.some(([a, j]) => a === 'list' && j.token.startsWith('NXK1.')));
    r = await post('warn_badges');
    assert.strictEqual(r.badges[BAD].label, 'Crasher');
    // melden: Beweis Pflicht
    await assert.rejects(post('warn_save', { id: BAD, reason: 'troll', evidence: '' }), /Beweis/);
    await post('warn_save', { id: BAD, name: 'Bad Guy', reason: 'troll', evidence: 'log 20:01', days: 30 });
    assert.ok(seen.some(([a, j]) => a === 'report' && j.target === BAD && j.evidence === 'log 20:01' && j.days === 30));
    // Admin durchreichen (nur erlaubte Aktionen)
    r = await post('warn_admin_list');
    assert.deepStrictEqual(r.reports, []);
    await assert.rejects(post('warn_admin_hack'), /Unbekannte/);
    // gelisteter Spieler kommt → Hinweis + Automatik, aber NIE in die Chatbox
    app.settings.save({ 'vr.chatbox': true });
    app.warn.onGameEvent({ kind: 'player_join', player_id: BAD, player_name: 'Bad Guy', ts: Math.floor(Date.now() / 1000), world_name: 'Testwelt' });
    assert.ok(notes.some(n => n.includes('Crasher') && n.includes('Bad Guy')), JSON.stringify(notes));
    assert.ok(!chat.some(t => /Bad Guy|Crasher/.test(t)), 'Warnung landete in der Chatbox');
    assert.strictEqual(app.warn.recent[0].id, BAD);
    // Zwischenspeicher übersteht einen Neustart (offline)
    srv.close();
    const app2 = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir() } });
    app2.game.osc.stopListen();
    assert.ok(app2.warn.badges()[BAD]);
    app.tools.stop(); app2.tools.stop();
    delete process.env.NEXUS_WARN_BASE;
});

test('3.0.2 / 9.4 / gnlink: Nexus-Konto – Verbinden nur über das GhostNode-Konto (act=link_gn, Bearer gno_, erst Anmeldung, dann automatisch), keine Bio-Prüfung mehr, App meldet nie ein Alter, 18+ nur vom Server, NSFW-Schalter, Entzug sperrt NSFW', async () => {
    const http = require('http');
    const { NexusApp } = require('../backend/app');
    const ME = 'usr_00000000-0000-4000-8000-0000000000aa';
    // Mock von nexusacct.php (Vertrag 2026-12-11: link_gn mit Bearer gno_; Bio-Wege → 410)
    let age = '', nsfw = false, tokenOk = true, gnValid = 'gno_' + 'a'.repeat(40), linkedVrc = ME;
    const calls = [], auths = [];
    const acc = () => ({ vrc_id: ME, name: 'Tester', verified18: age === '18+', age_status: age || 'hidden', age_until: age === '18+' ? Math.floor(Date.now() / 1000) + 7 * 86400 : 0, nsfw_on: age === '18+' && nsfw });
    const srv = http.createServer((req, res) => { let b = ''; req.on('data', c => { b += c; }); req.on('end', () => {
        const q = new URL(req.url, 'http://x').searchParams, a = q.get('act') || q.get('a'); if (/^link_/.test(a) && q.get('act') !== a) throw new Error('act fehlt'); const j = JSON.parse(b || '{}'), out = (o, c) => { res.writeHead(c || 200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
        calls.push([a, j]); auths.push(req.headers.authorization || '');
        if (a === 'register' || a === 'age' || a === 'link_start' || a === 'link_finish' || a === 'code' || a === 'verify') return out({ error: 'gibt es nicht mehr' }, 410);
        if (a === 'link_gn') {
            if (req.headers.authorization !== 'Bearer ' + gnValid) return out({ error: 'GhostNode-Anmeldung ungültig oder widerrufen – bitte in der App neu anmelden.', gn_login: true }, 401);
            if (!linkedVrc) return out({ error: 'Verbinde zuerst auf der Webseite dein VRChat-Konto (Dashboard → VRC Nexus → mit VRChat anmelden).', need_vrc: true, url: 'nexus.php' }, 409);
            if (j.vrc_id !== linkedVrc) return out({ error: 'Die App ist mit dem VRChat-Konto ' + j.vrc_id + ' angemeldet, dein GhostNode-Konto ist aber mit ' + linkedVrc + ' verbunden.', mismatch: true }, 409);
            return out({ token: 'f'.repeat(64), account: acc() });
        }
        if (!tokenOk || j.token !== 'f'.repeat(64)) return out({ error: 'Nicht angemeldet.' }, 401);
        if (a === 'me') return out({ account: acc(), devices: [] });
        if (a === 'nsfw') { if (j.on && age !== '18+') return out({ error: 'NSFW lässt sich nur mit „Verified 18+“ einschalten.' }, 400); nsfw = !!j.on; return out({ account: acc() }); }
        out({ ok: true });
    }); });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    process.env.NEXUS_ACCT_BASE = 'http://127.0.0.1:' + srv.address().port;
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => 'E:' + s, decrypt: s => String(s).replace(/^E:/, '') }, host: { userData: os.tmpdir() } });
    app.game.osc.stopListen();
    app.vrc.account = () => ({ vrc_id: ME, me: {}, display_name: 'Tester' });
    const vrcAgeAsked = [], vrcCalls = [];
    app.tools.call = async (m, p) => { vrcCalls.push(m + ' ' + p); if (/ageVerification|auth\/user/.test(p)) { vrcAgeAsked.push(p); return { status: '18+' }; } return {}; };
    // GhostNode-Konto der App (gnaccount) als Attrappe: Anmeldung im Browser liefert ein Token
    let gnTok = '', logins = 0, loginTok = gnValid;
    let gnBase = process.env.NEXUS_ACCT_BASE; const loginOpts = [];
    const fakeGn = { base: () => gnBase, token: () => gnTok, login: async o => { logins++; loginOpts.push(o); gnTok = loginTok; return {}; }, saveToken: t => { gnTok = t || ''; }, status: () => ({ connected: !!gnTok, user: gnTok ? { name: 'Tester GN' } : null, busy: false }) };
    app.plugins.gn = () => fakeGn;
    const post = (act, d) => app.post(Object.assign({ act }, d || {}), {});
    assert.strictEqual(app.nsfw.access().unlocked, false);
    assert.strictEqual(app.nsfw.access().reason, 'Nexus-Konto nicht verbunden.');
    let r = await post('acct_get');
    assert.ok(!r.connected && r.gn && r.gn.available === true && r.gn.connected === false && r.link_url === process.env.NEXUS_ACCT_BASE + '/nexus.php' && !('pending' in r));
    // kein VRChat-Konto am GhostNode-Konto → klare Meldung, kein Token
    linkedVrc = '';
    await assert.rejects(post('acct_gn_connect'), /Dashboard → VRC Nexus → mit VRChat anmelden/);
    assert.strictEqual(logins, 1, 'nicht angemeldet → erst GhostNode-Anmeldung');
    assert.deepStrictEqual(loginOpts[0], { admin: false }, 'Anmeldung nur mit Recht „Lesen“');
    assert.strictEqual(app.account.current(), null);
    // anderes VRChat-Konto am GhostNode-Konto → Ablehnung mit beiden IDs
    linkedVrc = 'usr_00000000-0000-4000-8000-0000000000bb';
    await assert.rejects(post('acct_gn_connect'), /0000000000aa.*0000000000bb/);
    assert.strictEqual(logins, 1, 'schon angemeldet → keine zweite Anmeldung');
    // passend → verbunden (Token nur im Authorization-Kopf, nie im Body)
    linkedVrc = ME;
    r = await post('acct_gn_connect');
    assert.ok(r.connected && r.account.vrc_id === ME && /GhostNode verbunden/.test(r.msg), r.msg);
    const li = calls.map(c => c[0]).lastIndexOf('link_gn');
    assert.strictEqual(auths[li], 'Bearer ' + gnValid);
    assert.deepStrictEqual(Object.keys(calls[li][1]).sort(), ['device', 'vrc_id']);
    assert.strictEqual(calls[li][1].vrc_id, ME);
    assert.ok(!JSON.stringify(calls).includes(gnValid), 'gno_-Token nie im Body');
    assert.ok(db.setting('nexus_acct', '').startsWith('E:'), 'Token verschlüsselt gespeichert');
    // keine Bio-Prüfung: VRChat-Profil wird weder gelesen noch geändert, alte Wege gibt es nicht mehr
    assert.ok(!vrcCalls.some(c => /^PUT /.test(c)) && !calls.some(c => /^link_(start|finish)$/.test(c[0]) || c[0] === 'code' || c[0] === 'verify'), JSON.stringify(calls.map(c => c[0])));
    await assert.rejects(post('acct_verify'), /Unbekannte Aktion/);
    await assert.rejects(post('acct_bio_auto'), /Unbekannte Aktion/);
    // 9.4: die App fragt VRChat nicht nach dem Alter und meldet nie ein Alter
    assert.ok(!calls.some(c => ['age', 'register', 'recheck'].includes(c[0])) && !calls.some(c => 'status' in c[1] || 'age' in c[1]), JSON.stringify(calls.map(c => c[0])));
    assert.deepStrictEqual(vrcAgeAsked, []);
    // ohne 18+: NSFW nicht einschaltbar; Hinweis auf das GhostNode-Profil
    await assert.rejects(post('acct_nsfw', { on: '1' }), /Verified 18\+/);
    assert.strictEqual(app.nsfw.access().unlocked, false);
    r = await post('acct_get');
    assert.strictEqual(r.age_page, process.env.NEXUS_ACCT_BASE + '/me.php#age');
    assert.match(app.nsfw.access().reason, /GhostNode-Profil/);
    // 18+ auf dem Profil bestätigt (Server) → „Stand neu laden“ übernimmt es → einschalten
    age = '18+';
    r = await post('acct_recheck');
    assert.ok(r.age.verified && !r.age.nsfw_on);
    assert.strictEqual(app.nsfw.access().unlocked, false, 'NSFW bleibt aus, bis man es bewusst einschaltet');
    await post('acct_nsfw', { on: '1' });
    assert.ok(app.nsfw.access().unlocked && app.nsfw.access().features.includes('toys'));
    // 8.3.3: Panik → NSFW aus; sofort wieder einschalten → sofort freigeschaltet
    await post('acct_nsfw', { on: '0' }); assert.strictEqual(app.nsfw.access().unlocked, false);
    await post('acct_nsfw', { on: '1' }); assert.strictEqual(app.nsfw.access().unlocked, true, 'direkt nach dem Wiedereinschalten freigeschaltet');
    app.nsfw.private = true;
    await post('acct_nsfw', { on: '0' }); assert.strictEqual(app.nsfw.private, true, 'Ausschalten lässt Privat-Modus wie er ist');
    r = await post('acct_nsfw', { on: '1' }); assert.strictEqual(app.nsfw.private, false, 'Wiedereinschalten beendet den Privat-Modus der Panik'); assert.match(r.msg, /Privat-Modus/);
    // lokal abgelaufene Freigabe sperrt ohne Server
    const o = app.account.load(); o.account.age_until = 1; app.account.store(o);
    assert.strictEqual(app.nsfw.access().unlocked, false);
    // Server entzieht 18+ → beim Auffrischen gesperrt + einmalige Warnung
    await app.account.refresh(true); assert.ok(app.nsfw.access().unlocked);
    age = '';
    await app.account.refresh(true);
    assert.strictEqual(app.nsfw.access().unlocked, false);
    assert.ok(app.account.lost && /abgelaufen/.test(app.account.lost.title));
    // anderes VRChat-Konto am selben PC: Konto gilt nicht
    age = '18+'; await app.account.refresh(true); await post('acct_nsfw', { on: '1' });
    app.vrc.account = () => ({ vrc_id: 'usr_00000000-0000-4000-8000-0000000000bb', me: {} });
    assert.strictEqual(app.nsfw.access().unlocked, false, 'Konto gehört zu einer anderen VRChat-ID');
    app.vrc.account = () => ({ vrc_id: ME, me: {} });
    // Token widerrufen (401) → Konto auf dem Gerät gelöscht
    tokenOk = false;
    await app.account.refresh(true);
    assert.strictEqual(app.account.current(), null);
    assert.strictEqual(app.nsfw.access().unlocked, false);
    // GhostNode-Token widerrufen → einmal neu anmelden, dann verbunden (alter Name acct_connect führt denselben Weg)
    tokenOk = true; gnTok = 'gno_' + 'b'.repeat(40); logins = 0;
    r = await post('acct_connect');
    assert.ok(r.connected && logins === 1 && gnTok === gnValid, 'abgelaufenes GhostNode-Token → neu angemeldet und verbunden');
    // Anmeldung bleibt ungültig → nach einer Wiederholung klare Meldung (keine Schleife)
    app.account.store(null); gnTok = 'gno_' + 'c'.repeat(40); loginTok = 'gno_' + 'd'.repeat(40); logins = 0;
    await assert.rejects(post('acct_gn_connect'), /neu anmelden|ungültig/);
    assert.ok(logins === 1 && app.account.current() === null);
    // GhostNode-Konto zeigt auf einen anderen Server → abbrechen, Token geht nirgends hin
    gnTok = gnValid; const nCalls = calls.length; gnBase = 'https://anderer.example';
    await assert.rejects(post('acct_gn_connect'), /verschiedene Server/);
    assert.strictEqual(calls.length, nCalls, 'kein Aufruf bei abweichender Herkunft');
    gnBase = process.env.NEXUS_ACCT_BASE;
    // Weiterleitung: link_gn folgt keiner Umleitung (Token bliebe sonst nicht beim Server)
    const redirSrv = http.createServer((req, res) => { res.writeHead(307, { Location: process.env.NEXUS_ACCT_BASE + '/nexusacct.php?act=link_gn' }); res.end(); });
    await new Promise(r2 => redirSrv.listen(0, '127.0.0.1', r2));
    const realBase = process.env.NEXUS_ACCT_BASE, nCalls2 = calls.length;
    process.env.NEXUS_ACCT_BASE = gnBase = 'http://127.0.0.1:' + redirSrv.address().port;
    await assert.rejects(post('acct_gn_connect'));
    assert.strictEqual(calls.length, nCalls2, 'Weiterleitung nicht gefolgt');
    process.env.NEXUS_ACCT_BASE = gnBase = realBase; redirSrv.close();
    // Handy: keine Browser-Anmeldung → sauber erklärt
    const plugins = app.plugins; app.plugins = null;
    r = await post('acct_get');
    assert.strictEqual(r.gn.available, false);
    await assert.rejects(post('acct_gn_connect'), /Auf dem Handy/);
    app.plugins = plugins;
    // statisch: kein Alters-Melden und keine Bio-Prüfung mehr im Code der App
    const src = fs.readFileSync(path.join(__dirname, '../backend/account.js'), 'utf8');
    assert.ok(!/call\('age'|call\('register'|ageVerification/.test(src), 'account.js meldet kein Alter');
    assert.ok(!/link_start|link_finish|autoBio|bio:/.test(src), 'account.js hat keinen Bio-Weg mehr');
    const ui = fs.readFileSync(path.join(__dirname, '../renderer/js/nexus-account.js'), 'utf8');
    assert.ok(/data-acct="gn"/.test(ui) && !/acct_bio_auto|acct_verify|VRChat-Bio/.test(ui), 'Oberfläche: nur „Mit GhostNode verbinden“');
    app.tools.stop(); srv.close();
    delete process.env.NEXUS_ACCT_BASE;
});

test('3.0.0: Community – App reicht nur mit Konto-Token durch, Mod-Schlüssel nur für Moderatoren, Bilder über cimg, NSFW-Feed gesperrt ohne Freigabe', async () => {
    const http = require('http');
    const { NexusApp } = require('../backend/app');
    const ME = 'usr_00000000-0000-4000-8000-0000000000cc';
    const seen = [];
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const srv = http.createServer((req, res) => { let b = ''; req.on('data', c => { b += c; }); req.on('end', () => {
        const a = new URL(req.url, 'http://x').searchParams.get('a'), j = JSON.parse(b || '{}');
        seen.push([a, j]);
        if (a === 'media') { res.writeHead(j.id === 'a'.repeat(24) ? 200 : 400, { 'Content-Type': j.id === 'a'.repeat(24) ? 'image/png' : 'application/json' }); return res.end(j.id === 'a'.repeat(24) ? png : '{"error":"x"}'); }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(a === 'upload' ? { id: 'b'.repeat(24), status: j.rating === 'nsfw' ? 'pending' : 'ok' } : { items: [], ok: true }));
    }); });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    process.env.NEXUS_COMM_BASE = 'http://127.0.0.1:' + srv.address().port;
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir() } });
    app.game.osc.stopListen();
    app.vrc.account = () => ({ vrc_id: ME, me: {} });
    const post = (act, d, f) => app.post(Object.assign({ act }, d || {}), f || {});
    await assert.rejects(post('comm_feed', { rating: 'sfw' }), /Nexus-Konto/);
    grant18(app, false);
    await post('comm_feed', { rating: 'sfw' });
    assert.strictEqual(seen[0][1].token, 'a'.repeat(64)); assert.strictEqual(seen[0][1].key, '', 'kein Mod-Schlüssel ohne Rolle');
    await assert.rejects(post('comm_feed', { rating: 'nsfw' }), /NSFW/);
    await post('comm_post', { text: 'hi', media: ['x', 'y'], parent: '0' });
    assert.deepStrictEqual(seen[seen.length - 1][1].media, ['x', 'y']);
    const r = await post('comm_upload', { rating: 'sfw' }, { file: { buffer: png, name: 't.png' } });
    assert.strictEqual(r.id, 'b'.repeat(24)); assert.strictEqual(seen[seen.length - 1][1].data, png.toString('base64'));
    let img = await app.handle({ method: 'GET', query: new URLSearchParams('cimg=' + 'a'.repeat(24)) });
    assert.strictEqual(img.status, 200); assert.strictEqual(img.headers['Content-Type'], 'image/png');
    img = await app.handle({ method: 'GET', query: new URLSearchParams('cimg=' + 'c'.repeat(24)) });
    assert.strictEqual(img.status, 404);
    img = await app.handle({ method: 'GET', query: new URLSearchParams('cimg=../../etc') });
    assert.strictEqual(img.status, 404);
    await assert.rejects(post('comm_hack'), /Unbekannte/);
    // 3.0.4: Profil-ID ist eine VRChat-ID (keine Zahl); leer = eigenes Profil → nicht mitschicken
    await post('comm_profile', { id: 'usr_00000000-0000-4000-8000-0000000000dd' });
    assert.strictEqual(seen[seen.length - 1][1].id, 'usr_00000000-0000-4000-8000-0000000000dd');
    await post('comm_profile', { id: '' });
    assert.ok(!('id' in seen[seen.length - 1][1]), 'eigenes Profil ohne id');
    await post('comm_thread', { id: '42' });
    assert.strictEqual(seen[seen.length - 1][1].id, 42, 'Beitrags-IDs bleiben Zahlen');
    app.tools.stop(); srv.close();
    delete process.env.NEXUS_COMM_BASE;
});

test('3.0.0: E2EE (X3DH + Double Ratchet) – Austausch, Reihenfolge, verlorene Nachrichten, Manipulation, Wiedereinspielen, falsche Signatur', () => {
    const E = require('../backend/e2ee');
    const clone = o => JSON.parse(JSON.stringify(o));
    const alice = E.newDevice(3), bob = E.newDevice(3);
    const bb = E.bundle(bob);
    assert.strictEqual(bb.opks.length, 3);
    // Server gibt ein Einmal-Pre-Key heraus
    const pkg = { ik_dh: bb.ik_dh, ik_sig: bb.ik_sig, spk: bb.spk, opk: bb.opks[0] };
    let a = E.initiate(alice, pkg);
    const m1 = E.encrypt(a, 'Hallo Bob 🦊');
    assert.ok(m1.pre && m1.pre.opk === bb.opks[0].id);
    assert.ok(!JSON.stringify(m1).includes('Hallo'), 'Klartext darf nicht im Umschlag stehen');
    const acc = E.accept(bob, m1.pre);
    delete bob.opks[acc.opk];
    let b = acc.st, r = E.decrypt(b, m1); b = r.st;
    assert.strictEqual(r.text, 'Hallo Bob 🦊');
    // Wiedereinspielen der ersten Nachricht: Einmal-Schlüssel ist verbraucht
    assert.throws(() => E.accept(bob, m1.pre), /verbraucht/);
    // Antwort → Ratchet-Schritt; Alice braucht danach keinen Pre-Key-Kopf mehr
    const r1 = E.encrypt(b, 'Hi Alice');
    r = E.decrypt(a, r1); a = r.st; assert.strictEqual(r.text, 'Hi Alice');
    assert.ok(!E.encrypt(clone(a), 'x').pre, 'Pre-Key-Kopf nach Antwort weg');
    // mehrere Nachrichten, außer der Reihe, eine geht verloren
    const s = [1, 2, 3, 4, 5].map(i => E.encrypt(a, 'm' + i));
    r = E.decrypt(b, s[2]); b = r.st; assert.strictEqual(r.text, 'm3');
    r = E.decrypt(b, s[0]); b = r.st; assert.strictEqual(r.text, 'm1');
    r = E.decrypt(b, s[4]); b = r.st; assert.strictEqual(r.text, 'm5');
    r = E.decrypt(b, s[3]); b = r.st; assert.strictEqual(r.text, 'm4');
    // m2 nie angekommen – trotzdem geht es weiter, auch nach erneutem Ratchet-Schritt
    const r2 = E.encrypt(b, 'weiter'); r = E.decrypt(a, r2); a = r.st; assert.strictEqual(r.text, 'weiter');
    r = E.decrypt(b, s[1]); b = r.st; assert.strictEqual(r.text, 'm2', 'späte Nachricht aus alter Kette');
    // Wiedereinspielen einer schon gelesenen Nachricht
    assert.throws(() => E.decrypt(b, s[1]));
    // Manipulation: Chiffretext, Kopf
    const m = E.encrypt(a, 'geheim');
    const bad = clone(m); const c = Buffer.from(bad.c, 'base64'); c[0] ^= 1; bad.c = c.toString('base64');
    const before = JSON.stringify(b);
    assert.throws(() => E.decrypt(b, bad));
    assert.strictEqual(JSON.stringify(b), before, 'fehlgeschlagene Entschlüsselung ändert die Sitzung nicht');
    const bad2 = clone(m); bad2.h.n = 7; assert.throws(() => E.decrypt(b, bad2));
    r = E.decrypt(b, m); assert.strictEqual(r.text, 'geheim');
    // gefälschter signierter Pre-Key wird erkannt
    const evil = E.newDevice(0), eb = E.bundle(evil);
    assert.throws(() => E.initiate(alice, { ik_dh: bb.ik_dh, ik_sig: bb.ik_sig, spk: eb.spk }), /Signatur/);
    // ohne Einmal-Pre-Key geht es auch (Server hat keine mehr)
    let a2 = E.initiate(alice, { ik_dh: bb.ik_dh, ik_sig: bb.ik_sig, spk: bb.spk });
    const x = E.encrypt(a2, 'ohne OPK'); const acc2 = E.accept(bob, x.pre);
    assert.strictEqual(E.decrypt(acc2.st, x).text, 'ohne OPK');
    // fremder Empfänger kann nicht entschlüsseln
    const carol = E.newDevice(1);
    assert.throws(() => E.decrypt(E.accept(carol, Object.assign({}, x.pre, { spk: carol.spk.id, opk: 0 })).st, x));
    // Sicherheitsnummer: gleich auf beiden Seiten, ändert sich bei anderem Schlüssel
    const sn1 = E.safetyNumber([alice.idSig.pub], [bob.idSig.pub]), sn2 = E.safetyNumber([bob.idSig.pub], [alice.idSig.pub]);
    assert.strictEqual(sn1, sn2); assert.ok(/^(\d{5} ){11}\d{5}$/.test(sn1), sn1);
    assert.notStrictEqual(sn1, E.safetyNumber([alice.idSig.pub], [carol.idSig.pub]));
    // zu viele übersprungene Nachrichten werden abgelehnt (Speicher-Schutz)
    const big = clone(m); big.h.n = E.MAX_SKIP + 50; assert.throws(() => E.decrypt(b, big), /übersprungene/);
    // SPK-Wechsel: alte Nachrichten mit altem SPK gehen noch
    const old = E.encrypt(E.initiate(alice, { ik_dh: bb.ik_dh, ik_sig: bb.ik_sig, spk: bb.spk }), 'alt');
    E.rotateSpk(bob);
    assert.strictEqual(E.decrypt(E.accept(bob, old.pre).st, old).text, 'alt');
});

test('3.2.4: Nexus-Knöpfe (Android) – nur Aktionen ohne PC (VRChat-API), alte PC-Knöpfe fallen weg', async () => {
    const { NexusApp } = require('../backend/app');
    const { KINDS } = require('../backend/buttons');
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir() }, mobile: true });
    const sent = [], posts = [], api = [];
    app.link.remoteSend = async (kind, d) => { sent.push(Object.assign({ kind }, d)); return { ok: true }; };
    const realPost = app.post.bind(app);
    app.post = async (input, files) => { if (['status', 'invite', 'instance_create'].includes(input.act)) { posts.push(input); return { ok: true, msg: 'ok' }; } return realPost(input, files); };
    app.tools.apiAction = async (a, d) => { api.push([a, d]); return { ok: true, msg: 'ok' }; };
    for (const k of ['status', 'tab', 'avatar', 'friend', 'instance_create', 'show_friends', 'show_notifs']) assert.strictEqual(KINDS[k][2] === 'VRChat' || KINDS[k][2] === 'App' || KINDS[k][2] === 'Anzeige', true, k);
    assert.ok(Object.values(KINDS).every(k => ['VRChat', 'App', 'Anzeige', 'OSC'].includes(k[2])), 'nichts mehr über den PC');
    let r = await app.post({ act: 'btn_get' }, {});
    assert.ok(r.cfg.pages[0].buttons.length >= 4 && r.cfg.pages[0].buttons.every(b => KINDS[b.kind]), 'Beispiel-Knöpfe nur ohne PC');
    const show = r.cfg.pages[0].buttons.find(b => b.kind === 'show_friends');
    assert.ok(show && (await app.post({ act: 'btn_live', page: r.cfg.pages[0].id }, {})).values[show.id] !== undefined, 'Beispiel-Knöpfe behalten ihre IDs (Live-Werte)');
    // alte PC-Knöpfe aus früheren Versionen werden beim Laden ausgeblendet
    db.setSetting('nx_buttons', JSON.stringify({ v: 1, cols: 3, pages: [{ id: 'aaaaaaaaaa', name: 'Alt', buttons: [{ id: 'bbbbbbbbbb', kind: 'chatbox', text: 'x' }, { id: 'cccccccccc', kind: 'camera' }, { id: 'dddddddddd', kind: 'status', status: 'busy' }] }] }));
    r = await app.post({ act: 'btn_get' }, {});
    assert.deepStrictEqual(r.cfg.pages[0].buttons.map(b => b.kind), ['chatbox', 'status'], 'Kamera (PC) fällt weg');
    const W = 'wrld_00000000-0000-4000-8000-000000000101', A = 'avtr_00000000-0000-4000-8000-000000000001', U = 'usr_00000000-0000-4000-8000-000000000010';
    const cfg = { cols: 9, pages: [{ name: 'Test', buttons: [
        { kind: 'status', status: 'busy', desc: 'Stream', color: 'evil', icon: '👋👋👋👋👋' },
        { kind: 'tab', tab: 'community' },
        { kind: 'avatar', avatar: A },
        { kind: 'friend', user: U, op: 'request' },
        { kind: 'friend', id: U, op: 'invite' },
        { kind: 'instance_create', world: 'https://vrchat.com/home/world/' + W, type: 'friends', region: 'jp' },
        { kind: 'chatbox', text: 'PC' },
        { kind: 'show_friends' },
        { kind: 'friend', id: U, op: 'rm -rf' },
    ] }] };
    r = await app.post({ act: 'btn_save', cfg: JSON.stringify(cfg) }, {});
    const b = r.cfg.pages[0].buttons;
    assert.strictEqual(r.cfg.cols, 6); assert.strictEqual(b[0].color, ''); assert.ok(Array.from(b[0].icon).length <= 4);
    assert.strictEqual(new Set(b.map(x => x.id)).size, b.length, 'Knopf-IDs eindeutig (alte „id“ = Freund wird übernommen)'); assert.strictEqual(b[4].user, U);
    assert.strictEqual(b[6].kind, 'chatbox', 'Chatbox geht jetzt über die eigene OSC-Verbindung'); assert.strictEqual(b[8].op, 'invite_me', 'unbekannt → Selbst-Einladung');
    for (const i of [0, 2, 3, 4, 5, 8]) await app.post({ act: 'btn_run', id: b[i].id }, {});
    assert.strictEqual(sent.length, 0, 'nichts geht an den PC');
    assert.deepStrictEqual(posts.map(x => x.act), ['status', 'invite', 'instance_create']);
    assert.strictEqual(posts[2].world, W); assert.strictEqual(posts[2].region, 'jp'); assert.strictEqual(posts[2].invite_me, '1');
    assert.deepStrictEqual(api, [['avatar', { id: A }], ['friend', { id: U, op: 'request' }], ['friend', { id: U, op: 'invite_me' }]]);
    assert.strictEqual((await app.post({ act: 'btn_run', id: b[1].id }, {})).tab, 'community');
    assert.strictEqual((await app.post({ act: 'btn_run', id: b[7].id }, {})).tab, 'friends');
    assert.ok((await app.post({ act: 'btn_live', page: r.cfg.pages[0].id }, {})).values[b[7].id] !== undefined);
    await assert.rejects(app.post({ act: 'btn_run', id: 'ffffffffff' }, {}), /nicht gefunden/);
    const app2 = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir() }, mobile: true });
    assert.strictEqual((await app2.post({ act: 'btn_get' }, {})).cfg.pages[0].name, 'Test');
});

test('3.2.5: Handy-OSC – Knöpfe und Parameter-Seite über die eigene OSC-Verbindung (ohne PC-App)', async () => {
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir() }, mobile: true });
    const sent = [];
    app.game.osc.send = async (addr, ...args) => { sent.push([addr, ...args]); };
    app.game.osc.chain = Promise.resolve(); app.game.osc.lastChat = 0;
    app.game.osc.params = { EarsUp: true, Hue: 0.5, Outfit: 2, Voice: 0.2 };
    app.link.remoteSend = async () => { throw new Error('darf nicht an den PC gehen'); };
    assert.ok(app.osctools && app.chatmods, 'OSC-Werkzeuge und Chatbox-Module auch am Handy');
    // Seite: nur eigene Parameter (ohne VRChat-eigene wie Voice), Favoriten
    let m = await app.post({ act: 'mosc_get' }, {});
    assert.deepStrictEqual(m.params.map(p => p.name + ':' + p.type), ['EarsUp:bool', 'Hue:float', 'Outfit:int']);
    m = await app.post({ act: 'mosc_fav', name: 'Hue', type: 'float' }, {});
    assert.deepStrictEqual(m.favs, [{ name: 'Hue', type: 'float' }]);
    await assert.rejects(app.post({ act: 'mosc_fav', name: '../böse<x>', type: 'bool' }, {}), /Ungültig/);
    await app.post({ act: 'mosc_set', name: 'Outfit', type: 'int', value: '3' }, {});
    assert.deepStrictEqual(sent.pop(), ['/avatar/parameters/Outfit', 3]);
    // Chatbox-Module am Handy: nur Module ohne PC-Werte
    const cm = await app.post({ act: 'cm_get' }, {});
    assert.ok(cm.mobile && cm.modules.time && !cm.modules.system && !cm.modules.media && !cm.modules.window);
    // Knöpfe
    const cfg = { pages: [{ name: 'OSC', buttons: [
        { kind: 'param', name: 'EarsUp', mode: 'toggle' }, { kind: 'param_step', name: 'Hue', ptype: 'float', step: '0.25' }, { kind: 'input', name: 'Jump' },
        { kind: 'chatbox', text: 'Hallo' }, { kind: 'chatmods', on: '1' }, { kind: 'param', name: 'Bad<script>', mode: 'set', ptype: 'int', value: '7' },
    ] }] };
    const r = await app.post({ act: 'btn_save', cfg: JSON.stringify(cfg) }, {});
    const b = r.cfg.pages[0].buttons;
    assert.strictEqual(b[5].name, 'Badscript');
    await app.post({ act: 'btn_run', id: b[0].id }, {});
    assert.deepStrictEqual(sent.pop(), ['/avatar/parameters/EarsUp', false], 'war an → aus');
    await app.post({ act: 'btn_run', id: b[1].id }, {});
    await app.post({ act: 'btn_run', id: b[1].id }, {});
    assert.deepStrictEqual(sent.pop(), ['/avatar/parameters/Hue', { float: 1 }], '0.5 + 0.25 + 0.25, höchstens 1');
    await app.post({ act: 'btn_run', id: b[2].id }, {});
    assert.ok(sent.some(x => x[0] === '/input/Jump' && x[1] === 1) && sent[sent.length - 1][0] === '/input/Jump' && sent[sent.length - 1][1] === 0, 'Eingabe kurz drücken');
    await app.post({ act: 'btn_run', id: b[3].id }, {});
    await app.game.osc.chain;
    assert.strictEqual(sent.pop()[0], '/chatbox/input');
    await app.post({ act: 'btn_run', id: b[4].id }, {});
    assert.strictEqual(app.chatmods.cfg().on, true);
    app.chatmods.stop();
    await app.post({ act: 'btn_run', id: b[5].id }, {});
    assert.deepStrictEqual(sent.pop(), ['/avatar/parameters/Badscript', 7]);
    // Empfang aus dem WLAN, sobald das Ziel nicht der eigene Rechner ist
    const src = fs.readFileSync(require.resolve('../backend/gamelog'), 'utf8');
    assert.ok(/0\.0\.0\.0/.test(src));
    app.tools.stop && app.tools.stop();
});

test('3.3: VR-Bewegung – Einstellungen, Befehl an den SteamVR-Helfer (gemockt), Ursprung merken, Autostart mit VRChat', async () => {
    const { NexusApp } = require('../backend/app');
    const { VrSpace } = require('../backend/vrspace');
    const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir() } });
    // Einstellungen: nur vr.space*/fly*/turn*/walk*, Grenzen geprüft, Ursprung nicht von außen setzbar
    let r = await app.post({ act: 'space_get' }, {});
    assert.strictEqual(r.cfg['vr.fly_on'], true); assert.strictEqual(r.windows, false); assert.ok(r.schemes.standard.knuckles.fly);
    r = await app.post({ act: 'space_save', 'vr.fly_mul': '9999', 'vr.turn_comfort': '30', 'vr.walk_lock_roll': '1', 'vr.space_orig': '1,2,3', 'ui.theme': 'x', quiet: '1' }, {});
    assert.strictEqual(r.cfg['vr.fly_mul'], 500); assert.strictEqual(r.cfg['vr.turn_comfort'], '30'); assert.strictEqual(r.cfg['vr.walk_lock_roll'], true);
    assert.strictEqual(app.settings.get('vr.space_orig'), ''); assert.ok(!('vr.space_orig' in r.cfg));
    await assert.rejects(app.post({ act: 'space_reset' }, {}), /Windows-App/);
    const c = VrSpace.command(app.settings.all());
    assert.strictEqual(c.flymul, 5); assert.strictEqual(c.tstep, 30); assert.strictEqual(c.lr, 1); assert.strictEqual(c.on, 0); assert.strictEqual(c.legacy, 0);

    // SteamVR-Helfer mocken: Electron + child_process
    const Module = require('module'), cp = require('child_process'), { EventEmitter } = require('events');
    const wins = [];
    const realLoad = Module._load;
    Module._load = function (req, ...a) { if (req === 'electron') return { BrowserWindow: function () { wins.push(1); this.webContents = { setFrameRate() {}, on() {}, invalidate() {} }; this.loadURL = () => {}; this.destroy = () => {}; } }; return realLoad.call(this, req, ...a); };
    const realSpawn = cp.spawn, procs = [];
    cp.spawn = (exe, args) => { const p = new EventEmitter(); p.args = args; p.frames = []; p.stdout = new EventEmitter(); p.stdout.setEncoding = () => {};
        p.stdin = { on() {}, end() {}, writableLength: 0, write(b) { if (b[0] === 2) p.frames.push(JSON.parse(b.slice(5).toString('utf8'))); } }; p.kill = () => {}; procs.push(p); return p; };
    delete require.cache[require.resolve('../vroverlay')];
    try {
        const { VrOverlay } = require('../vroverlay');
        const exe = path.join(os.tmpdir(), 'NexusOverlay-test.exe'); fs.writeFileSync(exe, '');
        const saved = {};
        const vo = new VrOverlay({ exe, icon: 'i.png', url: 'x', saveSetting: (k, v) => { saved[k] = v; } });
        vo.steamVrRunning = async () => true;
        let vrc = false; vo.vrchatRunning = async () => vrc;
        const flush = () => new Promise(res => setTimeout(res, 20));
        const say = (p, o) => p.stdout.emit('data', JSON.stringify(o) + '\n');
        // nur VR-Bewegung, ohne Overlay → Helfer ohne Dashboard-Reiter und ohne Fenster
        vo.apply(Object.assign({}, app.settings.all(), { 'vr.space': true, 'vr.overlay': false }));
        await flush();
        assert.strictEqual(procs.length, 1); assert.deepStrictEqual(procs[0].args, ['i.png', 'nodash']); assert.strictEqual(wins.length, 0);
        say(procs[0], { ev: 'ready' });
        const sc = procs[0].frames.find(f => f.cmd === 'space');
        assert.ok(sc && sc.on === 1 && sc.fly === 1 && sc.flymul === 5, 'Einstellungen gehen an den Helfer');
        assert.ok(!procs[0].frames.some(f => f.cmd === 'mode' || f.cmd === 'show'), 'ohne Overlay keine Fenster-Befehle');
        say(procs[0], { ev: 'space_orig', m: '1,0,0,0.5,0,1,0,0,0,0,1,-0.25' });
        assert.strictEqual(saved['vr.space_orig'], '1,0,0,0.5,0,1,0,0,0,0,1,-0.25');
        say(procs[0], { ev: 'space_orig', m: 'rm -rf /' });
        assert.strictEqual(saved['vr.space_orig'], '1,0,0,0.5,0,1,0,0,0,0,1,-0.25', 'nur Zahlen');
        say(procs[0], { ev: 'space', x: 1.5, y: 0.25, z: -2, yaw: 90, pitch: 0, roll: 0, drag: true });
        let st = vo.state().space;
        assert.strictEqual(st.on, true); assert.strictEqual(st.x, 1.5); assert.strictEqual(st.yaw, 90); assert.strictEqual(st.drag, true);
        say(procs[0], { ev: 'gravity', v: true }); assert.strictEqual(saved['vr.fly_gravity'], '1');
        vo.spaceCmd('reset'); assert.deepStrictEqual(procs[0].frames[procs[0].frames.length - 1], { cmd: 'space_reset' });
        say(procs[0], { ev: 'space_reset' }); assert.strictEqual(saved['vr.space_orig'], ''); assert.strictEqual(vo.state().space.x, 0);
        // gemerkter Ursprung (nach Absturz) geht beim nächsten Start mit
        assert.strictEqual(VrSpace.command(Object.assign({}, app.settings.all(), { 'vr.space_orig': '1,0,0,0,0,1,0,0,0,0,1,0' })).orig, '1,0,0,0,0,1,0,0,0,0,1,0');
        // Autostart: erst mit laufendem VRChat
        vo.stop();
        vo.apply(Object.assign({}, app.settings.all(), { 'vr.space': false, 'vr.space_autostart': true, 'vr.overlay': false, 'vr.tools': false }));
        await flush();
        assert.strictEqual(procs.length, 1, 'ohne VRChat kein Helfer'); assert.strictEqual(vo.status, 'wartet auf VRChat');
        vrc = true;
        vo.apply(Object.assign({}, app.settings.all(), { 'vr.space': false, 'vr.space_autostart': true, 'vr.overlay': false }));
        await flush();
        assert.strictEqual(procs.length, 2);
        say(procs[1], { ev: 'ready' });
        assert.strictEqual(procs[1].frames.find(f => f.cmd === 'space').on, 1);
        assert.strictEqual(vo.state().space.auto, true);
        // Overlay an → Helfer mit Dashboard neu starten
        vo.apply(Object.assign({}, app.settings.all(), { 'vr.space': true, 'vr.overlay': true }));
        await flush();
        assert.strictEqual(procs.length, 3); assert.deepStrictEqual(procs[2].args, ['i.png']); assert.strictEqual(wins.length, 1);
        vo.stop(); clearInterval(vo.watch);
    } finally { Module._load = realLoad; cp.spawn = realSpawn; delete require.cache[require.resolve('../vroverlay')]; }
});

test('3.4.2: Schlüssel nur für Supporter/Moderator und je genau ein Konto, Rechte-Protokoll, gilt in allen Profilen dieses Kontos', async () => {
    const { NexusApp } = require('../backend/app');
    const { hashId } = require('../backend/nsfw');
    const id = c => 'usr_' + c.repeat(8) + '-1111-2222-3333-444444444444';
    const OWNER = id('a'), MAIN = id('b'), ALT = id('d');
    process.env.NEXUS_OWNER_HASH = hashId(OWNER);
    const mk = async (uid, dir) => {
        const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => 'E:' + s, decrypt: s => String(s).replace(/^E:/, '') }, host: { userData: dir || fs.mkdtempSync(path.join(os.tmpdir(), 'nx-342-')) } });
        app.game.osc.stopListen();
        app.vrc.account = () => ({ vrc_id: uid, me: {} });
        return app;
    };
    try {
        const own = await mk(OWNER);
        const kp = await own.post({ act: 'nsfw_admin_keypair' }, {});
        await assert.rejects(own.post({ act: 'nsfw_admin_issue', uid: MAIN, days: '30', features: 'nsfw,toys' }, {}), /Supporter, Moderator/);
        const iss = await own.post({ act: 'nsfw_admin_issue', uid: MAIN, name: 'Main', days: '30', features: 'mod', uids: ALT }, {});
        assert.ok(!iss.items[0].uids, 'kein Multiaccount-Feld mehr');
        const shared = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-share-'));
        const mainA = await mk(MAIN, shared), mainB = await mk(MAIN, shared), alt = await mk(ALT, shared);
        for (const a of [mainA, mainB, alt]) a.nsfw.trusted.push(kp.pub);
        await mainA.post({ act: 'nsfw_unlock', token: iss.token }, {});
        assert.ok((await mainB.post({ act: 'nsfw_state' }, {})).access.mod, 'gleiches Konto in einem anderen Profil: ohne erneute Eingabe');
        assert.ok(!(await alt.post({ act: 'nsfw_state' }, {})).access.key, 'anderes Konto bekommt nichts');
        await assert.rejects(alt.post({ act: 'nsfw_unlock', token: iss.token }, {}), /anderen VRChat-Konto/);
        await own.post({ act: 'nsfw_admin_revoke', id: iss.items[0].id }, {});
        const st = await own.post({ act: 'nsfw_state' }, {});
        assert.deepStrictEqual(st.permlog.map(x => x.what), ['Schlüssel gesperrt', 'Schlüssel erzeugt']);
    } finally { delete process.env.NEXUS_OWNER_HASH; }
});

test('3.4: Multiaccount – Konten mit eigener Datenbank, Wechsel, Einstellungen übernehmen, Entfernen', async () => {
    const { NexusApp } = require('../backend/app');
    const P = require('../backend/profiles');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-prof-'));
    let restarts = 0;
    const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: dir, restart: () => { restarts++; } } });
    app.game.osc.stopListen();
    app.vrc.account = () => ({ vrc_id: 'usr_00000000-0000-4000-8000-000000000001', display_name: 'Haupt', avatar: 'https://example.invalid/a.png' });
    // ohne profiles.json: bisherige Datei, nichts ändert sich
    assert.strictEqual(P.currentFile(dir).file, path.join(dir, 'nexus.sqlite'));
    let r = await app.post({ act: 'prof_list' }, {});
    assert.deepStrictEqual(r.items.map(x => [x.id, x.name, x.current]), [['main', 'Haupt', true]]);
    app.settings.save({ 'ui.theme': 'sakura', 'int.webhook': '' });
    r = await app.post({ act: 'prof_add' }, {});
    assert.ok(r.restart && r.items.length === 2 && r.current !== 'main');
    await new Promise(res => setTimeout(res, 400));
    assert.strictEqual(restarts, 1, 'App startet neu');
    const cur = P.currentFile(dir);
    assert.ok(/nexus-p[0-9a-f]{8}\.sqlite$/.test(cur.file), 'eigene Datenbank je Konto');
    // neuer Start: Oberflächen-Einstellungen übernommen, aber keine Konto-Daten
    const db2 = await openDatabase(cur.file);
    assert.ok(P.applySeed(dir, db2));
    const seeded = JSON.parse(db2.setting('app_settings'));
    assert.strictEqual(seeded['ui.theme'], 'sakura'); assert.ok(!('int.api_token' in seeded), 'kein API-Token übernommen');
    assert.ok(!P.applySeed(dir, db2), 'nur einmal');
    assert.ok(!fs.readFileSync(path.join(dir, 'profiles.json'), 'utf8').includes('password'));
    // zurück zum ersten Konto, dann das zweite entfernen
    const second = cur.id;
    await assert.rejects(app.post({ act: 'prof_remove', id: second }, {}), /aktive Konto/);
    r = await app.post({ act: 'prof_switch', id: 'main' }, {});
    assert.strictEqual(r.current, 'main');
    await assert.rejects(app.post({ act: 'prof_switch', id: '../../etc' }, {}), /nicht gefunden/);
    await assert.rejects(app.post({ act: 'prof_remove', id: 'main' }, {}), /aktive Konto|erste Konto/);
    db2.close();
    r = await app.post({ act: 'prof_remove', id: second }, {});
    assert.strictEqual(r.items.length, 1); assert.ok(!fs.existsSync(cur.file), 'Daten des entfernten Kontos gelöscht');
    // kaputte/fremde Einträge in profiles.json werden nicht benutzt
    fs.writeFileSync(path.join(dir, 'profiles.json'), JSON.stringify({ current: 'x', list: [{ id: 'x', file: '../../böse.sqlite' }] }));
    assert.strictEqual(P.currentFile(dir).file, path.join(dir, 'nexus.sqlite'));
    app.tools.stop();
});

test('3.4: Chat – Reaktionen, Antworten, Bearbeiten/Löschen, Gelesen, Bilder verschlüsselt, Puls, Anheften/Merken, Geräte (Briefkasten gemockt)', async () => {
    const http = require('http'), E = require('../backend/e2ee');
    const { NexusApp } = require('../backend/app');
    // ---- Schein-Briefkasten wie nexuschat.php: sieht nur Chiffretext ----
    const devs = {}, opks = {}, inbox = [], blobs = {}, seen = [];
    let nid = 1;
    const srv = http.createServer((req, res) => {
        let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
            const a = new URL(req.url, 'http://x').searchParams.get('a'), in_ = JSON.parse(body), me = in_.token.slice(4);
            seen.push(body);
            const out = o => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
            if (a === 'publish') { const id = E.deviceId(in_.ik_sig); devs[id] = devs[id] || { uid: me, created: 1700000000, last_seen: 1700000000 }; Object.assign(devs[id], { ik_dh: in_.ik_dh, ik_sig: in_.ik_sig, spk: in_.spk }); opks[id] = (opks[id] || []).concat(in_.opks || []); return out({ device: id, opks: opks[id].length }); }
            if (a === 'devices') return out({ devices: Object.entries(devs).filter(([, d]) => d.uid === in_.uid).map(([id, d]) => Object.assign({ device: id, ik_dh: d.ik_dh, ik_sig: d.ik_sig, created: d.created }, in_.uid === me ? { last_seen: d.last_seen } : {})) });
            if (a === 'bundles') return out({ bundles: Object.entries(devs).filter(([id, d]) => d.uid === in_.uid && !(in_.skip || []).includes(id)).map(([id, d]) => ({ device: id, ik_dh: d.ik_dh, ik_sig: d.ik_sig, spk: d.spk, opk: (opks[id] || []).shift() || null })) });
            if (a === 'send') { for (const m of in_.msgs) inbox.push({ id: nid++, to: m.dev, from: me, from_dev: in_.device, body: m.body, at: Math.floor(Date.now() / 1000) }); return out({ ok: in_.msgs.length }); }
            if (a === 'fetch') return out({ msgs: inbox.filter(m => m.to === in_.device).map(m => ({ id: m.id, from: m.from, from_dev: m.from_dev, body: m.body, at: m.at })), opks: (opks[in_.device] || []).length });
            if (a === 'ack') { for (const id of in_.ids) { const k = inbox.findIndex(m => m.id === id && m.to === in_.device); if (k >= 0) inbox.splice(k, 1); } return out({ ok: true }); }
            if (a === 'remove') { if (!devs[in_.device] || devs[in_.device].uid !== me) return out({ error: 'Gerät nicht gefunden.' }); delete devs[in_.device]; return out({ ok: true }); }
            if (a === 'blob_put') { const id = require('crypto').randomBytes(16).toString('hex'); blobs[id] = { data: Buffer.from(in_.data, 'base64'), allow: in_.allow.concat([me]) }; return out({ id }); }
            if (a === 'blob_get') { const b = blobs[in_.id]; if (!b || !b.allow.includes(me)) return out({ error: 'Bild nicht gefunden oder abgelaufen.' }); res.setHeader('Content-Type', 'application/octet-stream'); return res.end(b.data); }
            out({ error: 'unbekannt' });
        });
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    process.env.NEXUS_CHAT_BASE = 'http://127.0.0.1:' + srv.address().port;
    const A = 'usr_' + 'a'.repeat(8) + '-1111-2222-3333-444444444444', B = 'usr_' + 'b'.repeat(8) + '-1111-2222-3333-444444444444';
    const mk = async uid => {
        const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-chat-')) } });
        app.game.osc.stopListen();
        app.account.current = () => ({ token: 'tok:' + uid, account: { vrc_id: uid } });
        return app;
    };
    try {
        const a = await mk(A), b = await mk(B);
        await a.post({ act: 'chat_list' }, {}); await b.post({ act: 'chat_list' }, {});
        let ra = await a.post({ act: 'chat_send', uid: B, text: 'Hallo **B**' }, {});
        let rb = await b.post({ act: 'chat_open', uid: A }, {});
        const m1 = rb.messages[0];
        assert.strictEqual(m1.text, 'Hallo **B**'); assert.ok(!m1.me);
        // Gelesen: B hat geöffnet → A sieht ✓✓
        ra = await a.post({ act: 'chat_open', uid: B }, {});
        assert.strictEqual(ra.messages[0].read, true, 'Gelesen-Häkchen');
        // Antwort + Reaktion von B
        rb = await b.post({ act: 'chat_reply', uid: A, ref: m1.id, text: 'Hi A' }, {});
        rb = await b.post({ act: 'chat_react', uid: A, ref: m1.id, emoji: '❤️' }, {});
        ra = await a.post({ act: 'chat_open', uid: B }, {});
        const reply = ra.messages.find(m => m.text === 'Hi A');
        assert.deepStrictEqual(reply.reply, { id: m1.id, text: 'Hallo **B**', me: true }, 'Zitat zeigt auf die eigene Nachricht');
        assert.deepStrictEqual(ra.messages[0].reacts, { '❤️': ['them'] });
        await assert.rejects(a.post({ act: 'chat_react', uid: B, ref: m1.id, emoji: '💩' }, {}).then(r => { if (!r.messages[0].reacts['💩']) throw new Error('verworfen'); }), /verworfen/, 'nur erlaubte Emojis');
        // Bearbeiten/Löschen nur eigene
        await assert.rejects(a.post({ act: 'chat_edit', uid: B, ref: reply.id, text: 'gefälscht' }, {}), /eigene/);
        await a.post({ act: 'chat_edit', uid: B, ref: m1.id, text: 'Hallo B (bearbeitet)' }, {});
        rb = await b.post({ act: 'chat_open', uid: A }, {});
        assert.strictEqual(rb.messages[0].text, 'Hallo B (bearbeitet)'); assert.ok(rb.messages[0].edited);
        await a.post({ act: 'chat_delete', uid: B, ref: m1.id }, {});
        rb = await b.post({ act: 'chat_open', uid: A }, {});
        assert.ok(rb.messages[0].deleted && !rb.messages[0].text && !Object.keys(rb.messages[0].reacts).length);
        // Bild: verschlüsselt hochgeladen, nur Empfänger kann es lesen
        const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), require('crypto').randomBytes(400)]);
        await assert.rejects(a.post({ act: 'chat_img', uid: B, text: '' }, { file: { buffer: Buffer.from('kein bild') } }), /Nur PNG/);
        ra = await a.post({ act: 'chat_img', uid: B, text: 'Schau!' }, { file: { buffer: png } });
        const blobId = Object.keys(blobs)[0];
        assert.ok(blobs[blobId].data.length >= png.length && !blobs[blobId].data.includes(png.slice(8, 40)), 'Server hat nur Chiffretext');
        assert.ok(!seen.some(x => x.includes('Schau!')), 'Bildunterschrift nie im Klartext beim Server');
        rb = await b.post({ act: 'chat_open', uid: A }, {});
        const im = rb.messages.find(m => m.img);
        const got = await b.chat.image(A + ':' + im.id);
        assert.strictEqual(got.status, 200); assert.ok(Buffer.from(got.body).equals(png), 'Empfänger entschlüsselt das Original');
        // Puls
        b.heart.status = () => ({ active: true, bpm: 88 });
        await b.post({ act: 'chat_hr', uid: A }, {});
        ra = await a.post({ act: 'chat_open', uid: B }, {});
        assert.strictEqual(ra.messages[ra.messages.length - 1].hr, 88);
        // Anheften / Merken (nur lokal)
        ra = await a.post({ act: 'chat_pin', uid: B, ref: reply.id }, {});
        assert.deepStrictEqual(ra.pins, [reply.id]);
        ra = await a.post({ act: 'chat_fav', uid: B, ref: reply.id }, {});
        assert.deepStrictEqual(ra.favs, [reply.id]);
        assert.strictEqual((await a.post({ act: 'chat_favs' }, {})).items[0].msg.text, 'Hi A');
        // Gelesen-Häkchen abschaltbar
        assert.strictEqual((await b.post({ act: 'chat_prefs', receipts: '0' }, {})).prefs.receipts, false);
        // Geräte
        const d = await a.post({ act: 'chat_devices' }, {});
        assert.ok(d.items.length === 1 && d.items[0].current && d.items[0].last_seen);
        await assert.rejects(a.post({ act: 'chat_device_remove', device: d.items[0].device }, {}), /selbst/);
        assert.ok(!seen.some(x => /Hallo|Hi A|bearbeitet/.test(x)), 'Briefkasten sieht nie Klartext');
        a.tools.stop(); b.tools.stop();
    } finally { delete process.env.NEXUS_CHAT_BASE; srv.close(); }
});

test('3.5: Gruppenchat (Megolm-Prinzip) – Sender-Schlüssel nur über 1:1-E2E, Signatur, Mitglieder entfernen → neue Schlüssel, Verlassen', async () => {
    const http = require('http'), E = require('../backend/e2ee');
    const { NexusApp } = require('../backend/app');
    // ---- Schein-Briefkasten wie nexuschat.php: sieht nur Chiffretext ----
    const devs = {}, opks = {}, inbox = [], blobs = {}, seen = [];
    let nid = 1;
    const srv = http.createServer((req, res) => {
        let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
            const a = new URL(req.url, 'http://x').searchParams.get('a'), in_ = JSON.parse(body), me = in_.token.slice(4);
            seen.push(body);
            const out = o => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
            if (a === 'publish') { const id = E.deviceId(in_.ik_sig); devs[id] = devs[id] || { uid: me, created: 1700000000, last_seen: 1700000000 }; Object.assign(devs[id], { ik_dh: in_.ik_dh, ik_sig: in_.ik_sig, spk: in_.spk }); opks[id] = (opks[id] || []).concat(in_.opks || []); return out({ device: id, opks: opks[id].length }); }
            if (a === 'devices') return out({ devices: Object.entries(devs).filter(([, d]) => d.uid === in_.uid).map(([id, d]) => Object.assign({ device: id, ik_dh: d.ik_dh, ik_sig: d.ik_sig, created: d.created }, in_.uid === me ? { last_seen: d.last_seen } : {})) });
            if (a === 'bundles') return out({ bundles: Object.entries(devs).filter(([id, d]) => d.uid === in_.uid && !(in_.skip || []).includes(id)).map(([id, d]) => ({ device: id, ik_dh: d.ik_dh, ik_sig: d.ik_sig, spk: d.spk, opk: (opks[id] || []).shift() || null })) });
            if (a === 'send') { for (const m of in_.msgs) inbox.push({ id: nid++, to: m.dev, from: me, from_dev: in_.device, body: m.body, at: Math.floor(Date.now() / 1000) }); return out({ ok: in_.msgs.length }); }
            if (a === 'fetch') return out({ msgs: inbox.filter(m => m.to === in_.device).map(m => ({ id: m.id, from: m.from, from_dev: m.from_dev, body: m.body, at: m.at })), opks: (opks[in_.device] || []).length });
            if (a === 'ack') { for (const id of in_.ids) { const k = inbox.findIndex(m => m.id === id && m.to === in_.device); if (k >= 0) inbox.splice(k, 1); } return out({ ok: true }); }
            if (a === 'remove') { if (!devs[in_.device] || devs[in_.device].uid !== me) return out({ error: 'Gerät nicht gefunden.' }); delete devs[in_.device]; return out({ ok: true }); }
            if (a === 'blob_put') { const id = require('crypto').randomBytes(16).toString('hex'); blobs[id] = { data: Buffer.from(in_.data, 'base64'), allow: in_.allow.concat([me]) }; return out({ id }); }
            if (a === 'blob_get') { const b = blobs[in_.id]; if (!b || !b.allow.includes(me)) return out({ error: 'Bild nicht gefunden oder abgelaufen.' }); res.setHeader('Content-Type', 'application/octet-stream'); return res.end(b.data); }
            out({ error: 'unbekannt' });
        });
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    process.env.NEXUS_CHAT_BASE = 'http://127.0.0.1:' + srv.address().port;
    const A = 'usr_' + 'a'.repeat(8) + '-1111-2222-3333-444444444444', B = 'usr_' + 'b'.repeat(8) + '-1111-2222-3333-444444444444', C = 'usr_' + 'c'.repeat(8) + '-1111-2222-3333-444444444444';
    const mk = async uid => {
        const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-chat-')) } });
        app.game.osc.stopListen();
        app.account.current = () => ({ token: 'tok:' + uid, account: { vrc_id: uid } });
        return app;
    };
    try {
        const a = await mk(A), b = await mk(B), c = await mk(C);
        for (const x of [a, b, c]) await x.post({ act: 'chat_list' }, {});
        await assert.rejects(a.post({ act: 'chat_group_create', name: '', members: B }, {}), /Gruppennamen/);
        await assert.rejects(a.post({ act: 'chat_group_create', name: 'X', members: 'quatsch' }, {}), /keine VRChat-User-ID/);
        let ra = await a.post({ act: 'chat_group_create', name: 'Die Crew', members: B + ', ' + C }, {});
        const G = ra.uid;
        assert.ok(/^g:[0-9a-f]{16}$/.test(G) && ra.group.is_admin && ra.group.members.length === 3);
        await a.post({ act: 'chat_send', uid: G, text: 'Hallo Crew' }, {});
        let rb = await b.post({ act: 'chat_open', uid: G }, {}), rc = await c.post({ act: 'chat_open', uid: G }, {});
        assert.strictEqual(rb.group.name, 'Die Crew'); assert.ok(!rb.group.is_admin);
        assert.strictEqual(rb.messages.filter(m => !m.sys)[0].text, 'Hallo Crew');
        assert.strictEqual(rc.messages.filter(m => !m.sys)[0].from, A, 'Absender wird angezeigt');
        assert.ok((await b.post({ act: 'chat_list' }, {})).items.some(x => x.uid === G && x.group && x.members === 3));
        // Antwort + Reaktion in der Gruppe
        await b.post({ act: 'chat_send', uid: G, text: 'Hi von B' }, {});
        const m1 = rc.messages.filter(m => !m.sys)[0];
        await c.post({ act: 'chat_react', uid: G, ref: m1.id, emoji: '❤️' }, {});
        ra = await a.post({ act: 'chat_open', uid: G }, {});
        assert.ok(ra.messages.some(m => m.text === 'Hi von B' && m.from === B));
        assert.deepStrictEqual(ra.messages.find(m => m.id === m1.id).reacts, { '❤️': [C] });
        // fremde Nachricht bearbeiten geht nicht (auch nicht per gefälschter Steuerung)
        await assert.rejects(c.post({ act: 'chat_edit', uid: G, ref: m1.id, text: 'gefälscht' }, {}), /eigene/);
        // Nicht-Admin darf keine Mitglieder ändern
        await assert.rejects(b.post({ act: 'chat_group_members', uid: G, remove: C }, {}), /erstellt/);
        // C entfernen → neue Sender-Schlüssel, C liest nichts Neues
        ra = await a.post({ act: 'chat_group_members', uid: G, remove: C }, {});
        assert.strictEqual(ra.group.members.length, 2);
        rc = await c.post({ act: 'chat_open', uid: G }, {});
        assert.ok(rc.group.left, 'C ist draußen');
        await b.post({ act: 'chat_open', uid: G }, {});   // B holt die neue Mitgliederliste
        await a.post({ act: 'chat_send', uid: G, text: 'Geheim ohne C' }, {});
        await b.post({ act: 'chat_send', uid: G, text: 'B auch ohne C' }, {});
        rb = await b.post({ act: 'chat_open', uid: G }, {});
        assert.ok(rb.messages.some(m => m.text === 'Geheim ohne C'));
        rc = await c.post({ act: 'chat_open', uid: G }, {});
        assert.ok(!rc.messages.some(m => /ohne C/.test(m.text || '')), 'Entfernte lesen nichts Neues mit');
        ra = await a.post({ act: 'chat_open', uid: G }, {});
        assert.ok(ra.messages.some(m => m.text === 'B auch ohne C'), 'B hat neue Schlüssel nur an A verteilt');
        // Signatur: verfälschter Umschlag wird verworfen
        const env = JSON.parse(seen.filter(x => x.includes('"msgs"') && x.includes('\\"g\\"') && x.includes('"tok:' + A + '"')).pop()).msgs[0].body;
        const bad = JSON.parse(env); bad.c = Buffer.from(Buffer.from(bad.c, 'base64').map((x, i) => (i === 3 ? x ^ 1 : x))).toString('base64');
        const devB = Object.keys(devs).find(k => devs[k].uid === B);
        inbox.push({ id: nid++, to: devB, from: A, from_dev: Object.keys(devs).find(k => devs[k].uid === A), body: JSON.stringify(bad), at: Math.floor(Date.now() / 1000) });
        rb = await b.post({ act: 'chat_open', uid: G }, {});
        assert.ok(rb.messages.some(m => m.sys && /Signatur/.test(m.text)), 'Signatur geprüft');
        // Bild in der Gruppe: Freigabe nur für Mitglieder
        const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), require('crypto').randomBytes(200)]);
        await a.post({ act: 'chat_img', uid: G, text: '' }, { file: { buffer: png } });
        const bl = Object.values(blobs).pop();
        assert.ok(bl.allow.includes(B) && !bl.allow.includes(C));
        rb = await b.post({ act: 'chat_open', uid: G }, {});
        const im = rb.messages.find(m => m.img);
        assert.ok(Buffer.from((await b.chat.image(G + ':' + im.id)).body).equals(png));
        // Verlassen
        await b.post({ act: 'chat_group_leave', uid: G }, {});
        ra = await a.post({ act: 'chat_open', uid: G }, {});
        assert.deepStrictEqual(ra.group.members.map(m => m.uid), [A]);
        assert.ok(!seen.some(x => /Hallo Crew|Geheim ohne|Die Crew/.test(x)), 'Briefkasten sieht nie Klartext, auch nicht den Gruppennamen');
        a.tools.stop(); b.tools.stop(); c.tools.stop();
    } finally { delete process.env.NEXUS_CHAT_BASE; srv.close(); }
});

test('3.5: Handy-Krypto (@noble-Ersatz) spricht mit dem PC – E2E-Chat und Sicherheitsnummer gleich', () => {
    const Module = require('module'), shimPath = path.join(__dirname, '../../vrc-nexus-android/src/shims/crypto.js');
    if (!fs.existsSync(shimPath) || !fs.existsSync(path.join(__dirname, '../../vrc-nexus-android/node_modules/@noble/curves'))) return;
    const shim = require(shimPath);
    const ep = require.resolve('../backend/e2ee');
    const load = cr => { const orig = Module._load, keep = require.cache[ep]; delete require.cache[ep]; Module._load = function (r, ...a) { return r === 'crypto' && a[0] && a[0].filename === ep ? cr : orig.call(this, r, ...a); }; try { return require(ep); } finally { Module._load = orig; if (keep) require.cache[ep] = keep; else delete require.cache[ep]; } };
    const Ph = load(shim), Pc = require('../backend/e2ee');
    const phone = Ph.newDevice(5), pc = Pc.newDevice(5);
    const bd = Pc.bundle(pc), st = Ph.initiate(phone, Object.assign({}, bd, { opk: bd.opks && bd.opks[0] }));
    const env = Ph.encrypt(st, 'Hallo vom Handy');
    const acc = Pc.accept(pc, env.pre), r = Pc.decrypt(acc.st, env);
    assert.strictEqual(r.text, 'Hallo vom Handy');
    const r2 = Ph.decrypt(st, Pc.encrypt(r.st, 'Hallo zurück'));
    assert.strictEqual(r2.text, 'Hallo zurück');
    assert.strictEqual(Ph.safetyNumber([phone.idSig.pub], [pc.idSig.pub]), Pc.safetyNumber([phone.idSig.pub], [pc.idSig.pub]));
});

test('3.5.1: AviSeek als Avatar-Datenbank – eigene JSON-API (Suche, Ersteller, Avatar-ID), Standard und einmalig ergänzt', async () => {
    const { aviSeekUrl, aviSeekList } = require('../backend/extra');
    const B = 'https://aviseek.vrchatlegends.com/api';
    assert.strictEqual(aviSeekUrl(B, 'proto gen'), B + '/avatars/search?q=proto+gen&sort=relevance&limit=60');
    assert.strictEqual(aviSeekUrl(B + '/', 'https://vrchat.com/home/user/usr_AAAAAAAA-1111-2222-3333-444444444444'), B + '/avatars/creators/usr_aaaaaaaa-1111-2222-3333-444444444444?limit=60');
    assert.strictEqual(aviSeekUrl(B, 'avtr_aaaaaaaa-1111-2222-3333-444444444444'), B + '/avatars/avtr_aaaaaaaa-1111-2222-3333-444444444444');
    const a = { id: 'avtr_aaaaaaaa-1111-2222-3333-444444444444', name: 'Proto', authorName: 'X', authorId: '', imageUrl: 'https://x.test/a.png', platforms: ['quest', 'pc'], performance: { quest: 'Poor' }, addedAt: '2026-01-01' };
    const l = aviSeekList({ total: 1, avatars: [a] });
    assert.deepStrictEqual([l[0]._platforms, l[0]._perf, l[0].created_at], [['Quest / Android', 'PC'], { Quest: 'Poor' }, '2026-01-01']);
    assert.strictEqual(aviSeekList({ avatar: a }).length, 1);
    assert.deepStrictEqual(aviSeekList({ error: 'x' }), []);
    // über die App (fetch gemockt, kein Netz)
    const { NexusApp } = require('../backend/app');
    const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir() } });
    app.game.osc.stopListen();
    const ex = app.extra || app.x;
    assert.ok(ex.avatarProviders().includes(B), 'Standard');
    const db = app.db || app.vrc.db;
    db.setSetting('vrc_avatar_providers', JSON.stringify(['https://api.avtrdb.com/v3/avatar/search/vrcx']));
    db.setSetting('vrc_avatar_providers_v322', '1');
    assert.ok(ex.avatarProviders().includes(B), 'eigene Liste einmalig ergänzt');
    const orig = global.fetch; let asked = '';
    let ua = ''; global.fetch = async (u, o) => { asked = String(u); ua = o.headers['User-Agent']; return { status: 200, json: async () => ({ total: 1, avatars: [a] }) }; };
    try {
        const r = await ex.avatarDbSearch(ex.avatarProviders().indexOf(B), 'proto');
        assert.ok(/^VRC-Nexus\/\d+\.\d+\.\d+ \(\S+@\S+\)$/.test(ua), 'Avatar-Datenbanken bekommen Name, Version und Kontakt');
        assert.ok(asked.startsWith(B + '/avatars/search?q=proto'));
        assert.deepStrictEqual([r[0].name, r[0].platforms, r[0].thumb], ['Proto', ['Quest / Android', 'PC'], 'https://x.test/a.png']);
    } finally { global.fetch = orig; app.tools.stop(); }
});

test('3.6: Plugins (.nxp) – Paket prüfen, Rechte, abgeschotteter Prozess, Chatbox nur mit Recht, keine Umwege, Entfernen', async () => {
    const { Plugins, checkManifest, cleanUi } = require('../backend/plugins');
    const { readZip, writeZip } = require('../backend/nxp');
    // Paketformat
    const z = writeZip({ 'plugin.json': '{"format":1,"id":"a-b","main":"main.js"}', 'main.js': 'x', 'lib/x.js': 'y' });
    assert.deepStrictEqual(Object.keys(readZip(z)).sort(), ['lib/x.js', 'main.js', 'plugin.json']);
    for (const bad of ['../x.js', '/etc/x', 'a\\b.js', 'a/./b.js']) assert.throws(() => readZip(writeZip({ [bad]: 'x' })), /Unerlaubter Dateipfad/, bad);
    assert.throws(() => readZip(Buffer.from('kein zip, nur text das lang genug ist')), /kein gültiges Plugin/);
    const broken = Buffer.from(z); broken[44] ^= 0xff; assert.throws(() => readZip(broken), /beschädigt|Prüfsumme/, "Inhalt geprüft");
    assert.throws(() => checkManifest({ 'plugin.json': Buffer.from('{"format":1,"id":"A!"}') }, '3.6.0'), /Plugin-ID/);
    assert.throws(() => checkManifest({ 'plugin.json': Buffer.from('{"format":1,"id":"ok","permissions":["root"]}'), 'main.js': Buffer.from('') }, '3.6.0'), /Unbekannte Rechte/);
    assert.throws(() => checkManifest({ 'plugin.json': Buffer.from('{"format":1,"id":"ok","nexus":">=9.0.0"}'), 'main.js': Buffer.from('') }, '3.6.0'), /braucht VRC Nexus 9/);
    assert.deepStrictEqual(cleanUi([{ type: 'button', id: 'a<b>', label: '<img>' }, { type: 'script', text: 'x' }]), [{ type: 'button', id: 'ab', label: '<img>' }], 'nur bekannte Bausteine, Text bleibt Text (UI escaped)');
    // Laufzeit (echter Kindprozess mit Node-Rechtemodell)
    const settings = {}, sent = [];
    const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-plug-'));
    const app = { db: { setting: (k, d) => (k in settings ? settings[k] : d), setSetting: (k, v) => { settings[k] = v; } }, tools: { userData: ud, host: {} },
        game: { oscSend: async (k, p) => { sent.push([k, p]); }, osc: { params: {} }, state: {}, isPrivate: () => false } };
    const P = new Plugins(app);
    const wait = ms => new Promise(r => setTimeout(r, ms));
    try {
        assert.ok(fs.existsSync(P.example()), 'Beispiel-Plugin liegt bei (npm run: node scripts/plugin-pack.js)');
        let r = await P.action('plug_inspect', { example: '1' }, {});
        assert.deepStrictEqual(r.perms.map(x => x.id), ['chatbox']);
        await P.action('plug_install', { token: r.token }, {});
        await assert.rejects(P.action('plug_install', { token: r.token }, {}), /abgelaufen/, 'Token nur einmal');
        await wait(400);
        let it = P.list().find(x => x.id === 'text-plugin');
        assert.strictEqual(it.status, 'running', it.error);
        assert.ok(it.ui.some(w => w.id === 'send'));
        await P.action('plug_ui', { id: 'text-plugin', type: 'click', el: 'send', values: JSON.stringify({ text: 'Hallo aus dem Plugin' }) }, {});
        await wait(200);
        assert.deepStrictEqual(sent[0], ['chatbox', { text: 'Hallo aus dem Plugin', sound: '1', split: '1' }]);
        // Plugin ohne Rechte versucht Umwege
        const evil = writeZip({ 'plugin.json': JSON.stringify({ format: 1, id: 'evil', main: 'main.js' }), 'main.js': `
            nexus.on('start', async () => {
                const t = { fs: () => require('fs'), gbm: () => process.getBuiltinModule('fs'), mm: () => process.mainModule.require('fs'), fn: () => Function('return 1')(),
                    imp: () => import('node:https'), net: () => fetch('https://example.invalid'), bind: () => process.binding('fs') };
                const res = {};
                for (const [k, f] of Object.entries(t)) { try { const v = f(); if (v && v.then) await v; res[k] = 'offen'; } catch (e) { res[k] = 'zu'; } }
                try { await nexus.chatbox.send('x'); res.chat = 'offen'; } catch (e) { res.chat = 'zu'; }
                await nexus.storage.set('res', res);
                nexus.log('fertig');
            });` });
        r = await P.action('plug_inspect', {}, { file: { buffer: evil } });
        await P.action('plug_install', { token: r.token }, {});
        for (let i = 0; i < 30 && !(P.store('evil').res); i++) await wait(100);
        assert.deepStrictEqual(P.store('evil').res, { fs: 'zu', gbm: 'zu', mm: 'zu', fn: 'zu', imp: 'zu', net: 'zu', bind: 'zu', chat: 'zu' });
        assert.strictEqual(sent.length, 1, 'ohne Recht keine Chatbox');
        // Absturz wird protokolliert, aus/an, entfernen
        await P.action('plug_toggle', { id: 'evil', on: '0' }, {});
        assert.strictEqual(P.list().find(x => x.id === 'evil').status, 'stopped');
        await P.action('plug_remove', { id: 'evil' }, {});
        assert.ok(!fs.existsSync(path.join(ud, 'plugins', 'installed', 'evil')) && !P.list().some(x => x.id === 'evil'));
    } finally { P.stop(); await wait(300); }
});

test('8.1: gemeinsames Plugin-Format mit D2 Nexus – apps, fremde Rechte, GhostNode-Konto, Admin-Plugin läuft', async () => {
    const { Plugins, checkManifest, FOREIGN } = require('../backend/plugins');
    const { writeZip } = require('../backend/nxp');
    const { GnAccount, ALLOWED } = require('../backend/gnaccount');
    const man = o => ({ 'plugin.json': Buffer.from(JSON.stringify(Object.assign({ format: 1, id: 'x-y', main: 'main.js' }, o))), 'main.js': Buffer.from('') });
    assert.throws(() => checkManifest(man({ apps: ['d2'] }), '8.1.0'), /nur für D2 Nexus/);
    const m = checkManifest(man({ apps: ['vrc', 'd2'], permissions: ['ghostnode', 'destiny', 'chatbox'], tags: ['admin'] }), '8.1.0');
    assert.deepStrictEqual(m.permissions, ['ghostnode', 'chatbox']);
    assert.deepStrictEqual(m.foreign, ['destiny']);
    assert.deepStrictEqual(m.apps, ['vrc', 'd2']);
    assert.ok(FOREIGN.destiny && !checkManifest(man({}), '8.1.0').foreign.length, 'ohne "apps" = VRC-Plugin wie bisher');
    // gleiche Datei in beiden Apps
    const d2 = process.env.D2_NEXUS_BACKEND || path.join(__dirname, '../../../../d2_nexus/backend');   // D2_NEXUS_BACKEND: Klon liegt woanders
    if (process.env.D2_NEXUS_BACKEND) assert.ok(fs.existsSync(path.join(d2, 'gnaccount.js')), 'D2_NEXUS_BACKEND zeigt nicht auf d2_nexus/backend');
    else if (!fs.existsSync(d2)) console.log('   Hinweis: kein d2_nexus gefunden – Vergleich der gemeinsamen Dateien übersprungen (D2_NEXUS_BACKEND setzen)');
    for (const f of ['plugin-host.js', 'gnaccount.js']) {
        const other = path.join(d2, f);
        if (fs.existsSync(other)) assert.strictEqual(fs.readFileSync(other, 'utf8'), fs.readFileSync(path.join(__dirname, '../backend', f), 'utf8'), f + ' gleich wie in D2 Nexus');
    }
    // Konto: Token verschlüsselt, nur erlaubte Pfade
    const data = {}, calls = [];
    const gn = new GnAccount({ base: () => 'https://gn.test', get: k => data[k] ?? null, set: (k, v) => { data[k] = v; }, crypt: { encrypt: s => 'E' + Buffer.from(s).toString('hex'), decrypt: s => Buffer.from(s.slice(1), 'hex').toString() }, openUrl: () => {},
        fetch: async (u, o) => { calls.push([u, o]); return { ok: true, status: 200, json: async () => ({ id: 1, name: 'Ada', admin: true }) }; } });
    gn.saveToken('gno_' + 'c'.repeat(40), null);
    assert.ok(!String(data.gn_account).includes('gno_'));
    await assert.rejects(gn.api('GET', 'keys'), /nicht erlaubt/);
    assert.ok(ALLOWED.test('admin/users/active'));
    assert.strictEqual((await gn.refresh()).name, 'Ada');
    assert.strictEqual(calls[0][1].headers.Authorization, 'Bearer gno_' + 'c'.repeat(40));
    // mitgeliefertes Admin-Panel: installieren, läuft in VRC Nexus, zeigt Anmelde-Knopf
    const settings = {};
    const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-gn-'));
    const app = { db: { setting: (k, d) => (k in settings ? settings[k] : d), setSetting: (k, v) => { settings[k] = v; } }, tools: { userData: ud, host: {} }, vrc: { crypt: { encrypt: s => s, decrypt: s => s } },
        game: { oscSend: async () => {}, osc: { params: {} }, state: {}, isPrivate: () => false } };
    const P = new Plugins(app);
    const wait = ms => new Promise(r => setTimeout(r, ms));
    try {
        const l = await P.action('plug_list', {}, {});
        assert.ok(l.bundled.includes('ghostnode-admin') && !l.bundled.includes('text-plugin'));
        const r = await P.action('plug_inspect', { bundled: 'ghostnode-admin' }, {});
        assert.deepStrictEqual(r.perms.map(x => x.id), ['ghostnode']);
        await P.action('plug_install', { token: r.token }, {});
        let it;
        for (let i = 0; i < 60; i++) { it = P.list().find(x => x.id === 'ghostnode-admin'); if (it && it.ui.length) break; await wait(100); }
        assert.ok(it.ui.some(w => w.id === 'login'), JSON.stringify(it.ui) + it.error);
        assert.ok(it.ui.some(w => /VRC Nexus/.test(w.text || '')), 'nexus.app.name = VRC Nexus');
        assert.strictEqual((await P.action('plug_gn_status', {}, {})).connected, false);
    } finally { P.stop(); await wait(300); }
});

test('3.6.1: abgelaufene VRChat-Sitzung meldet automatisch ab (auch bei 401 von anderen Pfaden), Hinweis auf der Anmeldeseite', async () => {
    const { NexusApp } = require('../backend/app');
    const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir() } });
    app.game.osc.stopListen();
    const v = app.vrc, db = app.db;
    const connect = () => db.prepare("INSERT OR REPLACE INTO accounts (user_id, vrc_id, display_name, cookies, me_json, connected_at) VALUES (1, 'usr_x', 'X', '{}', '{}', 1)").run();
    let authOk = true;
    v.http = async (jar, m, p) => (p === '/auth/user' ? (authOk ? [200, { id: 'usr_x' }] : [401, { error: { message: 'Missing Credentials' } }]) : p === '/worlds/x' ? [401, {}] : [200, {}]);
    connect();
    // 401 von einem anderen Pfad, Sitzung aber gültig → angemeldet bleiben
    await assert.rejects(v.call(v.account(), 'GET', '/worlds/x'), e => !(e instanceof U.VrcAuthError));
    assert.ok(v.account(), 'bleibt angemeldet');
    // Sitzung abgelaufen → abmelden
    authOk = false;
    await assert.rejects(v.call(v.account(), 'GET', '/worlds/x'), U.VrcAuthError);
    assert.strictEqual(v.account(), null, 'automatisch abgemeldet');
    assert.strictEqual(db.setting('vrc_logout_reason', ''), 'expired');
    assert.ok(/class="vx-expired" >/.test(app.page()), 'Hinweis auf der Anmeldeseite sichtbar');
    // 3.7.2: VRChat antwortet 200, aber ohne Benutzer (2FA nötig) → ebenfalls abmelden
    connect(); v.http = async () => [200, { requiresTwoFactorAuth: ['totp'] }];
    db.prepare('UPDATE accounts SET last_sync = 0 WHERE user_id = 1').run();
    await assert.rejects(v.sync(true), U.VrcAuthError);
    assert.strictEqual(v.account(), null, '2FA-Zwischenstand meldet ab');
    // 3.7.2: alter Fehler „Sitzung abgelaufen“ aus früheren Versionen → beim nächsten Laden echt prüfen
    connect(); db.prepare("UPDATE accounts SET last_error = 'Sitzung abgelaufen' WHERE user_id = 1").run();
    v.http = async (jar, m, p) => (p === '/auth/user' ? [401, {}] : [200, {}]);
    await assert.rejects(app.post({ act: 'state' }, {}), U.VrcAuthError);
    assert.strictEqual(v.account(), null, 'hängendes Konto wird abgemeldet');
    connect(); db.prepare("UPDATE accounts SET last_error = 'Sitzung abgelaufen' WHERE user_id = 1").run();
    v.http = async (jar, m, p) => (p === '/auth/user' ? [200, { id: 'usr_x' }] : [200, {}]);
    await app.post({ act: 'state' }, {}).catch(() => {});
    assert.ok(v.account() && !v.account().last_error, 'Sitzung doch gültig → Fehler weg, bleibt angemeldet');
    connect(); await v.disconnect(false);
    assert.strictEqual(db.setting('vrc_logout_reason', ''), '', 'normales Abmelden ohne Hinweis');
    assert.ok(/class="vx-expired" hidden/.test(app.page()));
    app.tools.stop();
});

test('3.7: Sprachanrufe 1:1 – Signalisierung E2E über den Briefkasten, Annehmen/Auflegen/Besetzt/Verpasst, TURN nur vom eigenen Server', async () => {
    const http = require('http'), E = require('../backend/e2ee');
    const { NexusApp } = require('../backend/app');
    // ---- Schein-Briefkasten wie nexuschat.php: sieht nur Chiffretext ----
    const devs = {}, opks = {}, inbox = [], blobs = {}, seen = [];
    let nid = 1;
    const srv = http.createServer((req, res) => {
        let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
            const a = new URL(req.url, 'http://x').searchParams.get('a'), in_ = JSON.parse(body), me = in_.token.slice(4);
            seen.push(body);
            const out = o => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
            if (a === 'publish') { const id = E.deviceId(in_.ik_sig); devs[id] = devs[id] || { uid: me, created: 1700000000, last_seen: 1700000000 }; Object.assign(devs[id], { ik_dh: in_.ik_dh, ik_sig: in_.ik_sig, spk: in_.spk }); opks[id] = (opks[id] || []).concat(in_.opks || []); return out({ device: id, opks: opks[id].length }); }
            if (a === 'devices') return out({ devices: Object.entries(devs).filter(([, d]) => d.uid === in_.uid).map(([id, d]) => Object.assign({ device: id, ik_dh: d.ik_dh, ik_sig: d.ik_sig, created: d.created }, in_.uid === me ? { last_seen: d.last_seen } : {})) });
            if (a === 'bundles') return out({ bundles: Object.entries(devs).filter(([id, d]) => d.uid === in_.uid && !(in_.skip || []).includes(id)).map(([id, d]) => ({ device: id, ik_dh: d.ik_dh, ik_sig: d.ik_sig, spk: d.spk, opk: (opks[id] || []).shift() || null })) });
            if (a === 'send') { for (const m of in_.msgs) inbox.push({ id: nid++, to: m.dev, from: me, from_dev: in_.device, body: m.body, at: Math.floor(Date.now() / 1000) }); return out({ ok: in_.msgs.length }); }
            if (a === 'fetch') return out({ msgs: inbox.filter(m => m.to === in_.device).map(m => ({ id: m.id, from: m.from, from_dev: m.from_dev, body: m.body, at: m.at })), opks: (opks[in_.device] || []).length });
            if (a === 'ack') { for (const id of in_.ids) { const k = inbox.findIndex(m => m.id === id && m.to === in_.device); if (k >= 0) inbox.splice(k, 1); } return out({ ok: true }); }
            if (a === 'remove') { if (!devs[in_.device] || devs[in_.device].uid !== me) return out({ error: 'Gerät nicht gefunden.' }); delete devs[in_.device]; return out({ ok: true }); }
            if (a === 'turn') return out({ ice: [{ urls: ['stun:turn.test:3478'] }, { urls: ['turn:turn.test:3478'], username: '1:' + me, credential: 'x' }] });
            if (a === 'blob_put') { const id = require('crypto').randomBytes(16).toString('hex'); blobs[id] = { data: Buffer.from(in_.data, 'base64'), allow: in_.allow.concat([me]) }; return out({ id }); }
            if (a === 'blob_get') { const b = blobs[in_.id]; if (!b || !b.allow.includes(me)) return out({ error: 'Bild nicht gefunden oder abgelaufen.' }); res.setHeader('Content-Type', 'application/octet-stream'); return res.end(b.data); }
            out({ error: 'unbekannt' });
        });
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    process.env.NEXUS_CHAT_BASE = 'http://127.0.0.1:' + srv.address().port;
    const A = 'usr_' + 'a'.repeat(8) + '-1111-2222-3333-444444444444', B = 'usr_' + 'b'.repeat(8) + '-1111-2222-3333-444444444444', C = 'usr_' + 'c'.repeat(8) + '-1111-2222-3333-444444444444';
    const mk = async uid => {
        const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-chat-')) } });
        app.game.osc.stopListen();
        app.account.current = () => ({ token: 'tok:' + uid, account: { vrc_id: uid } });
        return app;
    };
    try {
        const a = await mk(A), b = await mk(B), c = await mk(C);
        for (const x of [a, b, c]) await x.post({ act: 'chat_list' }, {});
        const ice = await a.post({ act: 'voice_ice' }, {});
        assert.deepStrictEqual(ice.ice[1].urls, ['turn:turn.test:3478'], 'ICE-Server kommt von der Webseite');
        await assert.rejects(a.post({ act: 'voice_cfg', urls: 'stun:stun.l.google.com:19302 https://x' }, {}), /Ungültige Server-Adresse/);
        await a.post({ act: 'voice_cfg', urls: 'turn:mein.test:3478', user: 'u', pass: 'geheim' }, {});
        assert.deepStrictEqual((await a.post({ act: 'voice_ice' }, {})).ice, [{ urls: ['turn:mein.test:3478'], username: 'u', credential: 'geheim' }]);
        await a.post({ act: 'voice_cfg', urls: '' }, {});
        // A ruft B an
        const CALL = '0123456789abcdef', SDP_O = 'v=0 offer-sdp a=fingerprint:sha-256 AA', SDP_A = 'v=0 answer-sdp';
        await a.post({ act: 'voice_offer', uid: B, call: CALL, sdp: SDP_O }, {});
        await assert.rejects(a.post({ act: 'voice_offer', uid: B, call: 'fedcba9876543210', sdp: 'x' }, {}), /schon ein Anruf/);
        let pb = await b.post({ act: 'voice_poll', fast: '1' }, {});
        assert.strictEqual(pb.ring.from, A); assert.strictEqual(pb.events[0].op, 'ring');
        assert.strictEqual((await b.post({ act: 'voice_incoming' }, {})).ring.sdp, SDP_O, 'SDP kommt verschlüsselt an');
        // C ruft B an, während es klingelt → besetzt
        await c.post({ act: 'voice_offer', uid: B, call: '1111111111111111', sdp: 'x' }, {});
        await b.post({ act: 'voice_poll', fast: '1' }, {});
        let pc = await c.post({ act: 'voice_poll', fast: '1' }, {});
        assert.ok(pc.events.some(e => e.op === 'busy'), 'besetzt');
        // B nimmt an
        await b.post({ act: 'voice_accept', call: CALL, sdp: SDP_A }, {});
        let pa = await a.post({ act: 'voice_poll', fast: '1' }, {});
        assert.deepStrictEqual(pa.events.find(e => e.op === 'answer'), { op: 'answer', call: CALL, sdp: SDP_A });
        // A legt nach 42 s auf
        await a.post({ act: 'voice_hangup', call: CALL, secs: '42' }, {});
        pb = await b.post({ act: 'voice_poll', fast: '1' }, {});
        assert.ok(pb.events.some(e => e.op === 'hangup' && e.call === CALL) && !pb.active);
        assert.ok((await b.post({ act: 'chat_open', uid: A }, {})).messages.some(m => m.sys && m.text === '📞 Anruf · 0:42'), 'Anruf im Verlauf');
        assert.ok((await a.post({ act: 'chat_open', uid: B }, {})).messages.some(m => m.sys && m.text === '📞 Anruf · 0:42'));
        // Abgelehnt
        await a.post({ act: 'voice_offer', uid: B, call: '2222222222222222', sdp: SDP_O }, {});
        await b.post({ act: 'voice_poll', fast: '1' }, {});
        await b.post({ act: 'voice_decline', call: '2222222222222222' }, {});
        pa = await a.post({ act: 'voice_poll', fast: '1' }, {});
        assert.ok(pa.events.some(e => e.op === 'decline') && !pa.active);
        // Verpasst: Anrufer bricht ab, bevor B abnimmt
        await a.post({ act: 'voice_offer', uid: B, call: '3333333333333333', sdp: SDP_O }, {});
        await b.post({ act: 'voice_poll', fast: '1' }, {});
        await a.post({ act: 'voice_hangup', call: '3333333333333333', secs: '0' }, {});
        pb = await b.post({ act: 'voice_poll', fast: '1' }, {});
        assert.ok(!pb.ring, 'klingelt nicht mehr');
        assert.ok((await b.post({ act: 'chat_open', uid: A }, {})).messages.some(m => m.text === '📞 Verpasster Anruf'));
        assert.ok(!seen.some(x => x.includes('offer-sdp') || x.includes('answer-sdp')), 'Briefkasten sieht die SDP nie im Klartext');
        a.tools.stop(); b.tools.stop(); c.tools.stop();
    } finally { delete process.env.NEXUS_CHAT_BASE; srv.close(); }
});

test('3.7.1: Nexus-Konto – abgelaufener/entzogener Zugang (401) meldet in der App automatisch ab, mit Hinweis', async () => {
    const { NexusApp } = require('../backend/app');
    const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir() } });
    app.game.osc.stopListen();
    const acc = app.account;
    acc.myId = () => 'usr_x';
    acc.store({ token: 'a'.repeat(64), account: { vrc_id: 'usr_x' }, at: Date.now() });
    assert.ok(acc.current(), 'verbunden');
    const orig = global.fetch;
    global.fetch = async () => ({ ok: false, status: 401, json: async () => ({ error: 'Nicht angemeldet.' }) });
    try {
        await assert.rejects(app.chat.call('fetch', {}), /Nicht angemeldet/);
        assert.strictEqual(acc.current(), null, 'automatisch abgemeldet');
        const st = await app.post({ act: 'acct_get' }, {});
        assert.ok(!st.connected && st.expired, 'Hinweis „abgelaufen“');
    } finally { global.fetch = orig; app.tools.stop(); }
});

test('3.8: Plugin-Rechte „vrchat“ (nur eigene Gruppe, nur erlaubte Pfade) und verschlüsselter Token-Speicher', async () => {
    const { Plugins, vrcAllowed, checkManifest } = require('../backend/plugins');
    const { writeZip } = require('../backend/nxp');
    const G = 'grp_12345678-aaaa-4bbb-8ccc-1234567890ab', X = 'grp_00000000-0000-4000-8000-000000000000', U1 = 'usr_11111111-1111-4111-8111-111111111111';
    assert.ok(vrcAllowed('GET', '/groups/' + G + '/instances', [G]));
    assert.ok(vrcAllowed('PUT', '/groups/' + G + '/requests/' + U1, [G]));
    assert.ok(vrcAllowed('POST', '/groups/' + G + '/posts', [G]));
    assert.ok(!vrcAllowed('GET', '/groups/' + X + '/instances', [G]), 'fremde Gruppe');
    assert.ok(!vrcAllowed('DELETE', '/groups/' + G, [G]), 'Gruppe löschen nie');
    assert.ok(!vrcAllowed('POST', '/groups/' + G + '/transfer', [G]), 'übertragen nie');
    assert.ok(!vrcAllowed('GET', '/auth/user', [G]), 'eigenes Konto nie');
    assert.ok(!vrcAllowed('PUT', '/users/' + U1, [G]));
    assert.throws(() => checkManifest({ 'plugin.json': Buffer.from(JSON.stringify({ format: 1, id: 'gx', permissions: ['vrchat'] })), 'main.js': Buffer.from('') }, '3.8.0'), /groups/);
    const settings = {}, calls = [];
    const crypt = { encrypt: s2 => 'ENC:' + Buffer.from(s2).toString('base64'), decrypt: s2 => Buffer.from(s2.slice(4), 'base64').toString() };
    const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-plug8-'));
    const app = { db: { setting: (k, d) => (k in settings ? settings[k] : d), setSetting: (k, v) => { settings[k] = v; } }, tools: { userData: ud, host: {} }, game: { oscSend: async () => {}, osc: { params: {} }, state: {} },
        vrc: { crypt, account: () => ({ vrc_id: 'usr_me' }), call: async (acc, m, p, q, b) => { calls.push([m, p, b]); return { ok: true, path: p }; } } };
    const P = new Plugins(app);
    const wait = ms => new Promise(r => setTimeout(r, ms));
    try {
        const pkg = writeZip({ 'plugin.json': JSON.stringify({ format: 1, id: 'club', main: 'main.js', permissions: ['vrchat'], groups: [G] }), 'main.js': `
            nexus.on('start', async () => {
                const out = {};
                out.inst = (await nexus.vrchat.get('/groups/${G}/instances')).path;
                try { await nexus.vrchat.get('/groups/${X}/instances'); out.foreign = 'offen'; } catch (e) { out.foreign = 'zu'; }
                try { await nexus.vrchat.delete('/groups/${G}'); out.del = 'offen'; } catch (e) { out.del = 'zu'; }
                await nexus.secrets.set('discord', 'Bot-Token-123');
                out.has = await nexus.secrets.has('discord');
                out.back = (await nexus.secrets.get('discord')) === 'Bot-Token-123';
                await nexus.storage.set('out', out);
            });` });
        let r = await P.action('plug_inspect', {}, { file: { buffer: pkg } });
        assert.ok(r.perms[0].label.includes(G), 'Installation zeigt die Gruppe');
        await P.action('plug_install', { token: r.token }, {});
        for (let k = 0; k < 30 && !P.store('club').out; k++) await wait(100);
        assert.deepStrictEqual(P.store('club').out, { inst: '/groups/' + G + '/instances', foreign: 'zu', del: 'zu', has: true, back: true });
        assert.deepStrictEqual(calls.map(c => c[0] + ' ' + c[1]), ['GET /groups/' + G + '/instances'], 'nur der erlaubte Aufruf ging an VRChat');
        const enc = fs.readFileSync(path.join(ud, 'plugins', 'data', 'club', 'secrets.enc'), 'utf8');
        assert.ok(enc.startsWith('ENC:') && !enc.includes('Bot-Token'), 'Token verschlüsselt gespeichert');
        assert.ok(!JSON.stringify(P.list()).includes('Bot-Token'), 'Token nie in der Oberfläche');
    } finally { P.stop(); await wait(300); }
});

test('3.9: Info-Karten für Links/IDs (Konto, Gruppe, Gruppen-Code, Welt, Instanz, Avatar, Event) – Zwischenspeicher, Fehler als Karte', async () => {
    const { NexusApp } = require('../backend/app');
    const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir() } });
    app.game.osc.stopListen();
    app.vrc.account = () => ({ vrc_id: 'usr_me', cookie_jar: {} });
    const U1 = 'usr_11111111-1111-4111-8111-111111111111', G1 = 'grp_22222222-2222-4222-8222-222222222222', W1 = 'wrld_33333333-3333-4333-8333-333333333333', A1 = 'avtr_44444444-4444-4444-8444-444444444444', C1 = 'cal_55555555-5555-4555-8555-555555555555';
    let calls = 0;
    app.vrc.call = async (acc, m, p, q) => {
        calls++;
        if (p === '/users/' + U1) return { id: U1, displayName: 'Fuchsi', statusDescription: 'chillt', tags: ['system_trust_known'], isFriend: true };
        if (p === '/groups' && q.query === 'SYLVN.1234') return [{ id: G1, shortCode: 'SYLVN', discriminator: '1234' }];
        if (p === '/groups/' + G1) return { id: G1, name: 'Sylvan Test', memberCount: 1364, onlineMemberCount: 40, shortCode: 'SYLVN', discriminator: '1234', iconUrl: 'https://x.test/g.png' };
        if (p === '/worlds/' + W1) return { id: W1, name: 'Waldhütte', authorName: 'Loona', occupants: 12, favorites: 99, thumbnailImageUrl: 'https://x.test/w.png' };
        if (p === '/calendar/' + G1 + '/' + C1) return { title: 'Clubabend', startsAt: '2026-11-22T19:00:00Z', endsAt: '2026-11-22T22:00:00Z', interestedUserCount: 7 };
        throw new U.UserError('Nicht gefunden.');
    };
    const card = (kind, id) => app.post({ act: 'card_info', kind, id }, {});
    let c = await card('user', U1); assert.strictEqual(c.name, 'Fuchsi'); assert.ok(c.friend);
    const n = calls; await card('user', U1); assert.strictEqual(calls, n, 'zwischengespeichert');
    c = await card('gshort', 'SYLVN.1234'); assert.deepStrictEqual([c.kind, c.id, c.members, c.sub], ['group', G1, 1364, 'SYLVN.1234']);
    c = await card('instance', W1 + ':12345~group(' + G1 + ')~region(eu)'); assert.strictEqual(c.name, 'Waldhütte'); assert.strictEqual(String(c.region).toLowerCase(), 'eu');
    c = await card('event', G1 + '/' + C1); assert.deepStrictEqual([c.name, c.group, c.interested], ['Clubabend', G1, 7]);
    c = await card('avatar', A1); assert.ok(c.error, 'Fehler wird zur Karte statt zum Absturz');
    assert.match((await card('user', 'quatsch')).error, /Ungültige Kennung/, 'ungültige ID wird zur Fehler-Karte');
    app.tools.stop();
});

test('3.0.4 / 9.4: App fragt und meldet kein Alter mehr (nur das GhostNode-Profil bestätigt 18+), kurze IDs älterer Konten', async () => {
    const { NexusApp } = require('../backend/app');
    const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir() } });
    assert.strictEqual(app.account.vrcAgeStatus, undefined, 'kein Alters-Abfragen in der App');
    assert.strictEqual(app.account.checkAge, undefined, 'kein Alters-Melden an GhostNode');
    // kurze IDs: Chat & Warnliste lehnen sie nicht mehr ab
    assert.ok(/^(?:usr_[0-9a-f-]{36}|[0-9a-z]{10})$/.test('8jov9xedpo'));
    app.tools.stop();
});

test('3.1: Profil-Dekorationen – Felder lesen (auch presence), Katalog-ID / Name / URL auflösen, nur bei Änderung speichern', async () => {
    const { NexusApp } = require('../backend/app');
    const { extract } = require('../backend/deco');
    const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir() } });
    app.game.osc.stopListen();
    let calls = 0;
    app.tools.call = async (m, p) => {
        calls++;
        if (p === '/cosmetics/index/iconFrame') return [{ id: 'invt_f1', name: 'Sonne', imageUrl: 'https://x.test/f.png', metadata: {} }, { id: 'invt_f3', name: 'Mit Asset', imageUrl: 'https://x.test/preview.png', metadata: { imageUrl: 'https://x.test/preview.png', assets: [{ url: 'https://x.test/frame-only.png', type: 'image' }] } }, { id: 'invt_f2', name: 'Neon Ring', metadata: { gradientStart: 'ff4fa3', gradientEnd: '3fe0c5' } }];
        if (p === '/cosmetics/index/nameplateEffect') return [{ id: 'invt_n1', name: 'Sunset', metadata: { gradientStart: '#FFAE5C', gradientEnd: 'ff4fa3' } }];
        return [];
    };
    assert.strictEqual(extract({ iconFrame: '', bannerColor: 'nope' }), null, 'nichts gesetzt');
    assert.strictEqual(extract({ presence: { iconFrame: 'invt_f1' } }).frame, 'invt_f1', 'auch aus presence');
    assert.strictEqual(extract({ bannerUrl: 'javascript:alert(1)', bannerColor: 'ff4fa3' }).banner_url, '', 'nur https-Bilder');
    app.deco.remember('usr_a', { iconFrame: 'invt_f1', bannerColor: '3fe0c5' });
    app.deco.remember('usr_b', { iconFrame: 'Neon Ring', nameplateEffect: 'invt_n1' });
    app.deco.remember('usr_c', { iconFrame: 'https://x.test/own.png', bannerUrl: 'https://x.test/b.png' });
    app.deco.remember('usr_d', { displayName: 'ohne' });
    app.deco.remember('usr_e', { iconFrame: 'invt_f3', bannerType: 'avatarBanner', bannerColor: '112233', currentAvatarImageUrl: 'https://x.test/avatar.png' });
    const m = (await app.post({ act: 'deco_map' }, {})).deco;
    assert.strictEqual(m.usr_a.frame, 'https://x.test/f.png'); assert.strictEqual(m.usr_a.color, '#3fe0c5');
    assert.deepStrictEqual(m.usr_b.ring, ['#ff4fa3', '#3fe0c5'], 'per Name gefunden, Verlauf als Ring');
    assert.deepStrictEqual(m.usr_b.name_grad, ['#ffae5c', '#ff4fa3']);
    assert.strictEqual(m.usr_c.frame, 'https://x.test/own.png'); assert.strictEqual(m.usr_c.banner, 'https://x.test/b.png');
    assert.ok(!m.usr_d);
    assert.strictEqual(m.usr_e.frame, 'https://x.test/frame-only.png', 'Rahmen-Asset statt Vorschau mit Platzhalter');
    assert.strictEqual(m.usr_e.banner, 'https://x.test/avatar.png', 'avatarBanner = Bild des aktuellen Avatars');
    // 3.5.2 Ersatz-Banner ohne Deko: VRC+ → eigenes Profilbild, sonst Avatar-Bild
    assert.deepStrictEqual(extract({ tags: ['system_supporter'], profilePicOverride: 'https://x.test/pp.png', currentAvatarThumbnailImageUrl: 'https://x.test/t.png' }), { banner_fb: 'https://x.test/pp.png', vrcplus: true });
    assert.deepStrictEqual(extract({ tags: [], profilePicOverride: 'https://x.test/pp.png', currentAvatarThumbnailImageUrl: 'https://x.test/t.png' }), { banner_fb: 'https://x.test/t.png' }, 'ohne VRC+ das Avatar-Bild');
    assert.strictEqual(extract({ tags: ['system_supporter'], bannerUrl: 'https://x.test/vb.png', profilePicOverride: 'https://x.test/pp.png' }).banner_url, 'https://x.test/vb.png', 'eigenes Banner geht vor');
    app.deco.remember('usr_f', { currentAvatarThumbnailImageUrl: 'https://x.test/t.png' });
    assert.strictEqual((await app.post({ act: 'deco_map' }, {})).deco.usr_f.banner, 'https://x.test/t.png');
    app.deco.remember('usr_g', { tags: ['system_supporter'] });
    const m2 = (await app.post({ act: 'deco_map' }, {})).deco;
    assert.ok(m2.usr_g.vrcplus && !m2.usr_f.vrcplus, 'VRC+-Abzeichen nur mit VRC+');
    const n = calls; await app.post({ act: 'deco_map' }, {}); assert.strictEqual(calls, n, 'Katalog zwischengespeichert');
    // entfernt → gelöscht
    app.deco.remember('usr_a', { iconFrame: '' });
    assert.ok(!(await app.post({ act: 'deco_map' }, {})).deco.usr_a);
    app.tools.stop();
});

test('3.2: Profilbild – auch aus presence, sonst leer', () => {
    const U = require('../backend/util');
    assert.strictEqual(U.userImage({ userIcon: 'https://a/x.png' }), 'https://a/x.png');
    assert.strictEqual(U.userImage({ userIcon: '', currentAvatarThumbnailImageUrl: '', presence: { avatarThumbnail: 'https://a/t.png' } }), 'https://a/t.png');
    assert.strictEqual(U.userImage({ presence: { userIcon: 'javascript:x' } }), '');
    assert.strictEqual(U.userImage(null), '');
});

test('3.2.2: Avatar-Suche – NSVR und VRCDB als Standard, bestehende Listen einmalig ergänzt', async () => {
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir() } });
    app.game.osc.stopListen();
    const x = app.extra || app.x;
    assert.ok(x.avatarProviders().includes('https://vrcavatarsearch.nekosunevr.co.uk/vrcx_search'));
    db.setSetting('vrc_avatar_providers', JSON.stringify(['https://meine.example/vrcx']));
    db.setSetting('vrc_avatar_providers_v322', '');
    const l = x.avatarProviders();
    assert.deepStrictEqual(l, ['https://meine.example/vrcx', 'https://vrcavatarsearch.nekosunevr.co.uk/vrcx_search', 'https://vrcx.vrcdb.com/avatars/Avatar/VRCX', 'https://aviseek.vrchatlegends.com/api'], 'eigene Liste bleibt, neue dazu');
    x.avatarProvidersSave('https://meine.example/vrcx');
    assert.deepStrictEqual(x.avatarProviders(), ['https://meine.example/vrcx'], 'entfernte Anbieter kommen nicht wieder');
    app.tools.stop();
});

test('3.2.3: Gemeinsames Netzwerk – Kanten nur aus gemeinsamen Freunden, Communities nur gemeinsame Gruppen, Blockierte nie', async () => {
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir() } });
    app.game.osc.stopListen();
    const u = n => 'usr_00000000-0000-4000-8000-0000000000' + n;
    const fr = (n, name) => ({ id: u(n), name, image: '', state: 'online', status: 'active', status_desc: '', trust: ['User', '#2bcf5c'], favorite: false });
    app.vrc.account = () => ({ vrc_id: u('01'), display_name: 'Ich', me: { status: 'active' } });
    app.vrc.friendList = () => [fr('10', 'A'), fr('11', 'B'), fr('12', 'C'), fr('13', 'Blockiert')];
    const calls = [];
    app.tools.call = async (m, p) => {
        calls.push(p);
        if (p === '/auth/user/playermoderations') return [{ type: 'block', targetUserId: u('13') }, { type: 'mute', targetUserId: u('12') }];
        if (p === '/users/' + u('01') + '/groups') return [{ groupId: 'grp_a', name: 'Furry Club', memberCount: 50 }, { groupId: 'grp_b', name: 'Allein', memberCount: 3 }];
        return [];
    };
    const put = (t, id, data) => db.prepare('INSERT OR REPLACE INTO ' + t + ' (vrc_id, data, fetched) VALUES (?, ?, ?)').run(id, JSON.stringify(data), Math.floor(Date.now() / 1000));
    put('mutual_cache', u('10'), [u('11'), u('13'), u('99')]);   // 13 blockiert, 99 kein Freund → keine Kanten dorthin
    put('mutual_cache', u('11'), [u('10')]);
    put('group_cache', u('10'), ['grp_a', 'grp_x']); put('group_cache', u('11'), ['grp_a']); put('group_cache', u('12'), ['grp_b']);
    const g = await app.post({ act: 'net_graph' }, {});
    assert.ok(!g.nodes.some(n => n.id === u('13')), 'blockiert erscheint nicht');
    assert.deepStrictEqual(g.edges, [[u('10'), u('11')]], 'nur echte gemeinsame Freundschaft');
    assert.deepStrictEqual(g.groups.map(x => [x.id, x.count]), [['grp_a', 2]], 'Community nur mit ≥2 gemeinsamen Mitgliedern und nur eigene Gruppen');
    assert.deepStrictEqual(g.nodes.find(n => n.id === u('10')).groups, ['grp_a'], 'fremde Gruppe grp_x nicht sichtbar');
    assert.strictEqual(g.stats.blocked, 1);
    app.tools.stop();
});

test('3.9: Nexus Pulse – Opt-in, Steam-News, Reddit-RSS, Kommentare, Favoriten, 18+-Sperre (nur Mocks)', async () => {
    const http = require('http');
    const steam = { appnews: { newsitems: [
        { gid: '1', title: 'VRChat 2026.4.1 Patch Notes', url: 'https://store.steampowered.com/news/1', author: 'tupper', contents: '[img]{STEAM_CLAN_IMAGE}/a.png[/img] Fixes &amp; more', date: 1763700000, feedname: 'steam_community_announcements' },
        { gid: '2', title: 'Developer Update - 20 November', url: 'https://store.steampowered.com/news/2', contents: 'Hi', date: 1763600000 },
        { gid: '3', title: 'Beware of phishing scams', url: 'https://store.steampowered.com/news/3', contents: 'x', date: 1763500000 },
        { gid: '4', title: 'Bad', url: 'javascript:alert(1)', contents: '', date: 1 }] } };
    const atom = (n, extra) => '<?xml version="1.0"?><feed>' + Array.from({ length: n }, (_, i) => '<entry><author><name>/u/user' + i + '</name></author><content type="html">&lt;table&gt;&lt;tr&gt;&lt;td&gt;&lt;img src=&quot;https://i.redd.it/p' + i + '.jpg&quot; /&gt;&lt;/td&gt;&lt;/tr&gt;&lt;/table&gt;&lt;p&gt;Text &amp;amp; ' + i + '&lt;/p&gt; submitted by /u/user' + i + '</content><id>t3_abc' + i + '</id><link href="https://www.reddit.com/r/VRChat/comments/abc' + i + '/title/" /><updated>2026-11-21T10:00:0' + i + '+00:00</updated><title>Post ' + i + (extra || '') + '</title></entry>').join('') + '</feed>';
    const hits = [];
    const srv = http.createServer((req, res) => {
        hits.push(req.url + ' UA=' + req.headers['user-agent']);
        if (req.url.startsWith('/ISteamNews/')) { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify(steam)); }
        if (req.url.startsWith('/r/VRChat/comments/abc0/')) return res.end(atom(3, ' (c)'));
        if (req.url.startsWith('/r/VRChat/')) return res.end(atom(2));
        res.statusCode = 404; res.end('');
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const B = 'http://127.0.0.1:' + srv.address().port;
    process.env.NEXUS_STEAMNEWS_BASE = B; process.env.NEXUS_REDDIT_BASE = B;
    try {
        const { NexusApp } = require('../backend/app');
        const db = await openDatabase(null);
        const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir() } });
        app.game.osc.stopListen();
        const P = app.pulse;
        assert.strictEqual((await P.action('pulse_state', {})).on, false);
        await assert.rejects(P.action('pulse_feed', { src: 'vrchat' }), /aus/);
        assert.strictEqual(hits.length, 0, 'ohne Opt-in kein Abruf');
        await P.action('pulse_enable', { on: '1' });
        const v = await P.action('pulse_feed', { src: 'vrchat' });
        assert.deepStrictEqual(v.items.map(x => x.kind), ['patch', 'dev', 'security']);
        assert.strictEqual(v.items[0].img, 'https://clan.akamai.steamstatic.com/images/a.png');
        assert.strictEqual(v.items[0].text, 'Fixes & more');
        assert.ok(/^VRC-Nexus\//.test(hits[0].split('UA=')[1]));
        assert.strictEqual((await P.action('pulse_feed', { src: 'vrchat', kind: 'security' })).items.length, 1);
        const r = await P.action('pulse_feed', { src: 'reddit', sort: 'top' });
        assert.strictEqual(r.items.length, 2);
        assert.strictEqual(r.items[0].author, 'user0');
        assert.strictEqual(r.items[0].img, 'https://i.redd.it/p0.jpg');
        assert.strictEqual(r.items[0].text, 'Text & 0');
        assert.ok(hits.some(h => h.startsWith('/r/VRChat/top/.rss?t=week')));
        const c = await P.action('pulse_comments', { url: r.items[0].url });
        assert.strictEqual(c.items.length, 2);
        await assert.rejects(P.action('pulse_comments', { url: 'https://evil.example/r/VRChat/comments/abc0/' }), /Kein Reddit/);
        await assert.rejects(P.action('pulse_feed', { src: 'erp' }), /18\+/);
        await assert.rejects(P.action('pulse_comments', { url: 'https://www.reddit.com/r/VRchatERP/comments/abc0/x/' }), /Nicht freigeschaltet/);
        await P.action('pulse_fav', { id: r.items[1].id, on: '1', item: JSON.stringify(r.items[1]) });
        await assert.rejects(P.action('pulse_fav', { id: 'x', on: '1', item: JSON.stringify({ title: 't', url: 'javascript:alert(1)' }) }), /Link/);
        assert.strictEqual((await P.action('pulse_favs', {})).items[0].title, 'Post 1');
        assert.strictEqual((await P.action('pulse_feed', { src: 'reddit', sort: 'top' })).items[1].fav, true);
        const n = hits.length;
        await P.action('pulse_feed', { src: 'reddit', sort: 'top' });
        assert.strictEqual(hits.length, n, 'Zwischenspeicher');
        await P.action('pulse_fav', { id: r.items[1].id, on: '' });
        assert.strictEqual((await P.action('pulse_favs', {})).items.length, 0);
        // 9.1: Vorschaubilder – nur https, keine Platzhalter; 18+-Bilder nur freigeschaltet, nicht bei Panik/Privat
        const { imgOnly, parseAtom } = require('../backend/pulse');
        assert.strictEqual(imgOnly('http://x/a.png'), ''); assert.strictEqual(imgOnly('javascript:x'), ''); assert.strictEqual(imgOnly('https://a/b c.png'), '');
        assert.strictEqual(imgOnly('https://preview.redd.it/a.jpg?width=640&amp;s=1'), 'https://preview.redd.it/a.jpg?width=640&s=1');
        assert.strictEqual(parseAtom('<feed><entry><id>t3_x</id><link href="https://www.reddit.com/r/VRChat/comments/x/"/><title>T</title><media:thumbnail url="https://b.thumbs.redditmedia.com/t.jpg"/><content type="html">&lt;p&gt;a&lt;/p&gt;</content></entry></feed>', 'reddit')[0].img, 'https://b.thumbs.redditmedia.com/t.jpg');
        assert.strictEqual(P.gate([{ src: 'erp', img: 'https://i.redd.it/e.jpg' }, { src: 'reddit', img: 'https://i.redd.it/r.jpg' }]).map(x => x.img).join(), ',https://i.redd.it/r.jpg', 'gesperrt → kein Bild-Link');
        app.vrc.account = () => ({ vrc_id: 'usr_00000000-0000-4000-8000-000000000042', me: {}, display_name: 'X' }); grant18(app); app.nsfw.accessMemo = null; app.settings.save({ 'pulse.erp': true });
        assert.strictEqual(P.gate([{ src: 'erp', img: 'https://i.redd.it/e.jpg' }])[0].img, 'https://i.redd.it/e.jpg', 'freigeschaltet');
        app.nsfw.private = true; assert.strictEqual(P.gate([{ src: 'erp', img: 'https://i.redd.it/e.jpg' }])[0].img, '', 'Privat-Modus'); assert.strictEqual((await P.action('pulse_state', {})).erp_img, false); app.nsfw.private = false;
    } finally { delete process.env.NEXUS_STEAMNEWS_BASE; delete process.env.NEXUS_REDDIT_BASE; srv.close(); }
});

test('5.2.5: Nexus Pulse – Reddit gesperrt (404) → automatisch über die GhostNode-Webseite (nur Mocks)', async () => {
    const http = require('http');
    const hits = [], bodies = [];
    const srv = http.createServer((req, res) => {
        hits.push(req.url);
        if (req.url.startsWith('/nexuspulse.php')) {
            let b = ''; req.on('data', d => b += d); req.on('end', () => {
                const j = JSON.parse(b); bodies.push(j);
                res.setHeader('Content-Type', 'application/json');
                if (req.url.endsWith('a=comments')) return res.end(JSON.stringify({ items: [{ author: 'c1', ts: 5, text: 'Hallo', url: 'https://www.reddit.com/r/VRChat/comments/abc0/x/c1/' }] }));
                res.end(JSON.stringify({ items: [{ id: 'reddit:t3_abc0', src: 'reddit', kind: 'reddit', title: 'Über API &amp; Proxy', url: 'https://www.reddit.com/r/VRChat/comments/abc0/x/', author: 'u0', ts: 10, text: 't', img: 'javascript:x', comments: 1 },
                    { id: 'bad', title: 'kein Link', url: 'http://evil/' }] }));
            });
            return;
        }
        res.statusCode = 404; res.end('');
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const B = 'http://127.0.0.1:' + srv.address().port;
    process.env.NEXUS_REDDIT_BASE = B; process.env.NEXUS_PULSE_BASE = B;
    try {
        const { NexusApp } = require('../backend/app');
        const db = await openDatabase(null);
        const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir() } });
        app.game.osc.stopListen();
        const P = app.pulse;
        await P.action('pulse_enable', { on: '1' });
        const r = await P.action('pulse_feed', { src: 'reddit', sort: 'hot' });
        assert.strictEqual(r.items.length, 1, 'unsichere Links fliegen raus');
        assert.strictEqual(r.items[0].title, 'Über API & Proxy');
        assert.strictEqual(r.items[0].img, '');
        assert.strictEqual(bodies[0].sub, 'VRChat'); assert.strictEqual(bodies[0].sort, 'hot');
        assert.ok(hits[0].startsWith('/r/VRChat/hot/.rss'), 'zuerst direkt');
        const n = hits.length;
        await P.action('pulse_feed', { src: 'reddit', sort: 'new' });
        assert.ok(!hits.slice(n).some(h => h.startsWith('/r/')), 'direkter Weg wird 1 h übersprungen');
        const c = await P.action('pulse_comments', { url: r.items[0].url });
        assert.deepStrictEqual(c.items.map(x => x.author), ['c1']);
        assert.strictEqual(bodies[bodies.length - 1].id, 'abc0');
        await assert.rejects(P.action('pulse_feed', { src: 'erp' }), /18\+/);
    } finally { delete process.env.NEXUS_REDDIT_BASE; delete process.env.NEXUS_PULSE_BASE; srv.close(); }
});

test('4.1: Buttplug-Funktionen (Aktoren, Rotation, Stroker, Sensoren, Gerät-Einstellungen, Motoren) + PCS, Lust, Höhepunkt, Edging, Consent, Szene, HUD', async () => {
    const { NexusApp } = require('../backend/app');
    const { hashId } = require('../backend/nsfw');
    const { ALLOWED } = require('../backend/remote');
    const OWNER = 'usr_' + 'd'.repeat(8) + '-1111-2222-3333-444444444444';
    process.env.NEXUS_OWNER_HASH = hashId(OWNER);
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-41-')) } });
    app.game.osc.stopListen();
    app.vrc.account = () => ({ vrc_id: OWNER, me: {}, display_name: 'X' });
    grant18(app);
    const t = app.toys, sent = [], chat = [], osc = [];
    app.game.osc.chatbox = async x => { chat.push(x); };
    app.game.osc.send = async (a, v) => { osc.push([a, v]); };
    t.ws = { readyState: 1, send() {} };
    t.req = async m => { sent.push(m); if (m.SensorReadCmd) return { SensorReading: { DeviceIndex: m.SensorReadCmd.DeviceIndex, SensorIndex: 0, SensorType: m.SensorReadCmd.SensorType, Data: [m.SensorReadCmd.SensorType === 'Battery' ? 12 : -60] } }; return {}; };
    t.addDevice({ DeviceIndex: 0, DeviceName: 'Combo', DeviceMessageTimingGap: 0, DeviceMessages: {
        ScalarCmd: [{ StepCount: 20, ActuatorType: 'Vibrate', FeatureDescriptor: 'Spitze' }, { StepCount: 10, ActuatorType: 'Constrict' }],
        RotateCmd: [{ StepCount: 20 }], LinearCmd: [{ StepCount: 100 }],
        SensorReadCmd: [{ SensorType: 'Battery', SensorRange: [[0, 100]] }, { SensorType: 'RSSI', SensorRange: [[-128, 0]] }], SensorSubscribeCmd: [{ SensorType: 'Button', SensorRange: [[0, 1]] }] } });
    await U.sleep(400);
    const d = t.status().devices[0];
    assert.strictEqual(d.battery, 12, 'Akku über SensorReadCmd'); assert.strictEqual(d.rssi, -60, 'Signalstärke');
    assert.ok(sent.some(m => m.SensorSubscribeCmd && m.SensorSubscribeCmd.SensorType === 'Button'), 'Knopf abonniert');
    assert.ok(d.rotate === 1 && d.linear === 1 && d.scalars.length === 2);
    const lastOf = k => sent.filter(m => m[k]).pop()[k];
    await app.post({ act: 'toys_set', device: '0', level: '0.5' }, {});
    let sc = lastOf('ScalarCmd').Scalars;
    assert.strictEqual(sc[0].Scalar, 0.5); assert.strictEqual(sc[1].Scalar, 0.3, 'Enge mit 60 % Anteil (Standard)'); assert.strictEqual(sc[1].ActuatorType, 'Constrict');
    assert.deepStrictEqual(lastOf('RotateCmd').Rotations[0], { Index: 0, Speed: 0.5, Clockwise: true });
    const lin = lastOf('LinearCmd').Vectors[0]; assert.ok(lin.Duration > 250 && lin.Duration < 1600 && (lin.Position === 1 || lin.Position === 0));
    // Gerät: Min/Max/Kurve/Anteile/Richtung/Hub
    await app.post({ act: 'toys_dev', name: 'Combo', data: JSON.stringify({ min: 20, max: 80, curve: 2, types: { Constrict: 0 }, rot: 'ccw', lin_min: 10, lin_max: 60, alias: 'Liebling' }) }, {});
    await app.post({ act: 'toys_set', device: '0', level: '0.5' }, {});
    sc = lastOf('ScalarCmd').Scalars;
    assert.strictEqual(sc[0].Scalar, 0.35, '20 % + 60 % × 0,5² = 35 %'); assert.strictEqual(sc[1].Scalar, 0, 'Enge abgeschaltet');
    assert.strictEqual(lastOf('RotateCmd').Rotations[0].Clockwise, false);
    assert.strictEqual(t.status().devices[0].label, 'Liebling');
    t.devices.get(0).linNext = 0; await t.drive(t.devices.get(0), true);
    assert.ok([0.1, 0.6].includes(lastOf('LinearCmd').Vectors[0].Position), 'Hub im Bereich 10–60 %');
    await app.post({ act: 'toys_dev', name: 'Combo', data: JSON.stringify({ on: '0' }) }, {});
    await app.post({ act: 'toys_set', device: '0', level: '1' }, {});
    assert.strictEqual(lastOf('ScalarCmd').Scalars[0].Scalar, 0, 'Gerät aus → 0');
    await app.post({ act: 'toys_dev', name: 'Combo', data: JSON.stringify({ on: '1', min: 0, max: 100, curve: 1, types: { Constrict: 60 } }) }, {});
    // einzelner Motor, Antippen, Einzel-Stopp
    await app.post({ act: 'toys_motor', device: '0', motor: '1', level: '0.9' }, {});
    assert.strictEqual(lastOf('ScalarCmd').Scalars[1].Scalar, 0.9, 'Motor 2 eigener Wert');
    await app.post({ act: 'toys_stop_dev', device: '0' }, {});
    assert.ok(sent.some(m => m.StopDeviceCmd && m.StopDeviceCmd.DeviceIndex === 0));
    // Knopf am Gerät → Standard „stoppen“
    const nStop = sent.filter(m => m.StopAllDevices).length;
    t.onSensor({ DeviceIndex: 0, SensorType: 'Button', Data: [1] }); await U.sleep(10);
    assert.strictEqual(sent.filter(m => m.StopAllDevices).length, nStop + 1, 'Knopf stoppt');
    // eigene Muster
    await app.post({ act: 'toys_cfg', custom: JSON.stringify([{ name: 'Treppchen', steps: '0, 100', step_ms: 1000 }]) }, {});
    const cid = 'u:' + t.cfg().custom[0].id;
    assert.ok(t.status().patterns.some(p => p.id === cid));
    assert.strictEqual(t.patternFn(cid)(0.5), 0.5, 'weich übergeblendet');
    // PCS
    await app.post({ act: 'toys_cfg', pcs: JSON.stringify({ on: '1', w_depth: 60, w_speed: 80, w_lust: 20 }) }, {});
    const pcs = (n, v) => t.onOsc('/avatar/parameters/pcs/' + n, [v]);
    pcs('output/depth-value', 0.5); pcs('output/velocity', 0.5);
    assert.strictEqual(Math.round(t.pcsLevel() * 100), 70, '0,5×60 % + 0,5×80 %');
    t.linkSent.clear(); t.compute(); await U.sleep(10);
    assert.strictEqual(lastOf('ScalarCmd').Scalars[0].Scalar, 0.7);
    pcs('output/smash-intensity', 4); pcs('output/smash-hit', true);
    assert.strictEqual(Math.round(t.pcsLevel() * 100), 99, 'Stoß-Impuls stärke 4');
    pcs('select/pussy', true);
    assert.ok(t.pcsLevel(['pussy']) > 0 && t.pcsLevel(['mouth']) === 0, 'Zonen-Filter');
    assert.ok(t.status().pcs.seen.includes('pcs/output/depth-value') && t.status().pcs.zones.includes('pussy'));
    await app.post({ act: 'toys_cfg', links: JSON.stringify({ Combo: [{ type: 'pcs', include: ['pussy', 'quatsch'] }] }) }, {});
    assert.deepStrictEqual(t.cfg().links.Combo[0].include, ['pussy', 'quatsch']);
    // PCS-Ereignis 10 → Höhepunkt (Chatbox + Parameter)
    await app.post({ act: 'toys_cfg', lust: JSON.stringify({ climax: '1', climax_chat: '💥 Wow', climax_param: 'Climax' }) }, {});
    pcs('satisfaction/lust', 0.97); pcs('satisfaction/event', 9); pcs('satisfaction/event', 10);
    await U.sleep(10);
    assert.ok(chat.includes('💥 Wow') && osc.some(([a, v]) => a === '/avatar/parameters/Climax' && v === true), 'Höhepunkt-Aktionen');
    assert.strictEqual(t.pat && t.pat.id, 'hoehepunkt');
    t.tickLust(t.cfg()); assert.strictEqual(t.status().lust.v, 97, 'Lust aus PCS'); assert.ok(t.status().lust.ext);
    // Edging: Schwelle 85 % → auf 20 % gebremst
    await app.post({ act: 'toys_cfg', edge: JSON.stringify({ on: '1', at: 85, cap: 20 }) }, {});
    t.tickLust(t.cfg()); assert.ok(t.lust.edgeHold);
    t.level.set(0, 1); assert.strictEqual(Math.round(t.shaped(t.devices.get(0)) * 100), 20, 'Edging-Bremse');
    await app.post({ act: 'toys_edge_release' }, {}); t.tickLust(t.cfg());
    assert.strictEqual(Math.round(t.shaped(t.devices.get(0)) * 100), 100, 'erlöst');
    // Consent-Ampel
    let st = await app.post({ act: 'toys_consent', light: 'red' }, {});
    assert.ok(/Rot/.test(st.msg) && osc.some(([a, v]) => a === '/avatar/parameters/NX/Consent' && v === 2) && chat.some(c => /STOPP/.test(c)));
    t.level.set(0, 1); assert.strictEqual(t.shaped(t.devices.get(0)), 0, 'Rot blockiert');
    await app.post({ act: 'toys_consent', light: 'yellow' }, {}); t.level.set(0, 1);
    assert.strictEqual(Math.round(t.shaped(t.devices.get(0)) * 100), 50, 'Gelb = 50 %');
    await assert.rejects(app.post({ act: 'toys_consent', light: 'lila' }, {}), /Ampel/);
    await app.post({ act: 'toys_consent', light: 'green' }, {});
    // eigene Lust-Berechnung → Höhepunkt bei 100 %
    await app.post({ act: 'toys_cfg', lust: JSON.stringify({ source: 'own' }), edge: JSON.stringify({ on: '0' }) }, {});
    t.lust.climaxAt = 0; t.lust.v = 0.999; t.cur.set(0, 1); t.lust.at = Date.now() - 1000; t.tickLust(t.cfg());
    assert.ok(t.lust.climaxes >= 2 && t.lust.v < 0.5, 'eigener Höhepunkt, danach zurück');
    // 8.6: 💗 Lust-Editor – Anstieg, Neustart-Wert, Stufen (Chatbox, Parameter, Höchststärke), Prüfung der Eingaben
    await app.post({ act: 'toys_cfg', lustx: JSON.stringify({ rise_s: 20, fall_s: 60, restart: 10, cool_s: 5, min_out: 5,
        stages: JSON.stringify([{ at: 70, name: 'heiß', emoji: '🔥', chat: '🔥 heiß', param: 'NX/Hot', cap: 40 }, { at: 30, name: 'warm', param: 'böse param!', cap: 3 }, { at: 30, name: 'doppelt' }, ...Array.from({ length: 10 }, (_, i) => ({ at: 40 + i, name: 'x' + i }))]) }) }, {});
    const lxc = t.cfg().lustx;
    assert.strictEqual(lxc.rise_s, 20); assert.strictEqual(lxc.stages.length, 8, 'höchstens 8 Stufen');
    assert.strictEqual(lxc.stages[0].at, 30); assert.strictEqual(lxc.stages[0].param, '', 'ungültiger Parameter verworfen'); assert.strictEqual(lxc.stages[0].cap, 5, 'Höchststärke mind. 5 %');
    assert.ok(!lxc.stages.some(x => x.name === 'doppelt'), 'gleiche Schwelle nur einmal');
    await app.post({ act: 'toys_cfg', lustx: JSON.stringify({ stages: JSON.stringify([{ at: 30, name: 'warm' }, { at: 70, name: 'heiß', emoji: '🔥', chat: '🔥 heiß', param: 'NX/Hot', cap: 40 }]) }) }, {});
    t.lust.v = 0.5; t.lust.stage = undefined; t.lust.at = Date.now() - 1000; t.cur.set(0, 1); t.tickLust(t.cfg());
    assert.ok(t.lust.v > 0.5 + 0.04, 'Anstieg nach rise_s (20 s bis 100 %)');
    assert.strictEqual(t.status().lust.stage.name, 'warm');
    t.lust.v = 0.8; t.lust.at = Date.now(); t.tickLust(t.cfg()); await U.sleep(10);
    assert.strictEqual(t.status().lust.stage.name, 'heiß');
    assert.ok(chat.includes('🔥 heiß') && osc.some(([a, v]) => a === '/avatar/parameters/NX/Hot' && v === true), 'Stufe: Chatbox + Parameter');
    t.level.set(0, 1); assert.strictEqual(Math.round(t.shaped(t.devices.get(0)) * 100), 40, 'Stufe begrenzt auf 40 %');
    t.nsfw = null; const nChat = chat.length;
    if (app.nsfw) { app.nsfw.private = true; t.lust.v = 0.2; t.tickLust(t.cfg()); t.lust.v = 0.8; t.tickLust(t.cfg()); await U.sleep(10); assert.strictEqual(chat.length, nChat, 'Privat-Modus: keine Chatbox'); app.nsfw.private = false; }
    t.lust.climaxAt = 0; t.lust.v = 0.999; t.lust.at = Date.now() - 1000; t.tickLust(t.cfg());
    assert.ok(Math.abs(t.lust.v - 0.1) < 0.02, 'Neustart-Wert 10 % nach dem Höhepunkt');
    await app.post({ act: 'toys_cfg', lustx: JSON.stringify({ rise_s: 150, fall_s: 240, restart: 35, cool_s: 20, min_out: 8, stages: '[]' }) }, {});
    t.lust.stage = undefined;
    // Szene → Ende stoppt und Aftercare fällig
    st = await app.post({ act: 'toys_scene', name: 'Test', minutes: '5' }, {});
    assert.ok(st.scene && st.scene.left > 250);
    t.scene.until = Date.now() - 1; t.tickLust(t.cfg()); await U.sleep(10);
    assert.ok(!t.scene && t.status().session.aftercare_due);
    await app.post({ act: 'toys_aftercare_done' }, {}); assert.ok(!t.status().session.aftercare_due);
    // 8.2: automatische Pausen nach Zeit oder Puls (Stärke 0, danach geht es weiter)
    await app.post({ act: 'toys_cfg', autopause: JSON.stringify({ on: '1', max_min: 1, pause_min: 2, hr_on: '1', hr_max: 140 }) }, {});
    assert.strictEqual(t.cfg().autopause.max_min, 5, 'mindestens 5 min am Stück');
    t.paused = null; t.session.start = Date.now() - 6 * 60000; t.cur.set(0, 1); t.lust.at = Date.now(); t.tickLust(t.cfg());
    assert.ok(t.paused && t.paused.why === 'time' && t.status().paused.left > 100 && /5 min am Stück/.test(t.status().paused.msg), JSON.stringify(t.status().paused));
    t.level.set(0, 1); assert.strictEqual(t.shaped(t.devices.get(0)), 0, 'Pause = Stärke 0');
    await app.post({ act: 'toys_pause_end' }, {}); assert.ok(!t.paused && t.status().paused === null);
    assert.strictEqual(Math.round(t.shaped(t.devices.get(0)) * 100), 100, 'nach der Pause wieder voll');
    app.heart.bpm = 150; app.heart.at = Date.now(); t.session.start = Date.now(); t.cur.set(0, 1); t.tickLust(t.cfg());
    assert.strictEqual(t.paused && t.paused.why, 'heart', 'Puls über Grenze');
    t.paused.until = Date.now() - 1; t.cur.set(0, 0); t.tickLust(t.cfg()); assert.ok(!t.paused, 'Pause läuft ab');
    app.heart.bpm = 0; app.heart.at = 0;
    await app.post({ act: 'toys_cfg', autopause: JSON.stringify({ on: '0' }) }, {});
    t.session.start = Date.now() - 600 * 60000; t.cur.set(0, 1); t.tickLust(t.cfg()); assert.ok(!t.paused, 'aus = keine Pause'); t.session.start = 0; t.cur.set(0, 0);
    // 8.2: Muster-Vorschau (48 Werte, kurze Spitzen sichtbar, alle Muster inkl. eigener)
    const pv = (await app.post({ act: 'toys_pattern_preview' }, {})).previews;
    assert.ok(pv.welle.length === 48 && Math.max(...pv.welle) >= 95 && Math.min(...pv.welle) <= 20, JSON.stringify(pv.welle));
    assert.strictEqual(Math.max(...pv.herz), 100, 'kurze Herzschlag-Spitzen bleiben sichtbar');
    assert.ok(t.allPatterns().every(p => Array.isArray(pv[p.id])), 'jedes Muster hat eine Vorschau');
    // 8.2: Muster nur verschlüsselt teilen (Code + Passwort, optional über den E2E-Chat)
    await app.post({ act: 'toys_cfg', custom: JSON.stringify([{ id: 'abc', name: 'Wellen-Tanz', steps: [0, 50, 100, 50], step_ms: 300 }]) }, {});
    await assert.rejects(app.post({ act: 'toys_pattern_share', i: '0', pass: '123' }, {}), /mindestens 6/);
    let sh = await app.post({ act: 'toys_pattern_share', i: '0', pass: 'geheim-42' }, {});
    assert.ok(/^NXP1\.[A-Za-z0-9_-]+$/.test(sh.code) && !sh.code.includes('Wellen'), 'Name steht nicht lesbar im Code');
    await assert.rejects(app.post({ act: 'toys_pattern_import', code: sh.code, pass: 'falsch-99' }, {}), /Falsches Passwort/);
    await assert.rejects(app.post({ act: 'toys_pattern_import', code: sh.code.slice(0, -4) + 'AAAA', pass: 'geheim-42' }, {}), /Falsches Passwort|beschädigt/);
    await assert.rejects(app.post({ act: 'toys_pattern_import', code: 'hallo', pass: 'geheim-42' }, {}), /kein Muster-Code/);
    let im = await app.post({ act: 'toys_pattern_import', code: sh.code, pass: 'geheim-42' }, {});
    assert.ok(/Wellen-Tanz/.test(im.msg) && t.cfg().custom.length === 2 && t.cfg().custom[1].steps.join() === '0,50,100,50' && t.cfg().custom[1].step_ms === 300);
    const psent = []; const realChat = app.chat; app.chat = { send: async (id, text) => psent.push([id, text]) };
    await assert.rejects(app.post({ act: 'toys_pattern_share', i: '0', pass: 'geheim-42', to: 'bob' }, {}), /VRChat-ID/);
    sh = await app.post({ act: 'toys_pattern_share', i: '0', pass: 'geheim-42', to: 'usr_11111111-2222-3333-4444-555555555555' }, {});
    assert.ok(psent.length === 1 && psent[0][1].includes(sh.code) && !psent[0][1].includes('geheim-42'), 'Passwort geht nie mit');
    app.chat = realChat;
    await app.post({ act: 'toys_cfg', custom: '[]' }, {});
    // 8.2: Latenz-Ausgleich – langsamstes Gerät gibt den Takt vor, Versatz für Fern-Szenen, Stopp immer sofort
    const d0 = t.devices.get(0);
    await app.post({ act: 'toys_dev', name: d0.name, data: JSON.stringify({ lag: 250 }) }, {});
    assert.strictEqual(t.devCfg(d0.name).lag, 250);
    assert.strictEqual(t.syncDelay(t.devCfg(d0.name)), 0, 'langsamstes Gerät wartet nicht');
    assert.strictEqual(t.syncDelay({ lag: 50 }), 200, 'schnelleres Gerät wartet die Differenz');
    await app.post({ act: 'toys_cfg', sync_extra: '100' }, {});
    assert.strictEqual(t.syncDelay(t.devCfg(d0.name)), 100);
    await app.post({ act: 'toys_cfg', sync_extra: '99999' }, {}); assert.strictEqual(t.cfg().sync_extra, 3000, 'Obergrenze 3 s');
    await app.post({ act: 'toys_cfg', sync_extra: '100' }, {});
    t.paused = null; t.consent = 'green'; t.lust.edgeHold = false;
    let n0 = sent.length; t.level.set(0, 0.7); d0.sentKey = ''; d0.rotKey = ''; await t.drive(d0, true);
    assert.strictEqual(sent.length, n0, 'noch nicht gesendet');
    await U.sleep(160); assert.ok(sent.length > n0, 'nach dem Versatz gesendet');
    n0 = sent.length; t.level.set(0, 0); d0.sentKey = 'x'; d0.rotKey = 'x'; await t.drive(d0, true);
    assert.ok(sent.length > n0, 'Stopp geht sofort raus');
    await app.post({ act: 'toys_cfg', sync_extra: '0' }, {}); await app.post({ act: 'toys_dev', name: d0.name, data: JSON.stringify({ lag: 0 }) }, {});
    // Puls & Stimme
    app.heart.push(120, 'test');
    await app.post({ act: 'toys_cfg', heart: JSON.stringify({ lo: 80, hi: 160 }) }, {});
    assert.strictEqual(t.heartLevel(), 0.5);
    await app.post({ act: 'toys_voice', lv: '0.4' }, {}); assert.strictEqual(t.voiceLevel(), 0.4);
    // HUD & Handy
    app.settings.save({ 'vr.overlay_hud_items': 'lust,toy' });
    assert.ok(app.hudState().items.some(i => i.key === 'lust'), 'Lust im HUD');
    app.nsfw.private = true; assert.ok(!app.hudState().items.some(i => i.key === 'lust'), 'nicht im Privat-Modus');
    assert.ok(ALLOWED.includes('toys_consent'));
    delete process.env.NEXUS_OWNER_HASH;
    t.stop(); app.tools.stop();
});

test('4.2: OSC – typrichtig senden & bündeln, mehr OSC-Typen, OSCQuery (mDNS simuliert), SPS/OGB/PCS-Erkennung, OGB/Enabled', async () => {
    const { Osc, oscDecode } = require('../backend/gamelog');
    const { OscQuery, encodeMsg, decodeMsg, T } = require('../backend/oscquery');
    const H = require('../backend/haptics');
    // --- Decoder: double + Typ-Tags (unsichtbar)
    const addr = Buffer.from('/avatar/parameters/X\0\0\0\0'), tags = Buffer.from(',d\0\0'), d = Buffer.alloc(8); d.writeDoubleBE(0.25);
    const dec = oscDecode(Buffer.concat([addr, tags, d]));
    assert.deepStrictEqual(dec, [['/avatar/parameters/X', [0.25]]]); assert.strictEqual(dec[0].tags, 'd');
    // --- typrichtig senden & bündeln
    const o = new Osc(); const sent = []; o.send = async (a, v) => { sent.push([a, v]); };
    o.known = { Hue: 'float', Ears: 'bool', Mode: 'int' };
    await o.sendParam('Hue', 1); assert.deepStrictEqual(sent.pop(), ['/avatar/parameters/Hue', { float: 1 }], 'Float 1.0 bleibt Float');
    await o.sendParam('Ears', 1, 'float'); assert.deepStrictEqual(sent.pop(), ['/avatar/parameters/Ears', true], 'Typ vom Avatar schlägt Vorgabe');
    await o.sendParam('Mode', 2.6); assert.deepStrictEqual(sent.pop(), ['/avatar/parameters/Mode', 3]);
    sent.length = 0;
    o.sendParam('Wag', 0.1); o.sendParam('Wag', 0.2); await o.sendParam('Wag', 0.3);
    assert.deepStrictEqual(sent.map(x => x[1].float), [0.1, 0.3], 'zwischendurch gebündelt, letzter Wert gewinnt');
    assert.ok(o.stats.merged >= 1);
    // --- mDNS kodieren/lesen
    const m = decodeMsg(encodeMsg({ response: true, answers: [{ name: '_oscjson._tcp.local', type: T.PTR, data: 'X._oscjson._tcp.local' }, { name: 'X._oscjson._tcp.local', type: T.SRV, port: 1234, target: 'x.local' }, { name: 'x.local', type: T.A, ip: '127.0.0.1' }] }));
    assert.ok(m.response && m.answers[1].port === 1234 && m.answers[2].ip === '127.0.0.1' && m.answers[0].data === 'X._oscjson._tcp.local');
    // --- OSCQuery: simuliertes mDNS-Netz zwischen „VRChat“ und Nexus
    const bus = new Set();
    const mk = () => { const t = { handlers: new Set(), error: '', start() { bus.add(t); }, stop() { bus.delete(t); }, on(h) { t.handlers.add(h); },
        send(msg) { const buf = encodeMsg(msg); setTimeout(() => { for (const x of bus) if (x !== t) for (const h of x.handlers) h(decodeMsg(buf), { address: '127.0.0.1' }); }, 1); } }; return t; };
    const vr = new OscQuery({ name: 'VRChat-Client-ABC123', transport: mk() });
    vr.treeJson = () => ({ FULL_PATH: '/', CONTENTS: { avatar: { FULL_PATH: '/avatar', CONTENTS: { parameters: { FULL_PATH: '/avatar/parameters', CONTENTS: {
        OGB: { FULL_PATH: '/avatar/parameters/OGB', CONTENTS: { Enabled: { FULL_PATH: '/avatar/parameters/OGB/Enabled', TYPE: 'T', VALUE: [false] } } },
        Ears: { FULL_PATH: '/avatar/parameters/Ears', TYPE: 'i', VALUE: [2] }, Hue: { FULL_PATH: '/avatar/parameters/Hue', TYPE: 'f', VALUE: [0.5] } } } } } } });
    vr.hostInfo = () => ({ NAME: 'VRChat-Client-ABC123', OSC_IP: '127.0.0.1', OSC_PORT: 9123, OSC_TRANSPORT: 'UDP' });
    await vr.advertise(9123);
    const nx = new OscQuery({ transport: mk() });
    const ad = await nx.advertise(45678);
    const hi = await (await fetch('http://127.0.0.1:' + ad.http + '/?HOST_INFO')).json();
    assert.ok(hi.OSC_PORT === 45678 && hi.OSC_TRANSPORT === 'UDP' && /^VRC-Nexus-/.test(hi.NAME));
    const av = await (await fetch('http://127.0.0.1:' + ad.http + '/avatar')).json();
    assert.ok(av.CONTENTS.parameters && av.FULL_PATH === '/avatar', 'Nexus möchte /avatar empfangen');
    nx.discover(); await U.sleep(200);
    assert.ok(nx.vrchat && nx.vrchat.osc_port === 9123, 'VRChat gefunden: Eingangs-Port');
    assert.deepStrictEqual(nx.params, { 'OGB/Enabled': { type: 'bool', value: false }, Ears: { type: 'int', value: 2 }, Hue: { type: 'float', value: 0.5 } });
    // Fragen anderer werden beantwortet
    let answered = null; const probe = mk(); probe.start(); probe.on(msg => { if (msg.response && msg.answers.some(a => /VRC-Nexus/.test(a.data || ''))) answered = msg; });
    probe.send({ questions: [{ name: '_oscjson._tcp.local', type: T.PTR }] }); await U.sleep(50);
    assert.ok(answered && answered.answers.some(a => a.type === T.SRV && a.port === ad.http), 'Nexus antwortet auf mDNS-Fragen');
    vr.stop(); nx.stop();
    // --- SPS / OGB / PCS erkennen
    assert.deepStrictEqual(H.parse('OGB/Socket/Vag/DepthOthers'), { sys: 'sps', kind: 'sockets', id: 'Vag', field: 'DepthOthers', key: 'penothers', meta: false });
    assert.strictEqual(H.parse('OGB/Plug/Dick/FrotOthers').key, 'frotothers');
    assert.strictEqual(H.parse('OGB/Touch/Hand/Others').key, 'touchothers');
    assert.strictEqual(H.parse('OGB/Pen/Old/PenOthersNewTip').sys, 'ogb'); assert.strictEqual(H.parse('OGB/Pen/Old/PenOthersNewTip').key, 'penothers');
    assert.ok(H.parse('OGB/Plug/Dick/LengthMult1').meta);
    assert.strictEqual(H.parse('VFH/Zone/Orf/X/PenOthers').kind, 'sockets');
    const det = H.detect(['OGB/Enabled', 'OGB/Version/11', 'OGB/Plug/Dick/TouchSelf', 'OGB/Socket/Vag/DepthOthers', 'OGB/Socket/Mouth/DepthOthers', 'pcs/output/depth-value', 'pcs/select/pussy', 'pcs/satisfaction/event', 'NX/Consent'], {});
    assert.ok(det.sps.found && det.sps.version === 11 && det.sps.enabled_param);
    assert.deepStrictEqual(det.sps.sockets, ['Vag', 'Mouth']); assert.deepStrictEqual(det.sps.plugs, ['Dick']);
    assert.ok(det.pcs.found && det.pcs.zones.includes('pussy') && det.pcs.events && det.extras.consent);
    assert.ok(H.isNsfw('pcs/output/velocity') && H.isNsfw('OGB/Enabled') && !H.isNsfw('Ears'));
    // --- Spielzeug: neue SPS-Namen + OGB/Enabled
    const { NexusApp } = require('../backend/app');
    const { hashId } = require('../backend/nsfw');
    const OWNER = 'usr_' + 'e'.repeat(8) + '-1111-2222-3333-444444444444';
    process.env.NEXUS_OWNER_HASH = hashId(OWNER);
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-42-')) } });
    app.game.osc.stopListen();
    app.vrc.account = () => ({ vrc_id: OWNER, me: {}, display_name: 'X' });
    grant18(app);
    const t = app.toys, cmds = [], osc = [];
    app.game.osc.send = async (a, v) => { osc.push([a, v]); };
    t.ws = { readyState: 1, send() {} }; t.req = async m => { cmds.push(m); return {}; };
    t.devices.set(0, { index: 0, name: 'Testgerät', motors: [{ index: 0, type: 'Vibrate', steps: 100 }] });
    await app.post({ act: 'toys_cfg', ogb: '1', ogb_min: '0' }, {});
    t.onOsc('/avatar/parameters/OGB/Socket/Vag/DepthOthers', [0.7]); await U.sleep(150);
    assert.strictEqual(cmds.filter(m => m.ScalarCmd).pop().ScalarCmd.Scalars[0].Scalar, 0.7, 'SPS-3-Tiefe steuert');
    t.onOsc('/avatar/parameters/OGB/Plug/Dick/LengthMult1', [0.95]); await U.sleep(150);
    assert.strictEqual(cmds.filter(m => m.ScalarCmd).pop().ScalarCmd.Scalars[0].Scalar, 0.7, 'Maße steuern nichts');
    app.game.osc.known = { 'OGB/Enabled': 'bool' };
    t.idle(); await U.sleep(10);
    assert.ok(osc.some(([a, v]) => a === '/avatar/parameters/OGB/Enabled' && v === true), 'OGB/Enabled eingeschaltet');
    // 9.3: wie OscGoesBrrr – bleibt an, solange der Avatar SPS hat (auch ohne Avatar-Steuerung); aus nur über den Schalter oder ohne Freigabe
    await app.post({ act: 'toys_cfg', ogb: '0' }, {}); t.idle(); await U.sleep(60);
    assert.ok(!osc.some(([a, v]) => a === '/avatar/parameters/OGB/Enabled' && v === false), 'ohne Avatar-Steuerung bleibt OGB/Enabled an');
    await app.post({ act: 'toys_cfg', sps_enable: '0' }, {}); t.idle(); await U.sleep(60);
    assert.ok(osc.some(([a, v]) => a === '/avatar/parameters/OGB/Enabled' && v === false), 'und mit dem Schalter wieder aus');
    await app.post({ act: 'toys_cfg', sps_enable: '1' }, {});
    app.game.osc.known = { 'NX/Lust': 'float' }; t.lust.v = 0.5; t.pcs.lust = -1; t.cur.set(0, 0.5); t.tickLust(t.cfg()); await U.sleep(10);
    assert.ok(osc.some(([a, v]) => a === '/avatar/parameters/NX/Lust' && v && v.float > 0.4), 'Rückkanal NX/Lust');
    app.game.osc.known = { 'OGB/Enabled': 'bool' };
    const chk = await app.post({ act: 'toys_check' }, {});
    assert.ok(chk.check && chk.check.sps.enabled_param);
    const st = await app.post({ act: 'client_oscinfo' }, {});
    assert.ok(st.rate && st.setting === 'auto');
    delete process.env.NEXUS_OWNER_HASH;
    t.stop(); app.tools.stop();
});

test('4.2.1: OSC-Empfang bleibt beim erneuten Anwenden bestehen; Parameter nur vom getragenen Avatar (OSC, OSCQuery, Log, Konto)', async () => {
    const { Osc } = require('../backend/gamelog');
    // --- gleicher Port zweimal: kein Neubinden (unter Windows sonst „belegt“ → Ausweichen auf OSCQuery)
    const o = new Osc();
    const p1 = await o.listen(0, null, '127.0.0.1');
    const sock = o.listener;
    o.listenWant = p1;   // so tun, als wäre p1 der feste Port
    let failed = false;
    const p2 = await o.listen(p1, () => { failed = true; }, '127.0.0.1');
    assert.ok(p1 > 0 && p2 === p1 && o.listener === sock && !failed, 'Socket bleibt, kein Fehler');
    // --- belegter Port: erst nach mehreren Versuchen onFail
    const o2 = new Osc(); const t0 = Date.now();
    const r = await o2.listen(p1, () => { failed = true; }, '127.0.0.1');
    assert.ok(r === 0 && failed && Date.now() - t0 >= 1000 && /belegt/.test(o2.listenError), 'wiederholt, dann onFail');
    // Empfang über receive(): /avatar/change setzt Avatar + Quelle
    const enc = (a, tag, v) => { const pad = b => Buffer.concat([b, Buffer.alloc(4 - (b.length % 4))]); return Buffer.concat([pad(Buffer.from(a)), pad(Buffer.from(',' + tag)), v]); };
    o.stopListen(); o2.stopListen();

    // --- getragener Avatar & Parameterliste
    const { NexusApp } = require('../backend/app');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-421-'));
    const usr = 'usr_' + '1'.repeat(8) + '-2222-3333-4444-555555555555';
    const A = 'avtr_' + 'a'.repeat(8) + '-1111-2222-3333-444444444444', B = 'avtr_' + 'b'.repeat(8) + '-1111-2222-3333-444444444444';
    fs.mkdirSync(path.join(dir, 'OSC', usr, 'Avatars'), { recursive: true });
    const wr = (id, name, ps) => fs.writeFileSync(path.join(dir, 'OSC', usr, 'Avatars', id + '.json'), '﻿' + JSON.stringify({ id, name, parameters: ps.map(([n, ty]) => ({ name: n, input: { address: '/avatar/parameters/' + n, type: ty }, output: { address: '/avatar/parameters/' + n, type: ty } })) }));
    wr(A, 'Fuchs', [['Ears', 'Bool'], ['Hue', 'Float']]);
    wr(B, 'Fiya Full', [['Tail', 'Int']]);
    const old = process.env.NEXUS_VRCHAT_DIR; process.env.NEXUS_VRCHAT_DIR = dir;
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-421u-')) } });
    app.game.osc.stopListen();
    app.vrc.account = () => null;
    let l = await app.post({ act: 'client_params' }, {});
    assert.ok(!l.avatar && l.params.length === 0, 'ohne Hinweis: kein Avatar geraten (nicht einfach die neueste Datei)');
    // Konto (VRChat-API) kennt den Avatar
    app.vrc.account = () => ({ user_id: usr, me: { currentAvatar: A } });
    l = await app.post({ act: 'client_params' }, {});
    assert.ok(l.avatar.id === A && l.avatar.name === 'Fuchs' && l.src === 'api' && l.params.map(p => p.name).join() === 'Ears,Hue' && !l.avatars, 'Konto: nur dieser Avatar');
    // Spiel-Log (Name) schlägt das Konto
    app.game.state.avatar = 'Fiya Full'; app.game.state.running = true;
    l = await app.post({ act: 'client_params' }, {});
    assert.ok(l.avatar.id === B && l.src === 'log' && l.params.map(p => p.name).join() === 'Tail');
    // OSCQuery: Avatar-ID und Werte aus VRChats Baum
    app.oq = { avatarId: A, params: { Ears: { type: 'bool', value: true }, Hue: { type: 'float', value: 0.25 }, Extra: { type: 'int', value: 3 } } };
    app.fromQuery(app.oq.params);
    l = await app.post({ act: 'client_params' }, {});
    assert.ok(l.avatar.id === A && l.src === 'oscquery', 'OSCQuery vor Log');
    assert.deepStrictEqual(l.params.map(p => [p.name, p.value]), [['Ears', true], ['Extra', 3], ['Hue', 0.25]], 'Werte aus OSCQuery, live-Parameter ergänzt');
    const dbg = await app.post({ act: 'client_debug' }, {});
    assert.ok(dbg.params.Ears === true && dbg.avatar === A && dbg.avatar_name === 'Fuchs', 'Debugger zeigt Werte schon vor dem ersten OSC-Paket');
    // OSC /avatar/change gewinnt
    app.game.osc.receive(enc('/avatar/change', 's', Buffer.from(B + '\0\0\0\0'.slice((B.length) % 4))));
    app.game.osc.receive(enc('/avatar/parameters/Tail', 'i', Buffer.from([0, 0, 0, 7])));
    l = await app.post({ act: 'client_params' }, {});
    assert.ok(l.avatar.id === B && l.src === 'osc' && l.live && l.params.find(p => p.name === 'Tail').value === 7, 'OSC: Avatarwechsel + Wert');
    app.fromQuery(app.oq.params);   // veraltete OSCQuery-Antwort überschreibt den frischen Wechsel nicht
    assert.strictEqual(app.game.osc.avatarId, B);
    if (old === undefined) delete process.env.NEXUS_VRCHAT_DIR; else process.env.NEXUS_VRCHAT_DIR = old;
    app.tools.stop(); if (app.toys) app.toys.stop();
});

test('4.2.3: HypeRate über die Weiterleitung – Schlüssel bleibt auf dem Server, ein Kanal je Device-ID, Fehler, Limits', async () => {
    const { WebSocketServer } = require('ws');
    // nachgestelltes HypeRate (Phoenix-Kanäle)
    const wss = new WebSocketServer({ port: 0 });
    const tokens = [], joins = [], leaves = [];
    wss.on('connection', (ws, req) => {
        tokens.push(new URL(req.url, 'http://x').searchParams.get('token'));
        ws.on('message', m => {
            const j = JSON.parse(String(m));
            if (j.event === 'phx_leave') leaves.push(j.topic);
            if (j.event !== 'phx_join') return;
            joins.push(j.topic);
            if (j.topic === 'hr:unknown') return ws.send(JSON.stringify({ topic: j.topic, event: 'phx_reply', payload: { status: 'error' }, ref: j.ref }));
            ws.send(JSON.stringify({ topic: j.topic, event: 'phx_reply', payload: { status: 'ok' }, ref: j.ref }));
            setTimeout(() => ws.send(JSON.stringify({ topic: j.topic, event: 'hr_update', payload: { hr: 88 } })), 30);
        });
    });
    await new Promise(res => wss.on('listening', res));
    // Die Weiterleitung liegt neben der App im Repo; der Windows-Build kopiert nur die App – dann diesen Teil überspringen
    const relayFile = [path.join(__dirname, '..', '..', 'hyperate-relay', 'app.js'), path.join(__dirname, '..', '..', 'apps', 'hyperate-relay', 'app.js')].find(f => fs.existsSync(f));
    if (!relayFile || typeof WebSocket === 'undefined') { wss.close(); console.log('   (HypeRate-Weiterleitung nicht im Build-Ordner – Test übersprungen)'); return; }
    Object.assign(process.env, { HYPERATE_WS: 'ws://127.0.0.1:' + wss.address().port, HYPERATE_API_KEY: 'project-secret-key', RELAY_PER_IP: '3', RELAY_NO_AUTOSTART: '1' });
    delete require.cache[require.resolve(relayFile)];
    const relay = require(relayFile);
    await new Promise(res => relay.server.listen(0, '127.0.0.1', res));
    const RB = 'http://127.0.0.1:' + relay.server.address().port;
    const h = await (await fetch(RB + '/health')).json();
    assert.ok(h.ok && h.service === 'vrc-nexus-hyperate-relay' && !JSON.stringify(h).includes('project-secret'), 'Health ohne Schlüssel');
    assert.strictEqual((await fetch(RB + '/hr/bad id!')).status, 400);
    // App ohne eigenen Schlüssel → Weiterleitung
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => 'enc:' + s, decrypt: s => s.replace(/^enc:/, '') }, host: { userData: os.tmpdir() } });
    app.game.osc.stopListen(); app.game.osc.send = async () => {};
    process.env.NEXUS_HYPERATE_RELAY = RB;
    const seen = [];
    const realFetch = global.fetch;
    global.fetch = (u, o) => { seen.push(String(u)); return realFetch(u, o); };
    const post = (act, d) => app.post(Object.assign({ act }, d || {}), {});
    await post('hr_save', { source: 'hyperate', hyperate_id: 'Ab12cd' });
    for (let i = 0; i < 100 && app.heart.bpm !== 88; i++) { await app.heart.refresh(); await U.sleep(20); }
    assert.strictEqual(app.heart.bpm, 88); assert.strictEqual(app.heart.from, 'hyperate');
    assert.ok(seen.some(u => u === RB + '/hr/Ab12cd') && !seen.some(u => u.includes('token')), 'App spricht nur mit der Weiterleitung, ohne Schlüssel');
    assert.deepStrictEqual([...new Set(tokens)], ['project-secret-key'], 'nur der Server nutzt den Projekt-Schlüssel');
    assert.strictEqual((await post('hr_get')).hyperate_via, 'relay');
    // 4.2.4: alter, nicht funktionierender eigener Schlüssel → automatisch zurück auf die Weiterleitung
    process.env.NEXUS_HYPERATE_WS = 'ws://127.0.0.1:1';
    await post('hr_hyperate_key', { token: 'old-broken-key-123' });
    app.heart.bpm = 0; app.heart.at = 0;
    for (let i = 0; i < 150 && app.heart.bpm !== 88; i++) { await app.heart.refresh(); await U.sleep(20); }
    assert.strictEqual(app.heart.bpm, 88, 'Rückfall auf die Weiterleitung');
    assert.strictEqual((await post('hr_get')).hyperate_via, 'relay');
    await post('hr_hyperate_key', { token: '' }); delete process.env.NEXUS_HYPERATE_WS;
    // zweiter Zuhörer für dieselbe ID → kein zweiter Beitritt; letzter Wert kommt sofort
    const ctl = new AbortController();
    const r2 = await realFetch(RB + '/hr/Ab12cd', { signal: ctl.signal });
    const rd = r2.body.getReader(); let txt = '';
    for (let i = 0; i < 5 && !txt.includes('"hr":88'); i++) txt += new TextDecoder().decode((await rd.read()).value);
    assert.ok(txt.includes('"hr":88')); assert.strictEqual(joins.filter(j => j === 'hr:Ab12cd').length, 1, 'ein Kanal je ID');
    ctl.abort();
    // unbekannte ID → verständliche Meldung
    await post('hr_save', { hyperate_id: 'unknown' });
    for (let i = 0; i < 100 && !/unbekannt/.test(app.heart.error); i++) { await app.heart.refresh(); await U.sleep(20); }
    assert.match(app.heart.error, /Device-ID unbekannt/);
    await post('hr_save', { source: 'off' }); await U.sleep(50);
    // Limit je IP
    const ctls = [1, 2, 3].map(() => new AbortController());
    const rs = await Promise.all(ctls.map(c => realFetch(RB + '/hr/limit1', { signal: c.signal })));
    const over = await realFetch(RB + '/hr/limit1');
    assert.ok(rs.every(r => r.status === 200), 'drei erlaubt');
    assert.strictEqual(over.status, 429);
    ctls.forEach(c => c.abort());
    global.fetch = realFetch;
    app.heart.stop(); app.tools.stop();
    relay.server.closeAllConnections(); relay.server.close(); wss.close();
    for (const k of ['HYPERATE_WS', 'HYPERATE_API_KEY', 'RELAY_PER_IP', 'RELAY_NO_AUTOSTART', 'NEXUS_HYPERATE_RELAY']) delete process.env[k];
});

test('4.3: Panik-Knopf steuert Wallpaper Engine (Profil/Pause/Ton), Entwarnung holt alles zurück', async () => {
    const { NexusApp } = require('../backend/app');
    const { hashId } = require('../backend/nsfw');
    const OWNER = 'usr_' + 'f'.repeat(8) + '-1111-2222-3333-444444444444';
    process.env.NEXUS_OWNER_HASH = hashId(OWNER);
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-43-')) } });
    app.game.osc.stopListen(); app.game.osc.send = async () => {};
    app.vrc.account = () => ({ vrc_id: OWNER, me: {}, display_name: 'X' });
    grant18(app);
    const fake = path.join(os.tmpdir(), 'nx-43-wallpaper64.exe'); fs.writeFileSync(fake, '');
    const calls = [];
    app.nsfw.we().exec = async (exe, args) => { calls.push([path.basename(exe), ...args]); };
    const post = (act, d) => app.post(Object.assign({ act }, d || {}), {});
    await assert.rejects(post('nsfw_cfg', { panic_we_path: 'C:\\evil.bat' }), /wallpaper64/);
    await post('nsfw_cfg', { panic_avatar: '0', panic_chat: '0', panic_toys: '0', panic_private: '1', panic_we: 'profile', panic_we_profile: 'Brav"; rm', panic_we_back: 'Normal', panic_we_path: fake });
    let r = await post('nsfw_panic');
    assert.deepStrictEqual(calls.pop(), ['nx-43-wallpaper64.exe', '-control', 'applyProfile', '-profile', 'Brav; rm'], 'Profil, Anführungszeichen entfernt, ein Argument');
    assert.ok(/Wallpaper-Profil/.test(r.msg) && r.private);
    r = await post('nsfw_allclear');
    assert.deepStrictEqual(calls.pop(), ['nx-43-wallpaper64.exe', '-control', 'applyProfile', '-profile', 'Normal']);
    assert.ok(!r.private && /Entwarnung/.test(r.msg));
    await post('nsfw_cfg', { panic_we: 'pause' }); await post('nsfw_panic'); assert.deepStrictEqual(calls.pop().slice(1), ['-control', 'pause']);
    await post('nsfw_allclear'); assert.deepStrictEqual(calls.pop().slice(1), ['-control', 'play']);
    await post('nsfw_cfg', { panic_we: 'mute' }); await post('nsfw_panic'); assert.deepStrictEqual(calls.pop().slice(1), ['-control', 'mute']);
    // nicht gefunden → Panik läuft trotzdem durch, mit Hinweis
    await post('nsfw_cfg', { panic_we_path: path.join(os.tmpdir(), 'gibtsnicht', 'wallpaper64.exe') });
    r = await post('nsfw_panic');
    assert.ok(r.ok && /Wallpaper Engine nicht gefunden/.test(r.msg));
    await post('nsfw_cfg', { panic_we: 'off' }); const n = calls.length; await post('nsfw_panic'); assert.strictEqual(calls.length, n, 'aus = nichts');
    delete process.env.NEXUS_OWNER_HASH; fs.unlinkSync(fake);
    app.tools.stop(); if (app.toys) app.toys.stop();
});

test('4.4: Plugin-Marktplatz – signierter Katalog, Schlüssel merken, Prüfsumme, Rechte-Dialog, Updates; Server-Adressen zentral', async () => {
    const crypto = require('crypto');
    const { writeZip } = require('../backend/nxp');
    const servers = require('../backend/servers');
    assert.strictEqual(servers.nexus(), 'https://ghostnode-labs.dev', '9.3: Umzug fertig – Start mit der neuen Adresse');
    assert.strictEqual(servers.hyperate(), 'https://hr.ghostnode-labs.dev');
    { const w = await servers.readJson({ status: 503, url: 'https://ghostnode-labs.dev/x', text: async () => '<html><title>Wartungsarbeiten</title>' }, 'x.php', async () => { throw new Error('offline'); });
      assert.ok(/gewartet/.test(w.error), 'Wartungsmodus verständlich melden'); }
    servers._active.nexus = servers.LISTS.nexus.length - 1; servers._active.hyperate = servers.LISTS.hyperate.length - 1;
    // neue Domain zeigt nur die Plesk-Standardseite (nexus.php 404) → alte bleibt
    const okJ = u => ({ status: 200, json: async () => (u.includes('/health') ? { ok: true, service: 'vrc-nexus-hyperate-relay' } : { index: '{}', sig: 'x', key: 'k' }) });
    await servers.check(async u => (u.startsWith('https://ghostnode-labs.dev') ? { status: 200, redirected: true, json: async () => null } : u.includes('hr.ghostnode') ? { status: 0 } : okJ(u)));
    assert.strictEqual(servers.nexus(), 'https://privat.sylvanclub.eu', 'Rückfall auf die alte Adresse');
    assert.strictEqual(servers.hyperate(), 'https://hr.sylvanclub.eu');
    await servers.check(async u => ({ status: 200, json: async () => ({ html: true }) }));
    assert.strictEqual(servers.nexus(), 'https://privat.sylvanclub.eu', 'Antwort ohne Katalog (z. B. Standardseite) zählt nicht');
    await servers.check(async u => okJ(u));
    assert.strictEqual(servers.nexus(), 'https://ghostnode-labs.dev', 'neue Adresse hat Vorrang, sobald sie läuft');
    assert.strictEqual(servers.hyperate(), 'https://hr.ghostnode-labs.dev');
    await servers.check(async () => { throw new Error('offline'); });
    assert.strictEqual(servers.nexus(), 'https://ghostnode-labs.dev', 'offline: Wahl bleibt');
    servers._active.nexus = 1; servers._active.hyperate = 1;
    // nachgestellter Marktplatz
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    const rawPub = publicKey.export({ format: 'der', type: 'spki' }).subarray(12).toString('base64');
    const pkg = writeZip({ 'plugin.json': JSON.stringify({ format: 1, id: 'hello-chat', name: 'Hello Chat', version: '1.1.0', permissions: ['chatbox'] }), 'main.js': 'nexus.on("start",()=>{})' });
    const B = 'https://market.test';
    let entry = { id: 'hello-chat', name: 'Hello Chat', version: '1.1.0', author: 'T', description: 'Hallo', icon: '👋', permissions: ['chatbox'], size: pkg.length,
        sha256: crypto.createHash('sha256').update(pkg).digest('hex'), url: B + '/market.php?dl=hello-chat&v=1.1.0', nexus: '>=4.0.0', downloads: 3 };
    let keyPair = [publicKey, privateKey, rawPub], body = pkg;
    const sign = () => { const index = JSON.stringify({ format: 1, generated: 1, plugins: [entry] }); return { index, sig: crypto.sign(null, Buffer.from(index), keyPair[1]).toString('base64'), key: keyPair[2] }; };
    const fake = async u => u.endsWith('api=index') ? { ok: true, json: async () => sign() } : { ok: true, status: 200, arrayBuffer: async () => body };
    process.env.NEXUS_MARKET_BASE = B;
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-44-')) } });
    app.game.osc.stopListen();
    if (!app.plugins) { const { Plugins } = require('../backend/plugins'); app.plugins = new Plugins(app); }
    const pl = app.plugins; pl.mk().fetch = fake;
    let r = await pl.action('plug_market', {});
    assert.strictEqual(r.items[0].id, 'hello-chat'); assert.ok(r.items[0].fits && !r.items[0].installed);
    assert.strictEqual(db.setting('market_key', ''), rawPub, 'Schlüssel beim ersten Mal gemerkt');
    const chk = await pl.action('plug_market_get', { id: 'hello-chat' });
    assert.ok(chk.token && chk.market && chk.perms.some(p => p.id === 'chatbox'), 'Rechte-Dialog wie bei .nxp');
    // manipuliertes Paket
    body = Buffer.concat([pkg, Buffer.from('x')]);
    await assert.rejects(pl.action('plug_market_get', { id: 'hello-chat' }), /Größe|Prüfsumme/);
    body = Buffer.from(pkg); body[body.length - 30] ^= 1;
    await assert.rejects(pl.action('plug_market_get', { id: 'hello-chat' }), /Prüfsumme/);
    body = pkg;
    // fremde Download-Adresse
    entry.url = 'https://evil.test/x.nxp'; pl.mk().index = null;
    await assert.rejects(pl.action('plug_market_get', { id: 'hello-chat' }), /nicht erlaubt/);
    entry.url = B + '/market.php?dl=hello-chat&v=1.1.0';
    // Signatur kaputt
    const realSign = sign; let broken = true;
    pl.mk().fetch = async u => u.endsWith('api=index') ? { ok: true, json: async () => { const j = realSign(); if (broken) j.index = j.index.replace('Hallo', 'HALLO'); return j; } } : fake(u);
    await assert.rejects(pl.action('plug_market', { refresh: '1' }), /Signatur ungültig/);
    broken = false; pl.mk().fetch = fake;
    // Schlüsselwechsel → abgelehnt, bis „neu lernen“
    const kp2 = crypto.generateKeyPairSync('ed25519');
    keyPair = [kp2.publicKey, kp2.privateKey, kp2.publicKey.export({ format: 'der', type: 'spki' }).subarray(12).toString('base64')];
    await assert.rejects(pl.action('plug_market', { refresh: '1' }), /Signaturschlüssel hat sich geändert/);
    await pl.action('plug_market_relearn', {});
    r = await pl.action('plug_market', { refresh: '1' }); assert.strictEqual(r.items.length, 1);
    // zu neue Mindestversion
    entry.nexus = '>=2099.1.0'; pl.mk().index = null;
    r = await pl.action('plug_market', {}); assert.ok(!r.items[0].fits);
    await assert.rejects(pl.action('plug_market_get', { id: 'hello-chat' }), /braucht VRC Nexus/);
    // Update-Erkennung
    entry.nexus = ''; pl.mk().index = null;
    pl.manifest = id => (id === 'hello-chat' ? { version: '1.0.0' } : null);
    r = await pl.action('plug_market', {}); assert.ok(r.items[0].update && r.updates === 1);
    delete process.env.NEXUS_MARKET_BASE;
    app.tools.stop();
});



test('5.0: Avatar-Presets – speichern (ohne VRChat-eigene/intime/unbekannte), laden typrichtig, Makro „preset“, Export/Import, Grenzen', async () => {
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-50p-')) } });
    app.game.osc.stopListen();
    const sent = []; app.game.osc.sendParam = async (n, v, t) => { sent.push([n, v, t]); };
    const A = 'avtr_' + 'c'.repeat(8) + '-1111-2222-3333-444444444444';
    let params = [];
    app.params.list = () => ({ current: A, avatar: { id: A, name: 'Fuchs' }, live: true, params });
    params = [{ name: 'Outfit', type: 'int', input: true, value: 2 }, { name: 'Hue', type: 'float', input: true, value: 0.25 }, { name: 'Ears', type: 'bool', input: true, value: true },
        { name: 'Unbekannt', type: 'int', input: true, value: null }, { name: 'Viseme', type: 'int', input: true, value: 3, builtin: true }, { name: 'OGB/Enabled', type: 'bool', input: true, value: true },
        { name: 'NurAusgabe', type: 'float', input: false, value: 1 }];
    const post = (act, d) => app.post(Object.assign({ act }, d || {}), {});
    let r = await post('preset_list'); assert.strictEqual(r.savable, 3);
    await assert.rejects(post('preset_save', { name: ' ' }), /Namen/);
    r = await post('preset_save', { name: 'Party' });
    assert.ok(/3 Werte/.test(r.msg) && r.presets[0].name === 'Party');
    assert.deepStrictEqual(Object.keys(app.presets.all()[A][0].values).sort(), ['Ears', 'Hue', 'Outfit']);
    // Avatar ändert Werte → Preset laden sendet nur Abweichungen, mit Typ
    app.game.osc.params = { Outfit: 0, Hue: 0.25, Ears: false };
    r = await post('preset_apply', { name: 'party' });
    assert.deepStrictEqual(sent.sort(), [['Ears', true, 'bool'], ['Outfit', 2, 'int']]);
    // Makro
    sent.length = 0; app.game.osc.params = { Outfit: 1 };
    await app.macros.run('preset Party');
    for (let i = 0; i < 20 && !sent.length; i++) await U.sleep(10);
    assert.ok(sent.some(x => x[0] === 'Outfit' && x[1] === 2), 'Makro-Schritt preset');
    await assert.rejects(post('preset_apply', { name: 'Gibtsnicht' }), /gibt es für diesen Avatar nicht/);
    // gleicher Name überschreibt, Export/Import ohne intime Parameter
    r = await post('preset_save', { name: 'PARTY' }); assert.strictEqual(r.presets.length, 1);
    const ex = await post('preset_export');
    ex.presets[0].values['OGB/Socket/X/DepthOthers'] = { v: 1, t: 'float' }; ex.presets[0].values.Bad = { v: 'x', t: 'float' };
    r = await post('preset_import', { json: JSON.stringify(ex) });
    assert.ok(/1 Preset/.test(r.msg) && r.presets.length === 2);
    assert.ok(!('OGB/Socket/X/DepthOthers' in app.presets.all()[A][1].values) && !('Bad' in app.presets.all()[A][1].values));
    await assert.rejects(post('preset_import', { json: '{kaputt' }), /JSON/);
    r = await post('preset_delete', { id: r.presets[1].id }); assert.strictEqual(r.presets.length, 1);
    // ohne Avatar
    app.params.list = () => ({ current: '', avatar: null, params: [] });
    await assert.rejects(post('preset_save', { name: 'x' }), /Kein getragener Avatar/);
    app.tools.stop();
});

test('5.0: Komfort – Schlafmodus (Status, Chatbox, Spielzeug, Parameter, Wecker), Pausen-Hinweis, Puls-Warnung mit Abklingzeit', async () => {
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-50c-')) } });
    app.game.osc.stopListen(); app.comfort.stop();
    const st = [], chat = [], par = [], alerts = []; let stopped = 0;
    app.tools.setStatus = async (s, d) => { st.push([s, d]); };
    app.game.osc.chatbox = async t => { chat.push(t); }; app.game.osc.sendParam = async (n, v) => { par.push([n, v]); };
    app.tools.alert = (a, b) => alerts.push(a + ' ' + b);
    if (app.toys) app.toys.stopAll = async () => { stopped++; };
    const post = (act, d) => app.post(Object.assign({ act }, d || {}), {});
    await assert.rejects(post('comfort_cfg', { sleep_param: 'bad name!' }), /Parameter/);
    await post('comfort_cfg', { sleep_param: 'Sleep', sleep_status: 'busy', break_on: '1', break_min: '30', hr_on: '1', hr_high: '120', hr_secs: '10', hr_cooldown: '5' });
    let r = await post('comfort_sleep', { on: '1', wake: '60' });
    assert.ok(r.sleeping && /Wecker in 60 min/.test(r.msg));
    assert.deepStrictEqual(st[0], ['busy', 'Schläft 💤']); assert.ok(chat[0].includes('schläft') && app.game.suppressRotator && par[0][0] === 'Sleep' && par[0][1] === true);
    if (app.toys) assert.strictEqual(stopped, 1);
    // Wecker
    await app.comfort.tick(Date.now() + 61 * 60000);
    assert.ok(!app.comfort.sleep && alerts.some(a => /Guten Morgen/.test(a)) && st.pop()[0] === 'active' && par.pop()[1] === false && !app.game.suppressRotator);
    // Pausen-Hinweis nach 30 min Spielzeit
    app.game.state.running = true; const t0 = Date.now();
    await app.comfort.tick(t0); alerts.length = 0;
    await app.comfort.tick(t0 + 29 * 60000); assert.strictEqual(alerts.length, 0);
    await app.comfort.tick(t0 + 31 * 60000); assert.ok(/Pause/.test(alerts[0]));
    await app.comfort.tick(t0 + 32 * 60000); assert.strictEqual(alerts.length, 1, 'nicht sofort wieder');
    // Puls-Warnung erst nach 10 s, dann 5 min Ruhe
    if (app.heart) {
        alerts.length = 0; app.heart.push(130, 'osc');
        await app.comfort.tick(t0 + 40 * 60000); assert.strictEqual(alerts.length, 0);
        app.heart.push(131, 'osc'); await app.comfort.tick(t0 + 40 * 60000 + 11000); assert.ok(/Puls hoch.*131/.test(alerts[0]));
        app.heart.push(132, 'osc'); await app.comfort.tick(t0 + 40 * 60000 + 60000); assert.strictEqual(alerts.length, 1, 'Abklingzeit');
    }
    app.tools.stop();
});

test('5.0: OBS – obs-websocket 5 (Passwort-Challenge), Szenen-Liste, Szene je Welt, Panik-Szene, Textquelle, falsches Passwort', async () => {
    const { WebSocketServer } = require('ws');
    const { sha } = require('../backend/obs');
    const PW = 'geheim', salt = 'c2FsdA==', challenge = 'Y2hhbA==';
    const wss = new WebSocketServer({ port: 0 }); await new Promise(r => wss.on('listening', r));
    const reqs = [];
    wss.on('connection', ws => {
        ws.send(JSON.stringify({ op: 0, d: { obsWebSocketVersion: '5.5.0', rpcVersion: 1, authentication: { salt, challenge } } }));
        ws.on('message', m => { const j = JSON.parse(String(m));
            if (j.op === 1) { if (j.d.authentication !== sha(sha(PW + salt) + challenge)) return ws.close(4009); return ws.send(JSON.stringify({ op: 2, d: { negotiatedRpcVersion: 1 } })); }
            if (j.op === 6) { reqs.push([j.d.requestType, j.d.requestData]);
                const data = j.d.requestType === 'GetSceneList' ? { scenes: [{ sceneName: 'Panik' }, { sceneName: 'Club' }, { sceneName: 'Chill' }] } : {};
                ws.send(JSON.stringify({ op: 7, d: { requestType: j.d.requestType, requestId: j.d.requestId, requestStatus: { result: true, code: 100 }, responseData: data } })); } });
    });
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => 'enc:' + s, decrypt: s => s.replace(/^enc:/, '') }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-50o-')) } });
    app.game.osc.stopListen();
    const post = (act, d) => app.post(Object.assign({ act }, d || {}), {});
    // falsches Passwort
    await post('obs_cfg', { port: String(wss.address().port), password: 'falsch' });
    let r = await post('obs_cfg', { on: '1' }); for (let i = 0; i < 50 && !/Passwort falsch/.test(app.obs.status().error); i++) await U.sleep(20);
    assert.match(app.obs.status().error, /Passwort falsch/);
    assert.ok(db.setting('obs_pw', '').startsWith('enc:'), 'Passwort verschlüsselt');
    await post('obs_cfg', { password: PW });
    for (let i = 0; i < 100 && !app.obs.status().connected; i++) await U.sleep(20);
    r = await post('obs_get');
    assert.ok(r.connected && r.scenes.join() === 'Chill,Club,Panik' && !r.error);
    await post('obs_cfg', { rules: JSON.stringify([{ match: 'club', scene: 'Club' }, { match: '', scene: 'x' }]), panic_scene: 'Panik', text_source: 'NexusText', text_tpl: 'Puls {puls} · {welt}' });
    assert.strictEqual(app.obs.cfg().rules.length, 1);
    reqs.length = 0;
    app.obs.onGameEvent({ kind: 'world_join', world_name: 'The Black Cat Club' }); await U.sleep(80);
    assert.deepStrictEqual(reqs.pop(), ['SetCurrentProgramScene', { sceneName: 'Club' }]);
    app.obs.onGameEvent({ kind: 'world_join', world_name: 'Home' }); await U.sleep(50); assert.strictEqual(reqs.length, 0, 'keine Regel → keine Szene');
    assert.strictEqual(await app.obs.onPanic(), 'OBS-Szene „Panik“');
    reqs.length = 0; await post('obs_text');
    assert.strictEqual(reqs[0][0], 'SetInputSettings'); assert.strictEqual(reqs[0][1].inputName, 'NexusText'); assert.match(reqs[0][1].inputSettings.text, /^Puls /);
    app.nsfw.private = true; reqs.length = 0; await app.obs.updateText(true); assert.strictEqual(reqs.length, 0, 'Privat-Modus sendet nichts'); app.nsfw.private = false;
    await post('obs_cfg', { on: '0' }); assert.ok(!app.obs.status().connected);
    app.obs.stop(); app.tools.stop(); wss.close();
});

test('9.0: ⏳ Instanz-Warteschlange – voll → voll → frei → Einladung; 429-Backoff; Zeitlimit; Abbruch; ungültiger Ort (gemockt)', async () => {
    const { InstQueue } = require('../backend/instqueue');
    const LOC = 'wrld_12345678-1234-1234-1234-123456789abc:4711~hidden(usr_x)~region(eu)';
    const mk = (replies, extra = {}) => {
        let t = 1000000, id = 0; const timers = new Map(), calls = [], notes = [];
        const q = new InstQueue(Object.assign({
            now: () => t, setTimer: (fn, ms) => { timers.set(++id, { fn, at: t + ms }); return id; }, clearTimer: h => timers.delete(h),
            api: async (m, p) => { calls.push(m + ' ' + p); const r = replies.length > 1 ? replies.shift() : replies[0]; if (r instanceof Error) throw r; return r; },
            myLocation: () => '', worldInfo: async () => ({ name: 'Testwelt', thumb: '' }), notify: (a, b, s) => notes.push([a, b, s]),
        }, extra));
        const advance = async sec => { t += sec * 1000; for (const [h, x] of [...timers]) if (x.at <= t) { timers.delete(h); x.fn(); } for (let i = 0; i < 20; i++) await Promise.resolve(); await U.sleep(2); };
        return { q, calls, notes, advance, timers };
    };
    const full = { n_users: 40, capacity: 40 }, free = { userCount: 39, capacity: 40 };
    // voll → voll → frei → Einladung, danach Schluss
    let c = mk([full, full, free, {}]);
    const s0 = await c.q.start({ location: LOC, interval: 10, max_min: 999, sound: '1' });
    assert.ok(s0.active); assert.strictEqual(s0.interval, 30, 'mindestens 30 s'); assert.strictEqual(s0.max_min, 240);
    await c.advance(0); assert.strictEqual(c.q.state().users, 40); assert.strictEqual(c.calls.length, 1);
    await assert.rejects(() => c.q.start({ location: LOC }), /schon eine Warteschlange/);
    await c.advance(29); assert.strictEqual(c.calls.length, 1, 'nicht vor 30 s');
    await c.advance(1); assert.strictEqual(c.calls.length, 2);
    await c.advance(30); assert.strictEqual(c.calls.length, 4, 'frei → Einladung');
    assert.ok(/^GET \/instances\/wrld_/.test(c.calls[2]) && c.calls[3] === 'POST /invite/myself/to/' + LOC);
    assert.ok(!c.q.active() && c.q.state().status === 'done'); assert.strictEqual(c.timers.size, 0);
    assert.strictEqual(c.notes.length, 1); assert.strictEqual(c.notes[0][2], true); assert.ok(/Testwelt/.test(c.notes[0][1]));
    // unbekannte Zahlen → nicht frei
    c = mk([{ capacity: 40 }]); await c.q.start({ location: LOC }); await c.advance(0); assert.ok(c.q.active()); assert.strictEqual(c.calls.length, 1);
    c.q.stop();
    c = mk([{ n_users: 3 }]); await c.q.start({ location: LOC }); await c.advance(0); assert.ok(c.q.active() && c.calls.length === 1, 'ohne Kapazität nie frei');
    c.q.stop();
    // 429 → exponentielles Zurückfahren, danach Erholung
    const e429 = Object.assign(new Error('Zu viele Anfragen – VRChat bremst gerade.'), { status: 429 });
    c = mk([e429, e429, full]);
    await c.q.start({ location: LOC, interval: 45 }); await c.advance(0);
    assert.strictEqual(c.q.state().errors, 1); assert.strictEqual(c.q.state().next_in, 90);
    await c.advance(89); assert.strictEqual(c.calls.length, 1); await c.advance(1); assert.strictEqual(c.calls.length, 2);
    assert.strictEqual(c.q.state().next_in, 180, 'verdoppelt');
    await c.advance(180); assert.strictEqual(c.q.state().errors, 0); assert.strictEqual(c.q.state().next_in, 45, 'zurück zum Takt');
    c.q.stop();
    // anderer Fehler (ohne status) und Obergrenze
    c = mk([new Error('Fehler bei VRChat.')]); await c.q.start({ location: LOC, interval: 300 }); await c.advance(0);
    assert.strictEqual(c.q.state().next_in, 300); await c.advance(300); assert.strictEqual(c.q.state().next_in, 600, 'höchstens 10 min');
    c.q.stop();
    // Zeitlimit
    c = mk([full]); await c.q.start({ location: LOC, max_min: 5 }); await c.advance(0);
    await c.advance(299); assert.ok(c.q.active()); await c.advance(60);
    assert.ok(!c.q.active()); assert.strictEqual(c.q.state().reason, 'timeout'); assert.strictEqual(c.notes.length, 0);
    // Abbruch (Timer weg, nichts mehr abgefragt) und danach neue Warteschlange möglich
    c = mk([full]); await c.q.start({ location: LOC }); await c.advance(0); const n = c.calls.length;
    assert.ok(c.q.stop()); assert.strictEqual(c.timers.size, 0); await c.advance(500); assert.strictEqual(c.calls.length, n);
    assert.strictEqual((await c.q.action('iq_state')).status, 'stopped'); assert.ok((await c.q.action('iq_stop')).msg);
    assert.ok((await c.q.action('iq_start', { location: LOC })).active);
    c.q.stop();
    // Instanz weg (404 / geschlossen) und schon dort
    c = mk([new Error('Nicht gefunden.')]); await c.q.start({ location: LOC }); await c.advance(0); assert.strictEqual(c.q.state().reason, 'gone');
    c = mk([{ n_users: 1, capacity: 40, closedAt: '2026-01-01' }]); await c.q.start({ location: LOC }); await c.advance(0);
    assert.strictEqual(c.q.state().reason, 'gone'); assert.ok(!c.calls.some(x => x.startsWith('POST')));
    c = mk([full], { myLocation: () => LOC }); await assert.rejects(() => c.q.start({ location: LOC }), /schon in dieser Instanz/);
    let here = ''; c = mk([full], { myLocation: () => here }); await c.q.start({ location: LOC }); await c.advance(0); here = LOC; await c.advance(45);
    assert.strictEqual(c.q.state().reason, 'inside');
    // ungültige Orte
    c = mk([full]);
    for (const bad of ['', 'offline', 'traveling:wrld_x', 'wrld_x:1', LOC + ' x', '../../auth/user', 'wrld_12345678-1234-1234-1234-123456789abc:1/../x', 'wrld_12345678-1234-1234-1234-123456789abc:'])
        await assert.rejects(() => c.q.start({ location: bad }), /Ungültige Instanz/, 'abgelehnt: ' + bad);
    assert.strictEqual(c.calls.length, 0);
    await assert.rejects(() => c.q.action('iq_nope', {}), /Unbekannte Aktion/);
    // in der App eingebunden: Route und Prüfung
    const { NexusApp } = require('../backend/app');
    const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-iq-')) }, noTimers: true });
    app.game.osc.stopListen();
    const post = (act, d) => app.post(Object.assign({ act }, d || {}), {});
    assert.strictEqual((await post('iq_state')).status, 'idle');
    await assert.rejects(post('iq_start', { location: 'evil' }), /Ungültige Instanz/);
    app.tools.stop();
});

test('9.0: Avatar je Welt – Regel, Entprellen, Panik/Privat blockt, 18+-Avatar gesperrt, zurück; Merkliste erkennt Updates (gemockt)', async () => {
    const { NexusApp } = require('../backend/app');
    const { WorldAuto } = require('../backend/worldauto');
    const W1 = 'wrld_' + 'a'.repeat(8) + '-1111-2222-3333-444444444444', W2 = 'wrld_' + 'b'.repeat(8) + '-1111-2222-3333-444444444444', W3 = 'wrld_' + 'c'.repeat(8) + '-1111-2222-3333-444444444444';
    const A1 = 'avtr_' + '1'.repeat(8) + '-1111-2222-3333-444444444444', AX = 'avtr_' + '9'.repeat(8) + '-1111-2222-3333-444444444444', HOME = 'avtr_' + '0'.repeat(8) + '-1111-2222-3333-444444444444';
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-wa-')) } });
    app.game.osc.stopListen();
    const acc = { vrc_id: 'usr_x', me: { currentAvatar: HOME }, display_name: 'X' };
    app.vrc.account = () => acc;
    const alerts = []; app.tools.alert = (t, b) => alerts.push(t + '|' + b);
    let t = 1e6; const calls = [], worlds = {}, slept = [];
    const api = async (m, p) => {
        calls.push(m + ' ' + p);
        if (m === 'PUT') { acc.me.currentAvatar = /avtr_[0-9a-f-]+/.exec(p)[0]; return {}; }
        if (p.startsWith('/avatars/')) return { id: p.slice(9), tags: p.includes(AX) ? ['content_sex'] : [] };
        const w = worlds[p.slice(8)]; if (!w) throw new U.UserError('404'); return w;
    };
    const timers = []; const wa = new WorldAuto(app, { now: () => t, call: api, sleep: async ms => { slept.push(ms); }, later: (fn, ms) => { const h = { fn, ms }; timers.push(h); return h; }, unlater: h => { h.dead = true; } });
    const join = id => wa.onGameEvent({ kind: 'world_join', world_id: id });
    const puts = () => calls.filter(c => c.startsWith('PUT')).length;
    wa.setRule({ world: W1, avatar: A1, back: '1' }); wa.setRule({ world: W2, avatar: AX });
    assert.throws(() => wa.setRule({ world: 'evil', avatar: A1 }), /Ungültig/); assert.throws(() => wa.setRule({ world: W1, avatar: 'x' }), /Ungültig/);
    assert.strictEqual(await join(W1), 'aus', 'global aus'); assert.strictEqual(puts(), 0);
    wa.setOn('1');
    assert.strictEqual(await wa.onGameEvent({ kind: 'player_join', world_id: W1 }), ''); assert.strictEqual(puts(), 0, 'nur world_join');
    assert.strictEqual(await join(W1), 'gewechselt'); assert.strictEqual(acc.me.currentAvatar, A1);
    t += 5000; assert.strictEqual(await join(W3), 'zu schnell', 'Entprellen: unter 20 s'); assert.strictEqual(acc.me.currentAvatar, A1);
    assert.strictEqual(wa.pending, W3, 'Wunsch gemerkt'); const tm = timers[timers.length - 1]; assert.ok(tm.ms >= 15000 && tm.ms <= 16000);
    t += 16000; await tm.fn(); await new Promise(r => setImmediate(r)); assert.strictEqual(acc.me.currentAvatar, HOME, 'nach der Sperre nachgeholt (zurück zum vorherigen Avatar)'); assert.strictEqual(wa.pending, '');
    t += 25000; await join(W1); assert.strictEqual(acc.me.currentAvatar, A1);
    t += 5000; await join(W3); assert.strictEqual(wa.pending, W3); const tm2 = timers[timers.length - 1]; t += 1000; await join(W1); assert.strictEqual(wa.pending, '', 'neuer Weltbeitritt ersetzt den Wunsch'); assert.ok(tm2.dead, 'alter Timer gestoppt');
    t += 5000; await join(W3); const tm3 = timers[timers.length - 1]; app.game.state.worldId = W1; t += 16000; await tm3.fn(); await new Promise(r => setImmediate(r)); assert.strictEqual(acc.me.currentAvatar, A1, 'nicht mehr in der Welt → kein Nachholen'); app.game.state.worldId = '';
    t += 25000;
    t += 25000; assert.strictEqual(await join(W3), 'zurück', 'Welt ohne Regel → vorheriger Avatar'); assert.strictEqual(acc.me.currentAvatar, HOME);
    t += 25000; assert.strictEqual(await join(W3), 'keine Regel');
    t += 25000; assert.strictEqual(await join(W1), 'gewechselt'); t += 25000; assert.strictEqual(await join(W1), 'schon getragen', 'kein doppelter Wechsel');
    t += 25000; await join(W3); assert.strictEqual(acc.me.currentAvatar, HOME);
    // 18+-Avatar: NSFW gesperrt → kein Wechsel
    t += 25000; assert.strictEqual(await join(W2), '18+ gesperrt'); assert.strictEqual(acc.me.currentAvatar, HOME);
    // Panik / Privat-Modus gewinnt
    t += 25000; app.nsfw.private = true; assert.strictEqual(await join(W1), 'blockiert'); assert.strictEqual(acc.me.currentAvatar, HOME); app.nsfw.private = false;
    app.nsfw.panicAt = Date.now(); assert.ok(app.nsfw.panicActive()); assert.strictEqual(await join(W1), 'blockiert'); assert.strictEqual(acc.me.currentAvatar, HOME);
    await app.nsfw.allClear(); assert.ok(!app.nsfw.panicActive());
    assert.strictEqual(await join(W1), 'gewechselt', 'nach Entwarnung wieder erlaubt');
    // 18+ freigeschaltet → erlaubt (nicht im Privat-Modus)
    grant18(app); t += 25000; assert.strictEqual(await join(W2), 'gewechselt'); assert.strictEqual(acc.me.currentAvatar, AX);
    // Prüfung scheitert → konservativ nichts tun
    wa.adultMemo.clear(); const okApi = wa.callApi; wa.callApi = async () => { throw new U.UserError('Netz'); }; t += 25000; assert.strictEqual(await join(W1), 'Prüfung fehlgeschlagen'); wa.callApi = okApi;
    // Aktionen & Validierung über die App
    const post = (act, o) => app.post(Object.assign({ act }, o));
    app.worldauto = wa;
    await assert.rejects(() => post('wauto_rule', { world: 'evil', avatar: A1 }), /Ungültig/);
    await assert.rejects(() => post('wauto_watch', { id: 'evil', on: '1' }), /Ungültig/);
    const st = await post('wauto_rule_del', { world: W2 }); assert.strictEqual(st.cfg.rules.length, 1);
    // Merkliste: Basis, keine Änderung, Update erkannt, Hinweis bis „gesehen“
    worlds[W1] = { id: W1, name: 'Testwelt', authorName: 'Fox', updated_at: '2026-01-01T00:00:00Z', version: 3, tags: [] };
    worlds[W3] = { id: W3, name: 'Zweite', authorName: 'Fox', updated_at: '2026-02-01T00:00:00Z', version: 1, tags: [] };
    await post('wauto_watch', { id: W1, on: '1' }); await post('wauto_watch', { id: W3, on: '1' });
    assert.strictEqual(wa.watched().length, 2); assert.ok(app.coll.all().every(x => x.watch && !x.wnew));
    let r = await wa.checkAll(); assert.deepStrictEqual(r, { n: 2, changed: 0 }); assert.strictEqual(alerts.length, 0);
    assert.deepStrictEqual(slept, [2500], 'eine Pause zwischen zwei Anfragen (≥ 2 s)');
    worlds[W1] = Object.assign({}, worlds[W1], { updated_at: '2026-03-01T00:00:00Z', version: 4 });
    r = await wa.checkAll(); assert.deepStrictEqual(r, { n: 2, changed: 1 }); assert.strictEqual(alerts.length, 1); assert.match(alerts[0], /Testwelt/);
    assert.ok(wa.state().new_count === 1 && wa.state().watch.find(x => x.id === W1).wnew);
    r = await wa.checkAll(); assert.strictEqual(r.changed, 0, 'dieselbe Änderung meldet nicht erneut'); assert.strictEqual(alerts.length, 1);
    await post('wauto_seen', { id: W1 }); assert.strictEqual(wa.state().new_count, 0);
    worlds[W3] = Object.assign({}, worlds[W3], { version: 2 }); r = await wa.checkAll(); assert.strictEqual(r.changed, 1, 'nur Version erhöht');
    await app.coll.add(W1, 'chill', undefined, worlds[W1]); assert.ok(app.coll.all().find(x => x.id === W1).watch, 'Markierung bleibt in der Sammlung');
    await post('wauto_watch', { id: W1, on: '0' }); assert.strictEqual(wa.watched().length, 1); assert.ok(app.coll.all().find(x => x.id === W1), 'bleibt in der Sammlung');
    app.tools.stop(); wa.stop();
});

(async () => {
    let ok = 0;
    const only = process.env.NEXUS_TEST_ONLY;   // Entwicklung: nur Tests, deren Name den Text enthält
    for (const [name, fn] of tests) {
        if (only && !name.includes(only)) { ok++; await null; continue; }
        try { await fn(); ok++; console.log('✔', name); }
        catch (e) { console.log('✖', name, '\n  ', e.message); process.exitCode = 1; }
    }
    console.log(ok + '/' + tests.length + ' Tests bestanden');
    process.exit(process.exitCode || 0);
})();

test('NSFW 3.0: Funscript (Vibration/Stroker), Spiele, Aufnahme & Wiedergabe, Profile je Avatar, Welt-Brücke, Musik, Safeword & Zeitlimit', async () => {
    const { NexusApp } = require('../backend/app');
    const { hashId } = require('../backend/nsfw');
    const OWNER = 'usr_' + 'e'.repeat(8) + '-1111-2222-3333-444444444444';
    process.env.NEXUS_OWNER_HASH = hashId(OWNER);
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-n3-')) } });
    app.game.osc.stopListen();
    app.vrc.account = () => ({ vrc_id: OWNER, me: {}, display_name: 'X' });
    grant18(app);
    const t = app.toys, p3 = t.play3, sent = [];
    t.ws = { readyState: 1, send() {} };
    t.req = async m => { sent.push(m); return {}; };
    t.addDevice({ DeviceIndex: 0, DeviceName: 'Vib', DeviceMessageTimingGap: 0, DeviceMessages: { ScalarCmd: [{ StepCount: 20, ActuatorType: 'Vibrate' }], LinearCmd: [{ StepCount: 100 }] } });
    await U.sleep(50);
    const d = t.devices.get(0), post = (act, x) => app.post(Object.assign({ act }, x || {}), {});
    // Funscript
    await assert.rejects(post('toys3_fun_load', { name: 'x', json: '{"actions":[{"at":0,"pos":0}]}' }), /zu wenige/);
    const fs1 = JSON.stringify({ actions: [{ at: 0, pos: 0 }, { at: 250, pos: 100 }, { at: 1250, pos: 0 }, { at: 1500, pos: 0 }] });
    let r = await post('toys3_fun_load', { name: 'Demo', json: fs1 });
    assert.ok(r.fun.loaded && r.fun.name === 'Demo');
    p3.funStart(0, false); const s0 = p3.fun.start;
    assert.strictEqual(p3.funLevel(s0 + 100), 1, 'volle Länge in 0,25 s = 100 %');
    assert.strictEqual(p3.funLevel(s0 + 600), 0.25, '100 in 1 s = 25 %');
    const lin = p3.funLinear(s0 + 100); assert.strictEqual(lin.position, 1); assert.strictEqual(lin.duration, 150);
    assert.strictEqual(p3.funLevel(s0 + 2000), 0, 'ohne Wiederholung endet das Funscript'); assert.strictEqual(p3.fun, null);
    p3.funStart(0, true); assert.strictEqual(p3.funLevel(p3.fun.start + 1600), 1, 'Wiederholung beginnt von vorn');
    p3.funStop();
    // Spiele
    let g = p3.startGame('dice', { rounds: 2 }); assert.strictEqual(g.rounds, 2);
    const lv1 = p3.gameLevel(d, Date.now()); assert.ok(lv1 >= 0.15 && lv1 <= 1 && p3.game.rolls.length === 1);
    p3.game.next = 0; p3.gameLevel(d, Date.now()); p3.game.next = 0; assert.strictEqual(p3.gameLevel(d, Date.now()), 0); assert.strictEqual(p3.game, null, 'nach allen Runden vorbei');
    assert.strictEqual(p3.lastGame.rolls.length, 2);
    p3.startGame('edge', { rounds: 2, ramp: 20 });
    p3.game.start = Date.now() - 20000;
    r = await post('toys3_hold'); assert.match(r.msg, /100 %/); assert.strictEqual(r.game.score, 100);
    await assert.rejects(post('toys3_hold'), /keine Edging-Runde/, 'Pause nach dem Halten');
    p3.game.pauseUntil = 0; t.lust.v = 0.98; assert.strictEqual(p3.gameLevel(d, Date.now()), 0); assert.ok(p3.game.log.pop().lost, 'zu weit → Runde verloren'); t.lust.v = 0;
    await post('toys3_game_stop'); assert.strictEqual(p3.game, null);
    assert.throws(() => p3.startGame('poker'), /Unbekanntes Spiel/);
    // Aufnahme & Wiedergabe
    p3.recStart(); for (let i = 0; i < 20; i++) p3.sample({ Vib: i < 10 ? 0.5 : 1 });
    r = await post('toys3_rec_stop', { name: 'Test' }); assert.strictEqual(r.rec.list.length, 1); assert.strictEqual(r.rec.list[0].secs, 2);
    p3.recStart(); assert.throws(() => p3.recStop(''), /zu kurz/);
    r = await post('toys3_play', { id: r.rec.list[0].id });
    assert.ok(Math.abs(p3.playLevel(d, p3.play.start + 50) - 0.5) < 0.01); assert.strictEqual(p3.playLevel(d, p3.play.start + 1500), 1);
    assert.strictEqual(p3.playLevel(d, p3.play.start + 5000), 0); assert.strictEqual(p3.play, null, 'Wiedergabe endet');
    await post('toys3_rec_delete', { id: p3.recordings()[0].id }); assert.strictEqual(p3.recordings().length, 0);
    // Profile je Avatar
    const AV = 'avtr_' + '1'.repeat(8) + '-2222-3333-4444-555555555555';
    await assert.rejects(post('toys3_profile_save', { avatar: 'kaputt' }), /Kein getragener Avatar/);
    t.saveCfg({ links_on: '1' }); await post('toys3_profile_save', { avatar: AV });
    t.saveCfg({ links_on: '0' }); app.tools.alert = () => {};
    assert.strictEqual(p3.onAvatar(AV), true); assert.strictEqual(t.cfg().links_on, true, 'Profil beim Avatarwechsel geladen');
    assert.strictEqual(p3.onAvatar(AV), false, 'gleicher Avatar → nichts');
    // Welt-Brücke
    assert.strictEqual(t.onWorldEvent({ ts: Date.now() / 1000, detail: 'pulse 0.9 2' }), false, 'ohne Freigabe nichts');
    await post('toys3_cfg', { world_bridge: '1', world_max: '50' });
    assert.strictEqual(t.onWorldEvent({ ts: Date.now() / 1000 - 60, detail: 'pulse 0.9 2' }), false, 'alte Log-Zeilen zählen nicht');
    assert.strictEqual(t.onWorldEvent({ ts: Date.now() / 1000, detail: 'pulse 0.9 2' }), true);
    assert.strictEqual(p3.level(d), 0.5, 'Obergrenze der Welt');
    t.onWorldEvent({ ts: Date.now() / 1000, detail: 'stop' }); assert.strictEqual(p3.level(d), null);
    const ev = new LogParser().feed('2026.11.27 13:00:00 Log        -  [NexusToy] pulse 0.6 3\r');
    assert.strictEqual(ev[0].kind, 'nexus_toy'); assert.strictEqual(ev[0].detail, 'pulse 0.6 3');
    // Musik
    await post('toys3_cfg', { music_on: '1', music_gain: '200' }); await post('toys3_music', { lv: '0.3' });
    assert.ok(Math.abs(p3.level(d) - 0.6) < 1e-9, 'Lautstärke × Verstärkung');
    // stopAll räumt alles ab
    p3.funStart(0, true); await t.stopAll();
    assert.ok(!p3.fun && !p3.game && !p3.play && !p3.world && !p3.musicActive());
    // Fernsteuerung: Safeword und Zeitlimit
    await post('tremote_cfg', { recv_on: '1', limit_min: '5' });
    assert.strictEqual(app.toyremote.cfg().limit_min, 5);
    app.toyremote.recvSince = Date.now() - 6 * 60000; app.toyremote.tick();
    assert.strictEqual(app.toyremote.cfg().recv_on, false, 'Zeitlimit schaltet Empfang aus');
    await post('tremote_cfg', { recv_on: '1' }); const nStop = sent.filter(m => m.StopAllDevices).length;
    r = await post('tremote_safeword'); assert.match(r.msg, /Safeword/);
    assert.strictEqual(app.toyremote.cfg().recv_on, false); assert.ok(sent.filter(m => m.StopAllDevices).length > nStop, 'alles gestoppt');
    app.tools.stop(); app.toyremote.stop && app.toyremote.stop();
});

test('NSFW 3.1: Sammlung – verschlüsselt, Listen/Tags/Bewertung, Vorschläge aus 18+-Tags, Besuche, Privat-Modus, Zufall, Tragen, 18+-Profil, Export/Import', async () => {
    const { NexusApp } = require('../backend/app');
    const { hashId } = require('../backend/nsfw');
    const OWNER = 'usr_' + 'f'.repeat(8) + '-1111-2222-3333-444444444444';
    process.env.NEXUS_OWNER_HASH = hashId(OWNER);
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => 'enc:' + Buffer.from(s).toString('base64'), decrypt: s => Buffer.from(s.slice(4), 'base64').toString() }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-n31-')) } });
    app.game.osc.stopListen();
    app.vrc.account = () => ({ vrc_id: OWNER, me: {}, display_name: 'X' });
    const W1 = 'wrld_' + '1'.repeat(8) + '-2222-3333-4444-555555555555', W2 = 'wrld_' + '2'.repeat(8) + '-2222-3333-4444-555555555555', W3 = 'wrld_' + '3'.repeat(8) + '-2222-3333-4444-555555555555';
    const A1 = 'avtr_' + 'a'.repeat(8) + '-2222-3333-4444-555555555555';
    const calls = [];
    app.tools.call = async (m, p, q, b) => {
        calls.push([m, p, b]);
        if (p.startsWith('/worlds/')) { const id = decodeURIComponent(p.slice(8)); return { id, name: id === W2 ? 'Club After Dark' : id === W3 ? 'Ruhige Wiese' : 'Lounge', authorName: 'Ersteller', thumbnailImageUrl: 'https://img.example/' + id.slice(5, 9) + '.png', tags: id === W3 ? ['system_approved'] : ['content_sex'] }; }
        if (p.startsWith('/avatars/') && m === 'GET') return { id: A1, name: 'Spicy', authorName: 'Ich', thumbnailImageUrl: 'https://img.example/a.png', tags: ['content_adult'] };
        return {};
    };
    const post = (act, x) => app.post(Object.assign({ act }, x || {}), {});
    await assert.rejects(post('nsfwc_list'), /Nicht freigeschaltet/, 'ohne 18+-Freigabe gesperrt');
    grant18(app);
    let r = await post('nsfwc_add', { kind: 'world', id: W1.toUpperCase().replace('WRLD', 'wrld') });
    assert.strictEqual(r.item.name, 'Lounge'); assert.strictEqual(r.item.image, 'https://img.example/1111.png'); assert.strictEqual(r.counts.world, 1);
    const raw = db.setting('nsfw_collection', '');
    assert.ok(raw.startsWith('enc:') && !raw.includes('Lounge'), 'verschlüsselt gespeichert');
    await assert.rejects(post('nsfwc_add', { kind: 'world', id: 'wrld_kaputt' }), /Ungültige Welt-ID/);
    r = await post('nsfwc_update', { kind: 'world', id: W1, tags: '#Club, chill , Club, ung ültig!', rating: '9', note: 'Freitags', list: 'Lieblinge' });
    assert.deepStrictEqual(r.item.tags, ['club', 'chill']); assert.strictEqual(r.item.rating, 5); assert.ok(r.lists.world.includes('Lieblinge'));
    assert.strictEqual((await post('nsfwc_list', { kind: 'world', tag: 'club' })).items.length, 1);
    assert.strictEqual((await post('nsfwc_list', { kind: 'world', q: 'freitag' })).items.length, 1, 'Suche in Notizen');
    assert.strictEqual((await post('nsfwc_list', { kind: 'world', tag: 'nix' })).items.length, 0);
    // Vorschläge: nur Welten/Avatare mit 18+-Inhalts-Tags, Besuche zählen
    await app.nsfwcol.onGameEvent({ kind: 'world_join', world_id: W2, world_name: 'Club After Dark' });
    await app.nsfwcol.onGameEvent({ kind: 'world_join', world_id: W3, world_name: 'Ruhige Wiese' });
    await app.nsfwcol.onGameEvent({ kind: 'world_join', world_id: W1, world_name: 'Lounge' });
    r = await post('nsfwc_list', {});
    assert.deepStrictEqual(r.suggest.map(s => s.id), [W2], 'nur die 18+-Welt wird vorgeschlagen');
    assert.strictEqual(r.items.find(x => x.id === W1).count, 1, 'Besuch gezählt');
    await app.nsfwcol.onAvatar(A1);
    r = await post('nsfwc_list', { kind: 'avatar' }); assert.strictEqual(r.suggest[0].id, A1);
    r = await post('nsfwc_add', { kind: 'avatar', id: A1 }); assert.strictEqual(r.suggest.length, 0, 'übernommen → kein Vorschlag mehr');
    await post('nsfwc_dismiss', { id: W2 }); app.nsfwcol.checked.clear();
    await app.nsfwcol.onGameEvent({ kind: 'world_join', world_id: W2 });
    assert.strictEqual((await post('nsfwc_list', {})).suggest.length, 0, 'abgelehnt bleibt abgelehnt');
    // Privat-Modus verbirgt, bewusst einblenden geht
    app.nsfw.private = true;
    r = await post('nsfwc_list', { kind: 'world' }); assert.ok(r.hidden && !r.items.length);
    await assert.rejects(post('nsfwc_random', { kind: 'world' }), /verborgen/);
    r = await post('nsfwc_reveal', { on: '1', kind: 'world' }); assert.ok(!r.hidden && r.items.length === 1);
    await post('nsfwc_reveal', { on: '0' }); app.nsfw.private = false;
    // Zufall, Tragen, Beitreten
    assert.strictEqual((await post('nsfwc_random', { kind: 'world' })).item.id, W1);
    await assert.rejects(post('nsfwc_random', { kind: 'world', tag: 'nix' }), /Nichts passt/);
    calls.length = 0; await post('nsfwc_wear', { id: A1 });
    assert.deepStrictEqual(calls[0].slice(0, 2), ['PUT', '/avatars/' + A1 + '/select']);
    assert.strictEqual(app.nsfwcol.find('avatar', A1).count, 1);
    // Listen: umbenennen, löschen (Einträge wandern)
    await post('nsfwc_list_op', { kind: 'world', op: 'rename', name: 'Lieblinge', to: 'Top' });
    assert.strictEqual(app.nsfwcol.find('world', W1).list, 'Top');
    await post('nsfwc_list_op', { kind: 'world', op: 'delete', name: 'Top' });
    assert.strictEqual(app.nsfwcol.find('world', W1).list, 'Sammlung');
    await assert.rejects(post('nsfwc_list_op', { kind: 'world', op: 'delete', name: 'Sammlung' }), /letzte Liste/);
    // 18+-Profil: nur markierte Einträge, nur ID/Name/Notiz
    await post('nsfwc_update', { kind: 'avatar', id: A1, profile: '1', note: 'mein Liebling' });
    let sent = null; app.comm.call = async (a, b) => { sent = [a, b]; return { avatars: b.avatars, worlds: b.worlds }; };
    r = await post('nsfwc_profile');
    assert.strictEqual(sent[0], 'profile_items'); assert.deepStrictEqual(sent[1].avatars, [{ id: A1, name: 'Spicy', note: 'mein Liebling' }]); assert.deepStrictEqual(sent[1].worlds, []);
    assert.match(r.msg, /1 Avatare, 0 Welten/);
    // Export/Import
    const ex = await post('nsfwc_export'); assert.strictEqual(ex.items.length, 2); assert.ok(!('count' in ex.items[0]), 'keine Nutzungsdaten im Export');
    await post('nsfwc_remove', { kind: 'world', id: W1 });
    r = await post('nsfwc_import', { json: JSON.stringify(ex) }); assert.match(r.msg, /^1 Einträge/);
    assert.deepStrictEqual(app.nsfwcol.find('world', W1).tags, ['club', 'chill']);
    await assert.rejects(post('nsfwc_import', { json: '{"x":1}' }), /Keine gültige/);
    // neu laden aus der Datenbank
    app.nsfwcol.cache = null; assert.strictEqual(app.nsfwcol.load().items.length, 2);
    app.tools.stop();
});

test('5.2: VRC Nexus Watch – Suche per UDP, Kopplung mit Code (Fehlversuche), Puls von der Uhr, Status, Aktionen, Entfernen', async () => {
    const { NexusApp } = require('../backend/app');
    const { hashId } = require('../backend/nsfw');
    const dgram = require('dgram');
    const OWNER = 'usr_' + '9'.repeat(8) + '-1111-2222-3333-444444444444';
    process.env.NEXUS_OWNER_HASH = hashId(OWNER);
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-w-')) } });
    app.game.osc.stopListen();
    app.vrc.account = () => ({ vrc_id: OWNER, me: {}, display_name: 'Luna' });
    app.tools.alert = () => {};
    app.game.osc.send = async () => {};
    const PORT = 17000 + Math.floor(Math.random() * 800);
    let r = await app.post({ act: 'watch_cfg', on: '1', port: String(PORT) }, {});
    for (let i = 0; i < 50 && !app.watch.server.listening; i++) await U.sleep(10);
    assert.ok(r.cfg.on && /^\d{6}$/.test(r.pin));
    // Suche per UDP
    const found = await new Promise(ok => {
        const s = dgram.createSocket('udp4'); const to = setTimeout(() => { s.close(); ok(null); }, 1500);
        s.on('message', m => { clearTimeout(to); s.close(); ok(JSON.parse(String(m))); });
        s.send('NXW?1', 17873, '127.0.0.1');
    });
    if (found) { assert.strictEqual(found.port, PORT); assert.strictEqual(found.name, 'Luna'); }
    const B = 'http://127.0.0.1:' + PORT;
    const call = nxlClient(B);
    assert.strictEqual((await call('/watch/state')).status, 401, 'ohne Kopplung nichts');
    assert.match((await call('/watch/pair', { pin: '000000' === r.pin ? '111111' : '000000' })).j.error, /Falscher Code/);
    const pin = app.watch.pin;
    let x = await call('/watch/pair', { pin, name: 'Galaxy Watch' });
    assert.ok(x.j.ok && x.j.token.key.length === 32 && !('key' in x.j) && x.j.v === 2, 'Schlüssel per ECDH, nie übertragen'); const tok = x.j.token;
    assert.notStrictEqual(app.watch.pin, pin, 'Code wechselt nach der Kopplung');
    assert.ok(!db.setting('watch_cfg', '').includes('"hash"') && !db.setting('watch_cfg', '').includes('"token"'), 'kein Klartext-Token mehr');
    // 9.4: alte Geräte (Schlüssel im Klartext-Kopf) werden mit klarer Meldung abgewiesen, alte Kopplung ebenso
    let old = await call('/watch/state', undefined, null, { 'X-Nexus-Watch': 'a'.repeat(64) });
    assert.strictEqual(old.status, 426); assert.match(old.j.error, /aktualisieren und neu koppeln/);
    old = await fetch(B + '/watch/pair', { method: 'POST', body: JSON.stringify({ pin: app.watch.pin, name: 'Alt' }) }).then(async q => ({ status: q.status, j: await q.json() }));
    assert.ok(old.status === 400 && /neu koppeln/.test(old.j.error), 'alte Kopplung abgewiesen');
    // 9.4: falscher Schlüssel → nichts; Antwort ist versiegelt (im WLAN nicht lesbar)
    assert.strictEqual((await call('/watch/state', undefined, { id: tok.id, key: require('crypto').randomBytes(32) })).status, 401);
    { const LLc = require('../backend/lanlink'), sg = LLc.signRequest(tok.key, tok.id, 'GET', '/watch/state', null);
      const q = await fetch(B + '/watch/state', { headers: sg.headers }); const txt = await q.text();
      assert.ok(q.headers.get('x-nexus-sealed') === '1' && !txt.includes('Luna') && !txt.includes('players'), 'Antwort verschlüsselt');
      assert.strictEqual((await fetch(B + '/watch/state', { headers: sg.headers })).status, 401, 'Wiederholen geht nicht'); }
    assert.strictEqual(app.heart.cfg().source, 'watch', 'erste Uhr wird Puls-Quelle');
    // 5.2.1: eingestellte Quelle liefert nichts (z. B. HypeRate nicht erreichbar) → Uhr übernimmt automatisch
    app.heart.save({ source: 'hyperate' }); app.heart.error = 'HypeRate nicht erreichbar';
    // Puls
    x = await call('/watch/heart', { bpm: 88 }, tok); assert.ok(x.j.ok);
    assert.strictEqual(x.j.switched, 'hyperate'); assert.strictEqual(app.heart.cfg().source, 'watch'); assert.strictEqual(app.heart.error, '', 'Fehlermeldung weg');
    assert.strictEqual(app.heart.bpm, 88); assert.strictEqual(app.heart.from, 'watch');
    assert.strictEqual((await call('/watch/heart', { bpm: 400 }, tok)).j.ok, false, 'unmögliche Werte nicht übernehmen');
    x = await call('/watch/state', undefined, tok);
    assert.strictEqual(x.j.bpm, 88); assert.strictEqual(x.j.nsfw, false); assert.strictEqual(x.j.toys, null, 'ohne 18+ keine Spielzeug-Daten');
    // Aktionen: 18+ nur mit Freigabe
    x = await call('/watch/action', { a: 'consent', light: 'red' }, tok); assert.strictEqual(x.status, 400); assert.match(x.j.error, /Nicht freigeschaltet/);
    x = await call('/watch/state', undefined, tok); assert.match(x.j.nsfw_reason, /Nexus-Konto|Verified|NSFW/, 'Uhr sagt, warum 🔞 fehlt');
    grant18(app);
    process.env.NEXUS_ACCT_BASE = 'http://127.0.0.1:9';   // Konto-Server nicht erreichbar → NSFW wird lokal aus gemerkt
    x = await call('/watch/action', { a: 'panic' }, tok); assert.ok(x.j.ok && /Panik/.test(x.j.msg)); assert.ok(app.nsfw.private, 'Panik schaltet Privat-Modus ein');
    for (let i = 0; i < 50 && app.nsfw.access().unlocked; i++) await new Promise(r => setTimeout(r, 100));
    assert.strictEqual(app.nsfw.access().unlocked, false, '5.3: Panik von der Uhr schaltet NSFW ganz aus (wie der Knopf im Client)');
    process.env.NEXUS_ACCT_BASE = 'http://127.0.0.1:9';   // weiter nicht erreichbar – der Test fragt nie die echte Webseite (nur Attrappen)
    grant18(app);
    // 8.2: Panik entzieht der Uhr die 18+-Freigabe – erst nach erneutem Übertragen am PC wieder da
    x = await call('/watch/state', undefined, tok); assert.ok(!x.j.nsfw && /Freigabe/.test(x.j.nsfw_reason), '8.2: nach Panik keine Freigabe: ' + x.j.nsfw_reason);
    await app.post({ act: 'watch_dev_adult', id: app.watch.cfg().devices[0].id, on: '1' }, {});
    x = await call('/watch/state', undefined, tok); assert.ok(x.j.nsfw && x.j.private, '🔞-Knöpfe bleiben im Privat-Modus (Panik immer erreichbar)');
    await call('/watch/action', { a: 'allclear' }, tok);
    x = await call('/watch/action', { a: 'private', on: true }, tok); assert.ok(x.j.ok && app.nsfw.private);
    x = await call('/watch/state', undefined, tok); assert.ok(x.j.private && x.j.world === '', 'Privat-Modus: keine Welt auf der Uhr');
    x = await call('/watch/action', { a: 'allclear' }, tok); assert.ok(x.j.ok && !app.nsfw.private);
    x = await call('/watch/action', { a: 'sleep', on: true }, tok); assert.ok(x.j.state.sleeping);
    await call('/watch/action', { a: 'sleep', on: false }, tok);
    assert.strictEqual((await call('/watch/action', { a: 'rm -rf' }, tok)).status, 400);
    // Fehlversuche begrenzt
    for (let i = 0; i < 5; i++) await call('/watch/pair', { pin: 'abcdef' });
    assert.match((await call('/watch/pair', { pin: app.watch.pin })).j.error, /Zu viele/);
    // Entfernen
    r = await app.post({ act: 'watch_remove', id: x.j.state ? app.watch.cfg().devices[0].id : '' }, {});
    assert.strictEqual(r.devices.length, 0);
    assert.strictEqual((await call('/watch/state', undefined, tok)).status, 401, 'entfernte Uhr ist ausgesperrt');
    await app.post({ act: 'watch_cfg', on: '0' }, {});
    assert.ok(!app.watch.server);
    app.tools.stop(); app.heart && app.heart.stop(); delete process.env.NEXUS_ACCT_BASE;
});

test('8.2: Uhr – 18+-Freigabe beim Koppeln (nur wenn der PC frei ist, weg bei Panik/NSFW aus/Entkoppeln), Spielzeug von der Uhr, Schnelltexte, Makros', async () => {
    const { NexusApp } = require('../backend/app');
    const { hashId } = require('../backend/nsfw');
    const { cleanQuick, QUICK } = require('../backend/watch');
    const OWNER = 'usr_' + '7'.repeat(8) + '-1111-2222-3333-444444444444';
    process.env.NEXUS_OWNER_HASH = hashId(OWNER);
    const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-w82-')) } });
    app.game.osc.stopListen(); app.tools.alert = () => {};
    app.vrc.account = () => ({ vrc_id: OWNER, me: {}, display_name: 'Luna' });
    const chat = []; app.game.oscSend = async (kind, input) => { chat.push([kind, input.text]); return 1; };
    const PORT = 18900 + Math.floor(Math.random() * 90), B = 'http://127.0.0.1:' + PORT;
    const call = nxlClient(B);
    try {
        await app.post({ act: 'watch_cfg', on: '1', port: String(PORT) }, {});
        for (let i = 0; i < 50 && !app.watch.server.listening; i++) await U.sleep(10);
        // PC nicht frei → Uhr bekommt keine Freigabe, auch nicht, wenn der PC später frei wird
        let w1 = (await call('/watch/pair', { pin: app.watch.pin, name: 'Uhr 1' })).j;
        assert.strictEqual(w1.adult, false);
        grant18(app);
        let x = await call('/watch/state', undefined, w1.token);
        assert.ok(!x.j.nsfw && x.j.toys === null && x.j.adult === false && /Freigabe fehlt/.test(x.j.nsfw_reason), JSON.stringify(x.j.nsfw_reason));
        x = await call('/watch/action', { a: 'toy_level', level: 50 }, w1.token); assert.ok(x.status === 400 && /Freigabe/.test(x.j.error), '🔞 ohne Freigabe gesperrt');
        x = await call('/watch/action', { a: 'toy_fade' }, w1.token); assert.ok(x.status === 400 && /Freigabe/.test(x.j.error), 'Ausklingen nur mit Freigabe');
        const { PHONE_ACTS } = require('../backend/watch');
        assert.ok(PHONE_ACTS.has('toys_lab_fade_now') && PHONE_ACTS.has('toys_lab_group_stop'), 'Spielzeug-Labor vom Handy erreichbar');
        x = await call('/watch/action', { a: 'toys_stop' }, w1.token); assert.strictEqual(x.status, 200, 'Stopp geht immer');
        x = await call('/watch/action', { a: 'consent', light: 'red' }, w1.token); assert.strictEqual(x.status, 200, 'Ampel Rot geht immer');
        x = await call('/watch/action', { a: 'consent', light: 'green' }, w1.token); assert.strictEqual(x.status, 400);
        // PC frei → Kopplung übernimmt die Freigabe
        const w2 = (await call('/watch/pair', { pin: app.watch.pin, name: 'Uhr 2' })).j;
        assert.strictEqual(w2.adult, true);
        x = await call('/watch/state', undefined, w2.token);
        assert.ok(x.j.nsfw && x.j.adult && x.j.toys && Array.isArray(x.j.toys.patterns) && x.j.toys.patterns.some(p => p.id === 'welle'), 'Musterliste für die Uhr');
        // Spielzeug von der Uhr
        const t = app.toys, sent = [];
        t.ws = { readyState: 1 }; t.req = async m => { sent.push(m); return {}; };
        t.devices.set(0, { index: 0, name: 'Testgerät', motors: [{ index: 0, type: 'Vibrate', steps: 100 }] });
        x = await call('/watch/action', { a: 'toy_level', level: 140 }, w2.token); assert.ok(x.j.ok && /100 %/.test(x.j.msg), 'Stärke begrenzt');
        x = await call('/watch/action', { a: 'toy_level', level: 40 }, w2.token); assert.strictEqual(x.j.state.toys.level, 40);
        x = await call('/watch/action', { a: 'toy_pattern', id: 'welle' }, w2.token); assert.ok(x.j.ok && x.j.state.toys.pattern && x.j.state.toys.pattern.id === 'welle');
        x = await call('/watch/action', { a: 'toy_pattern', id: 'gibtsnicht' }, w2.token); assert.ok(x.status === 400 && /Unbekannt/.test(x.j.error));
        x = await call('/watch/action', { a: 'toy_pattern_stop' }, w2.token); assert.strictEqual(x.j.state.toys.pattern, null);
        x = await call('/watch/action', { a: 'toy_surprise' }, w2.token); assert.ok(x.j.state.toys.pattern && /Überraschung/.test(x.j.state.toys.pattern.name) && !x.j.state.toys.pattern.id, 'Muster bleibt geheim');
        x = await call('/watch/action', { a: 'toys_stop' }, w2.token); assert.strictEqual(x.j.state.toys.pattern, null);
        // Geräte-Schalter „🔞 ausblenden“ bleibt erhalten
        const id2 = app.watch.cfg().devices.find(d => d.name === 'Uhr 2').id;
        await app.post({ act: 'watch_dev_nsfw', id: id2, on: '0' }, {});
        x = await call('/watch/state', undefined, w2.token); assert.ok(!x.j.nsfw && /ausgeblendet/.test(x.j.nsfw_reason));
        await app.post({ act: 'watch_dev_nsfw', id: id2, on: '1' }, {});
        // am PC übertragen / entziehen
        const id1 = app.watch.cfg().devices.find(d => d.name === 'Uhr 1').id;
        let r = await app.post({ act: 'watch_dev_adult', id: id1, on: '1' }, {});
        assert.ok(/übertragen/.test(r.msg) && r.devices.find(d => d.id === id1).adult === true);
        x = await call('/watch/state', undefined, w1.token); assert.ok(x.j.nsfw);
        r = await app.post({ act: 'watch_dev_adult', id: id1, on: '0' }, {}); assert.strictEqual(r.devices.find(d => d.id === id1).adult, false);
        await assert.rejects(app.post({ act: 'watch_dev_adult', id: 'nope', on: '1' }, {}), /nicht gefunden/);
        // Panik am PC (nicht nur über die Uhr) entzieht allen Uhren die Freigabe
        await app.post({ act: 'nsfw_panic' }, {});
        assert.ok(app.watch.cfg().devices.every(d => !d.adult), 'Panik am PC → alle Uhren ohne Freigabe');
        x = await call('/watch/state', undefined, w2.token); assert.ok(!x.j.nsfw && /Panik/.test(x.j.nsfw_reason), x.j.nsfw_reason);
        await app.post({ act: 'nsfw_allclear' }, {});
        await app.post({ act: 'watch_dev_adult', id: id2, on: '1' }, {});
        // PC nicht mehr frei → Übertragen verweigert, bestehende Freigabe erlischt beim nächsten Abruf
        grant18(app, false);
        await assert.rejects(app.post({ act: 'watch_dev_adult', id: id1, on: '1' }, {}), /Erst am PC 18\+ freischalten/);
        await call('/watch/state', undefined, w2.token);
        assert.ok(!app.watch.cfg().devices.find(d => d.id === id2).adult, 'PC-Freigabe weg → Uhr-Freigabe weg');
        grant18(app);
        x = await call('/watch/state', undefined, w2.token); assert.ok(!x.j.nsfw, 'kommt nicht von selbst zurück');
        // vor 8.2 gekoppelte Uhr (ohne Feld) übernimmt einmalig, solange der PC frei ist
        const c = app.watch.cfg(); delete c.devices.find(d => d.id === id1).adult; app.watch.saveCfg({ devices: c.devices });
        x = await call('/watch/state', undefined, w1.token); assert.ok(x.j.nsfw && app.watch.cfg().devices.find(d => d.id === id1).adult > 0);
        // Schnelltexte
        assert.deepStrictEqual(x.j.quick, QUICK);
        x = await call('/watch/action', { a: 'chat', i: 1 }, w1.token); assert.ok(x.j.ok); assert.deepStrictEqual(chat.pop(), ['chatbox', QUICK[1]]);
        assert.strictEqual((await call('/watch/action', { a: 'chat', i: 99 }, w1.token)).status, 400);
        r = await app.post({ act: 'watch_cfg', quick: 'Hi\n\n  Bin da  \n' }, {}); assert.deepStrictEqual(r.quick, ['Hi', 'Bin da']);
        assert.throws(() => cleanQuick(Array(9).fill('x')), /Höchstens 8/);
        assert.strictEqual(cleanQuick(''), null, 'leer = Standard');
        assert.strictEqual(cleanQuick(['a'.repeat(200)])[0].length <= 80, true);
        // Makros & Presets
        app.macros.save('Winken', 'wait 1');
        let ran = ''; app.macros.run = async id => { ran = id; return { steps: 1 }; };
        x = await call('/watch/action', { a: 'shortcuts' }, w1.token);
        assert.ok(x.j.ok && x.j.macros.length === 1 && x.j.macros[0].name === 'Winken' && Array.isArray(x.j.presets));
        x = await call('/watch/action', { a: 'macro', id: x.j.macros[0].id }, w1.token); assert.ok(x.j.ok && /Winken/.test(x.j.msg) && ran);
        assert.strictEqual((await call('/watch/action', { a: 'macro', id: 'mX' }, w1.token)).status, 400);
        // Entkoppeln von der Uhr aus: Gerät weg, Schlüssel ungültig
        x = await call('/watch/action', { a: 'unpair' }, w1.token); assert.ok(x.j.ok);
        assert.ok(!app.watch.cfg().devices.some(d => d.id === id1));
        assert.strictEqual((await call('/watch/state', undefined, w1.token)).status, 401);
    } finally { app.watch.stop(); app.toys && app.toys.stop(); app.tools.stop(); app.heart && app.heart.stop(); delete process.env.NEXUS_OWNER_HASH; }
});

test('5.2.3: Handy ↔ PC über die Uhr-Kopplung (feste Aktionsliste), Themen & Hintergrund der Uhr, Uhr finden', async () => {
    const { NexusApp } = require('../backend/app');
    const { hashId } = require('../backend/nsfw');
    const OWNER = 'usr_' + '8'.repeat(8) + '-1111-2222-3333-444444444444';
    process.env.NEXUS_OWNER_HASH = hashId(OWNER);
    const db = await openDatabase(null), ud = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-w3-'));
    const pc = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: ud } });
    pc.game.osc.stopListen(); pc.vrc.account = () => ({ vrc_id: OWNER, me: {}, display_name: 'Luna' }); pc.tools.alert = () => {};
    const chats = []; pc.game.oscSend = async (kind, input) => { chats.push([kind, input.text]); return 1; };
    const PORT = 17000 + Math.floor(Math.random() * 800);
    let r = await pc.post({ act: 'watch_cfg', on: '1', port: String(PORT) }, {});
    for (let i = 0; i < 50 && !pc.watch.server.listening; i++) await U.sleep(10);
    // Handy-App koppelt sich
    const db2 = await openDatabase(null);
    const mob = new NexusApp({ db: db2, crypt: { encrypt: s => 'e:' + s, decrypt: s => s.replace(/^e:/, '') }, mobile: true, host: { userData: os.tmpdir() } });
    const m = (act, x) => mob.post(Object.assign({ act }, x || {}), {});
    await assert.rejects(m('pclink_pair', { addr: '127.0.0.1:' + PORT, pin: '12' }), /6-stelligen/);
    await assert.rejects(m('pclink_pair', { addr: '127.0.0.1:' + PORT, pin: pc.watch.pin === '999999' ? '111111' : '999999' }), /Falscher Code/);
    r = await m('pclink_pair', { addr: '127.0.0.1:' + PORT, pin: pc.watch.pin });
    assert.ok(r.paired && r.pc === 'Luna' && /verbunden/.test(r.msg));
    assert.ok(db2.setting('pclink', '').includes('"key":"e:') && !db2.setting('pclink', '').includes('"token"'), 'Schlüssel auf dem Handy verschlüsselt');
    assert.strictEqual(pc.watch.cfg().devices[0].kind, 'phone');
    assert.notStrictEqual(pc.heart.cfg().source, 'watch', 'Handy wird keine Puls-Quelle');
    // Chatbox vom Handy
    r = await m('pclink_act', { pc_act: 'client_osc', data: JSON.stringify({ kind: 'chatbox', text: 'Hallo vom Handy' }) });
    assert.deepStrictEqual(chats.pop(), ['chatbox', 'Hallo vom Handy']);
    await assert.rejects(m('pclink_act', { pc_act: 'client_osc', data: JSON.stringify({ kind: 'param', name: 'x', value: 1 }) }), /nur Chatbox/);
    await m('pclink_act', { pc_act: 'client_osc', data: JSON.stringify({ kind: 'input', name: 'Jump', value: '1', pulse: '1' }) });   // 8.0.8: einfache Eingaben
    await assert.rejects(m('pclink_act', { pc_act: 'client_osc', data: JSON.stringify({ kind: 'input', name: 'Exit', value: '1' }) }), /nicht erlaubt/);
    await assert.rejects(m('pclink_act', { pc_act: 'watch_cfg', data: '{}' }), /nicht erlaubt/, 'keine Einstellungen am PC vom Handy');
    await assert.rejects(m('pclink_act', { pc_act: 'tools_config_save', data: '{}' }), /nicht erlaubt/);
    { const pr = await m('pclink_act', { pc_act: 'nsfw_panic' }); assert.ok(pr && !(pr.state && pr.state.access && pr.state.access.unlocked), '9.4: Panik vom Handy geht immer, schaltet am PC nichts frei'); }
    grant18(pc);
    r = await m('pclink_act', { pc_act: 'nsfw_panic' }); assert.ok(pc.nsfw.private && r.state.private && r.state.nsfw);
    await m('pclink_act', { pc_act: 'nsfw_allclear' }); assert.ok(!pc.nsfw.private);
    r = await m('pclink_get', { refresh: '1' }); assert.ok(r.state && r.state.look.theme === 'cyber');
    // Uhr-Endpunkte nur für Uhren, Handy-Endpunkt nur für Handys
    const pin = pc.watch.pin, B = 'http://127.0.0.1:' + PORT;
    const call = nxlClient(B);
    const w = (await call('/watch/pair', { pin, name: 'Uhr' })).j;
    const wr = await call('/watch/act', { act: 'toys_stop' }, w.token);
    assert.strictEqual(wr.status, 400);
    // Themen & Hintergrund
    await assert.rejects(pc.post({ act: 'watch_cfg', theme: 'gibtsnicht' }, {}), /Unbekanntes Thema/);
    await assert.rejects(pc.post({ act: 'watch_cfg', bg: 'image' }, {}), /Erst ein Bild/);
    r = await pc.post({ act: 'watch_cfg', theme: 'neon', bg: 'gradient', bg_dim: '40' }, {});
    assert.strictEqual(r.look.colors.accent, '#FF3DCB'); assert.strictEqual(r.look.bg_dim, 40);
    await assert.rejects(pc.post({ act: 'watch_bg', data: 'data:image/png;base64,' + Buffer.from('kein bild').toString('base64') }, {}), /Keine gültige Bilddatei/);
    const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(64)]);
    r = await pc.post({ act: 'watch_bg', data: 'data:image/png;base64,' + png.toString('base64') }, {});
    assert.ok(r.has_bg && r.look.bg === 'image' && /^[a-f0-9]{16}$/.test(r.look.bg_rev));
    const st = (await call('/watch/state', undefined, w.token, { 'X-Nexus-Watch-Version': '5.2.3' })).j;
    assert.strictEqual(st.look.theme, 'neon'); assert.strictEqual(st.look.bg_rev, r.look.bg_rev);
    const img = Buffer.from((await call('/watch/bg', undefined, w.token)).j.data, 'base64');
    assert.ok(img.equals(png), 'Uhr bekommt das Bild');
    assert.strictEqual((await fetch(B + '/watch/bg')).status, 401, 'Bild nur für gekoppelte Geräte');
    // 5.2.4: Bild aus der Galerie der Uhr hochladen
    const jpg = Buffer.concat([Buffer.from('ffd8ffe000104a464946', 'hex'), Buffer.alloc(200)]);
    let up = (await call('/watch/bg', { data: 'data:image/jpeg;base64,' + jpg.toString('base64') }, w.token)).j;
    assert.ok(up.ok && up.state.look.bg === 'image' && up.state.look.bg_rev !== r.look.bg_rev, 'Uhr setzt eigenes Bild');
    assert.strictEqual((await fetch(B + '/watch/bg', { method: 'POST', body: '{}' })).status, 401);
    // Thema von der Uhr aus ändern
    await call('/watch/action', { a: 'theme', theme: 'amoled' }, w.token);
    assert.strictEqual(pc.watch.cfg().theme, 'amoled');
    // Uhr finden
    await pc.post({ act: 'watch_find', id: w.id }, {});
    const s2 = (await call('/watch/state', undefined, w.token)).j;
    assert.ok(s2.buzz > 0, 'Uhr soll vibrieren');
    const s3 = (await call('/watch/state', undefined, w.token)).j;
    assert.ok(!s3.buzz, 'nur einmal');
    r = await pc.post({ act: 'watch_get' }, {});
    assert.ok(r.devices.find(d => d.kind === 'watch').ver === '5.2.3', 'Version der Uhr sichtbar');
    await pc.post({ act: 'watch_bg_clear' }, {});
    await m('pclink_unpair'); assert.strictEqual((await m('pclink_get')).paired, false);
    await pc.post({ act: 'watch_cfg', on: '0' }, {});
    pc.tools.stop(); mob.tools && mob.tools.stop && mob.tools.stop(); pc.heart && pc.heart.stop();
});

test('6.0: 18+-Anfragen & Consent-Check – VRChat-IDs als Text, Bedingungen als Objekt, nur mit NSFW', async () => {
    const { Community } = require('../backend/community');
    let unlocked = false; const sent = [];
    const fake = { account: { current: () => ({ token: 'tok' }) }, nsfw: { serviceToken: () => '', roles: () => ({ roles: [] }), access: () => ({ unlocked }) } };
    const c = new Community(fake);
    const old = globalThis.fetch;
    globalThis.fetch = async (url, o) => { sent.push({ a: new URL(url).searchParams.get('a'), body: JSON.parse(o.body) }); return { ok: true, status: 200, json: async () => ({ msg: 'ok' }) }; };
    try {
        const vid = 'usr_a1a1a1a1-1111-2222-3333-444444444444';
        await assert.rejects(c.action('comm_req_send', { id: vid }), /NSFW ist nicht freigegeben/, 'ohne NSFW keine Anfragen');
        await c.action('comm_follow', { id: vid, on: '1' });
        assert.strictEqual(sent.pop().body.id, vid, '5.3-Fix: Folgen sendet die VRChat-ID, keine Zahl');
        unlocked = true;
        await c.action('comm_req_send', { id: vid, message: 'Hallo' });
        let s = sent.pop(); assert.strictEqual(s.a, 'req_send'); assert.strictEqual(s.body.id, vid);
        await c.action('comm_req_answer', { id: '7', accept: '1' });
        s = sent.pop(); assert.deepStrictEqual([s.a, s.body.id, s.body.accept], ['req_answer', 7, '1']);
        await c.action('comm_sess_start', { id: vid, terms: JSON.stringify({ light: 'green', safeword: 'Mango', minutes: 30, toys: true }) });
        s = sent.pop(); assert.strictEqual(s.body.id, vid); assert.deepStrictEqual(s.body.terms, { light: 'green', safeword: 'Mango', minutes: 30, toys: true }, 'Bedingungen als Objekt');
        await c.action('comm_sess_end', { id: '3', reason: 'safeword' });
        s = sent.pop(); assert.deepStrictEqual([s.a, s.body.id, s.body.reason], ['sess_end', 3, 'safeword']);
        await c.action('comm_compat', { id: vid }); assert.strictEqual(sent.pop().body.id, vid);
        for (const a of ['comm_req_list', 'comm_req_withdraw', 'comm_sess_answer']) await c.action(a, { id: '1' });
        assert.deepStrictEqual(sent.map(x => x.a), ['req_list', 'req_withdraw', 'sess_answer']);
    } finally { globalThis.fetch = old; }
});

test('6.1: Automatik 2.0 – Puls/Schlaf/Musik/Freunde als Auslöser (nur beim Wechsel), Zeitfenster, Regel per Taste', async () => {
    const { Automation, inWindow } = require('../backend/automation');
    let rules = '[]'; const ran = [];
    const app = { db: { setting: () => rules, setSetting: (k, v) => { rules = v; } }, game: { state: { running: true, worldName: 'Testwelt' } }, tools: {},
        macros: { run: async (script, vars) => { ran.push([script, vars]); return { steps: 1 }; } },
        heart: { active: true, bpm: 80 }, comfort: { sleep: null }, vrc: { friendList: () => fl } };
    let fl = [{ id: 'usr_1', name: 'Mira', state: 'offline' }, { id: 'usr_2', name: 'Kai', state: 'online' }];
    const a = new Automation(app);
    a.save({ name: 'Hoch', trigger: 'heart_high', arg: '120', script: 'chatbox {puls}' });
    a.save({ name: 'Mira da', trigger: 'friend_online', arg: 'mir', script: 'notify hi' });
    a.save({ name: 'Weg', trigger: 'friend_offline', script: 'notify weg' });
    a.save({ name: 'Nacht', trigger: 'sleep_on', script: 'chatbox gn' });
    a.save({ name: 'Song', trigger: 'music_change', script: 'chatbox {musik}' });
    a.save({ name: 'Hype', trigger: 'manual', script: 'chatbox hype', cooldown: 60 });
    assert.throws(() => a.save({ trigger: 'heart_low', arg: '5', script: 'notify x' }), /30 und 230/);
    assert.throws(() => a.save({ trigger: 'manual', script: 'notify x', window: '25:00-1' }), /Zeitfenster/);
    const names = () => ran.splice(0).map(r => r[0]);
    a.music = 'Lied A'; a.poll();
    assert.deepStrictEqual(names(), [], 'erster Blick löst nichts aus');
    app.heart.bpm = 130; fl = [{ id: 'usr_1', name: 'Mira', state: 'active' }, { id: 'usr_2', name: 'Kai', state: 'offline' }]; app.comfort.sleep = { since: 1 }; a.music = 'Lied B';
    a.poll(); await new Promise(r => setImmediate(r));
    assert.deepStrictEqual(names().sort(), ['chatbox gn', 'chatbox {musik}', 'chatbox {puls}', 'notify hi', 'notify weg'].sort(), 'alle Wechsel lösen aus');
    a.poll(); await new Promise(r => setImmediate(r));
    assert.deepStrictEqual(names(), [], 'ohne Wechsel nichts doppelt');
    const r = await a.action('auto_run', { id: 'hype' });
    assert.match(r.msg, /Hype/); assert.deepStrictEqual(names(), ['chatbox hype'], 'per Name (Groß/klein egal) ausgelöst');
    await assert.rejects(a.action('auto_run', { id: 'Hype' }), /Abklingzeit/);
    await assert.rejects(a.action('auto_run', { id: 'gibtsnicht' }), /nicht gefunden/);
    // Zeitfenster
    const at = (h, m) => { const d = new Date(2026, 0, 1, h, m); return d; };
    assert.ok(inWindow('18:00-23:00', at(20, 0)) && !inWindow('18:00-23:00', at(23, 30)), 'Zeitfenster am Abend');
    assert.ok(inWindow('22:00-06:00', at(2, 0)) && !inWindow('22:00-06:00', at(12, 0)), 'über Mitternacht');
    assert.ok(inWindow('', at(3, 0)), 'leer = immer');
    a.save({ id: a.find('Nacht').id, name: 'Nacht', trigger: 'sleep_on', script: 'chatbox gn', window: '00:00-00:01' });
    app.comfort.sleep = null; a.poll(); app.comfort.sleep = { since: 2 }; a.poll(); await new Promise(r => setImmediate(r));
    const nowIn = inWindow('00:00-00:01');
    assert.strictEqual(names().includes('chatbox gn'), nowIn, 'außerhalb des Zeitfensters kein Auslösen');
});

test('6.2: Szenen-Baukasten – prüfen, speichern, Ablauf mit Runden & Steigerung, Pause, Rot/Not-Aus stoppen sofort', async () => {
    const { Scenes } = require('../backend/scenes');
    let store = '[]'; const started = []; let stopped = 0;
    const toys = { app: { db: { setting: () => store, setSetting: (k, v) => { store = v; } }, nsfw: { private: false } }, consent: 'green', ws: {}, devices: new Map([[0, {}]]), pat: null, scene: null,
        session: { due: false }, cfg: () => ({ aftercare: { on: true }, links_on: false }), allPatterns: () => [{ id: 'welle', name: 'Welle' }, { id: 'puls', name: 'Puls' }],
        startPattern(p) { started.push(p); this.pat = { id: p.id, device: 'all' }; return this.pat; }, set: async () => {},
        startScene(i) { this.scene = { name: i.name, start: Date.now(), until: Date.now() + i.minutes * 60000 }; return this.scene; }, async stopAll() { stopped++; this.scene = null; this.pat = null; } };
    const sc = new Scenes(toys);
    assert.throws(() => sc.save({ name: 'x', steps: [] }), /mindestens einen Schritt/);
    assert.throws(() => sc.save({ name: 'x', steps: [{ pause: true, seconds: 10 }] }), /Nur Pausen/);
    assert.throws(() => sc.save({ name: 'x', steps: [{ pattern: 'gibtsnicht' }] }), /unbekanntes Muster/);
    assert.throws(() => sc.save({ name: 'x', rounds: 10, steps: Array(30).fill({ pattern: 'welle', seconds: 600 }) }), /4 Stunden/);
    const { id } = sc.save({ name: 'Abend', rounds: 2, ramp: 20, steps: JSON.stringify([{ pattern: 'welle', strength: 50, speed: 1.3, seconds: 5 }, { pause: true, seconds: 5 }, { pattern: 'puls', strength: 90, seconds: 5 }]) });
    assert.strictEqual(sc.list()[0].total, 30);
    const r = await sc.action('toys_scenes_play', { id });
    assert.deepStrictEqual([r.running.step, r.running.round, r.running.level], [1, 1, 50]);
    assert.ok(toys.scene && toys.scene.built, 'läuft als Szene (Timer, Ende, Aftercare)');
    sc.next(); assert.strictEqual(sc.state().pause, true); assert.strictEqual(toys.pat, null, 'Pause stoppt das Muster');
    sc.next(); sc.next();
    assert.deepStrictEqual([sc.state().round, sc.state().level], [2, 60], 'Runde 2: +20 %');
    sc.next(); sc.next();
    assert.strictEqual(sc.state().level, 100, 'nie über 100 %');
    assert.deepStrictEqual(started.map(p => p.strength), [50, 90, 60, 100]);
    sc.next();
    assert.strictEqual(sc.run, null); assert.strictEqual(toys.scene, null); assert.strictEqual(toys.session.due, true, 'Ende → Aftercare');
    // Rot stoppt beim nächsten Schritt und verhindert den Start
    await sc.action('toys_scenes_play', { id }); toys.consent = 'red'; const n = started.length; sc.next();
    assert.strictEqual(sc.run, null); assert.strictEqual(started.length, n, 'bei Rot kein weiterer Schritt');
    await assert.rejects(sc.action('toys_scenes_play', { id }), /Rot/);
    toys.consent = 'green';
    // Not-Aus/Panik (stopAll leert die Szene) → Zeitgeber startet nichts mehr
    await sc.action('toys_scenes_play', { id }); await toys.stopAll(); const m = started.length; sc.next();
    assert.strictEqual(started.length, m); assert.strictEqual(sc.run, null);
    toys.app.nsfw.private = true; await assert.rejects(sc.action('toys_scenes_play', { id }), /Privat-Modus/); toys.app.nsfw.private = false;
    // NSFW aus (z. B. Panik ohne „Spielzeug stoppen“) → Szene endet beim nächsten Schritt
    await sc.action('toys_scenes_play', { id }); toys.app.nsfw.access = () => ({ unlocked: false }); const k = started.length; sc.next();
    assert.strictEqual(sc.run, null); assert.strictEqual(started.length, k, 'ohne NSFW-Freigabe kein weiterer Schritt'); delete toys.app.nsfw.access;
    sc.stop(); clearTimeout(sc.timer);
    assert.strictEqual((await sc.action('toys_scenes_delete', { id })).scenes.length, 0);
});

test('6.3: Client-Werkzeuge – App-Schlüssel mit Rechten (HTTP + WebSocket), Tastenkürzel, sichere Sicherung, Regeln teilen, Benachrichtigungs-Regeln, Leistung', async () => {
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const notes = [];
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir(), notify: (t, b) => notes.push(t + '|' + b) } });
    app.game.osc.stopListen();
    const ct = app.ctools;
    // App-Schlüssel
    assert.throws(() => ct.createApp('', 'read'), /Namen/);
    assert.throws(() => ct.createApp('x', 'gott'), /Rechte-Stufe/);
    const r = ct.createApp('Overlay', 'read'), key = r.key;
    assert.match(key, /^nxa_[0-9a-f]{40}$/);
    assert.ok(!JSON.stringify(db.setting('api_apps', '')).includes(key), 'nur die Prüfsumme wird gespeichert');
    assert.ok(!('hash' in r.apps[0]), 'Prüfsumme geht nicht an die Oberfläche');
    assert.deepStrictEqual(ct.resolve(key), { scope: 'read', app: 'Overlay' });
    assert.strictEqual(ct.resolve('nxa_' + '0'.repeat(40)), null);
    assert.strictEqual(ct.resolve(app.settings.get('int.api_token')).scope, 'all');
    assert.ok(!ct.allowed('read', 'chatbox') && ct.allowed('chatbox', 'chatbox') && !ct.allowed('chatbox', 'param') && ct.allowed('avatar', 'param') && !ct.allowed('avatar', 'macro') && ct.allowed('all', 'macro'));
    // über HTTP
    app.settings.save({ 'int.api': true, 'int.api_port': 17994 }); app.tools.api.apply(); await U.sleep(100);
    const post = (k, body) => fetch('http://127.0.0.1:17994/api/action', { method: 'POST', headers: { 'x-nexus-token': k, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async x => ({ status: x.status, d: await x.json() }));
    assert.strictEqual((await fetch('http://127.0.0.1:17994/api/state', { headers: { 'x-nexus-token': key } })).status, 200, 'lesen erlaubt');
    const den = await post(key, { action: 'chatbox', text: 'hi' });
    assert.ok(den.status >= 400 && /darf „chatbox“ nicht/.test(den.d.error), 'Chatbox mit Lese-Schlüssel verboten: ' + JSON.stringify(den));
    ct.setScope(r.apps[0].id, 'chatbox');
    assert.notStrictEqual((await post(key, { action: 'macro', id: 'x' })).d.error, undefined, 'Makro bleibt verboten');
    assert.match((await post(key, { action: 'macro', id: 'x' })).d.error, /darf „macro“ nicht/);
    // über WebSocket
    const ws = new WebSocket('ws://127.0.0.1:17994/ws'); const msgs = [];
    await new Promise(ok => { ws.onopen = ok; ws.onmessage = e => msgs.push(JSON.parse(e.data)); });
    const wait = async id => { for (let i = 0; i < 60; i++) { const m = msgs.find(x => x.id === id); if (m) return m; await U.sleep(50); } throw new Error('keine Antwort'); };
    ws.send(JSON.stringify({ id: 1, op: 'auth', token: key }));
    assert.strictEqual((await wait(1)).result.scope, 'chatbox');
    ws.send(JSON.stringify({ id: 2, op: 'action', action: 'param', params: { name: 'X', value: 1 } }));
    assert.match((await wait(2)).error, /darf „param“ nicht/);
    ct.revokeApp(r.apps[0].id);
    assert.strictEqual(ct.resolve(key), null, 'gesperrt');
    ws.close(); app.settings.save({ 'int.api': false }); app.tools.api.apply();
    // Tastenkürzel
    assert.throws(() => app.settings.save({ 'keys.panic': 'P' }), /ungültig/);
    app.settings.save({ 'keys.sleep': 'Ctrl+Alt+S', 'keys.rotator': '' });
    assert.deepStrictEqual(ct.hotkeys().map(h => [h.key, h.accel]), [['keys.sleep', 'Ctrl+Alt+S']]);
    const hk = await ct.hotkey('keys.sleep'); assert.ok(hk.value === true && app.comfort.sleep, 'Tastenkürzel schaltet Schlafmodus');
    await ct.hotkey('keys.sleep');
    // Sicherung: keine Schlüssel, Adressen, Webhooks – weder raus noch rein
    const ex = ct.exportSettings();
    assert.ok(ex.settings['keys.sleep'] === 'Ctrl+Alt+S' && !('int.api_token' in ex.settings) && !('adv.api_base' in ex.settings) && !('int.webhook' in ex.settings));
    const im = ct.importSettings(JSON.stringify({ settings: { 'keys.sleep': 'Ctrl+Alt+Q', 'adv.api_base': 'https://boese.example', 'int.webhook': 'https://discord.com/api/webhooks/1/x', 'int.api_token': 'x', 'gibtsnicht': 1 } }));
    assert.strictEqual(im.imported, 1); assert.strictEqual(im.skipped, 4);
    assert.ok(app.settings.get('keys.sleep') === 'Ctrl+Alt+Q' && app.settings.get('adv.api_base') !== 'https://boese.example');
    assert.throws(() => ct.importSettings('kaputt'), /gültige/);
    // Regeln teilen
    app.auto.save({ name: 'Hallo', trigger: 'world_join', script: 'chatbox hi' });
    const exp = await app.auto.action('auto_export', {});
    assert.strictEqual(exp.rules.length, 1); assert.ok(!('id' in exp.rules[0]));
    const imp = await app.auto.action('auto_import', { data: JSON.stringify(exp) });
    assert.strictEqual(app.auto.rules().length, 2); assert.strictEqual(app.auto.rules()[1].on, false, 'importierte Regeln starten aus'); assert.match(imp.msg, /1 Regel/);
    await assert.rejects(app.auto.action('auto_import', { data: '{}' }), /keine Regeln/);
    // Benachrichtigungs-Regeln
    app.settings.save({ 'notify.desktop': true, 'notify.quiet_from': '00:00', 'notify.quiet_to': '23:59', 'notify.vip': 'Mira', 'notify.mute': 'Spam' });
    app.tools.alert('Kai ist online', ''); app.tools.alert('Mira ist online', ''); app.settings.save({ 'notify.quiet_from': '' }); app.tools.alert('Spam-Bot', 'hi');
    assert.deepStrictEqual(notes.filter(n => /online|Spam/.test(n)), ['Mira ist online|'], 'Nicht-stören: nur VIP; stumm: nie');
    // Leistung
    ct.perf(); const p = ct.perf();
    assert.ok(p.mem_mb > 0 && p.uptime_s >= 0 && 'cpu' in p && 'lag_ms' in p);
    ct.stop(); app.tools.stop();
});

test('6.4: Mehrfach-Aktion, Welt-Taste, Mini-Modus-Daten', async () => {
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir() } });
    app.game.osc.stopListen();
    // Mehrfach-Aktion: Schritte nacheinander, Pause, keine Verschachtelung
    const r = await app.tools.apiAction('multi', { steps: [{ action: 'sleep' }, { action: 'sleep', wait: 0.05 }] });
    assert.strictEqual(r.steps, 2); assert.ok(!app.comfort.sleep, 'zweimal umgeschaltet = wieder aus');
    await assert.rejects(app.tools.apiAction('multi', { steps: [{ action: 'multi' }] }), /Ungültiger Schritt/);
    await assert.rejects(app.tools.apiAction('multi', { steps: [] }), /Keine Schritte/);
    await assert.rejects(app.tools.apiAction('multi', { steps: Array(21).fill({ action: 'sleep' }) }), /20 Schritte/);
    assert.ok(!app.ctools.allowed('avatar', 'multi') && !app.ctools.allowed('avatar', 'worldkey'), 'nur der Hauptschlüssel / „alles“');
    // Welt-Taste
    const ran = []; app.macros.run = async s => { ran.push(s); return { steps: 1 }; };
    app.game.state.worldName = 'The Black Cat Club';
    await app.tools.apiAction('worldkey', { map: 'club = Club-Gruß\n* = Standard' });
    app.game.state.worldName = 'Home Sweet Home';
    await app.tools.apiAction('worldkey', { map: 'club = Club-Gruß; * = Standard' });
    assert.deepStrictEqual(ran, ['Club-Gruß', 'Standard']);
    await assert.rejects(app.tools.apiAction('worldkey', { map: 'club = X' }), /Keine Regel/);
    // Mini-Modus
    const m = app.ctools.miniState();
    assert.ok('world' in m && 'bpm' in m && 'friends' in m && m.nsfw === false);
    await assert.rejects(app.ctools.action('ctools_mini', {}), /nur in der Windows-App/);
    app.tools.stop();
});

test('6.5: Uhr – Meldungen mit Antwort-Knöpfen, nur mit gekoppelter Uhr, nicht im Privat-Modus; Freunde fürs Zifferblatt', async () => {
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir() } });
    app.game.osc.stopListen();
    const w = app.watch; assert.ok(w, 'Watch-Modul da');
    app.settings.save({ 'notify.desktop': false });
    app.tools.alert('🟢 Mira ist online', 'in Testwelt', '', { uid: 'usr_aaaaaaaa-1111-2222-3333-444444444444', loc: 'wrld_bbbbbbbb-1111-2222-3333-444444444444:123~region(eu)' });
    assert.strictEqual((w.notes || []).length, 0, 'ohne gekoppelte Uhr nichts merken');
    db.setSetting('watch_cfg', JSON.stringify({ on: true, devices: [{ id: 'd1', name: 'Uhr', hash: 'x' }] }));
    app.tools.alert('🟢 Mira ist online', 'in Testwelt', '', { uid: 'usr_aaaaaaaa-1111-2222-3333-444444444444', loc: 'wrld_bbbbbbbb-1111-2222-3333-444444444444:123~region(eu)' });
    app.tools.alert('📷 Screenshot', 'bild.png');
    const st = w.state();
    assert.strictEqual(st.notes.length, 2);
    assert.deepStrictEqual(st.notes[0].replies.map(r => r[0]), ['join', 'request', 'ok'], 'Freund: Hin / Einladen lassen / 👍');
    assert.deepStrictEqual(st.notes[1].replies.map(r => r[0]), ['ok']);
    assert.ok(!('uid' in st.notes[0]) && !('loc' in st.notes[0]), 'IDs und Instanz bleiben am PC');
    assert.ok(typeof st.friends === 'number');
    await assert.rejects(w.noteReply(st.notes[1].id, 'join'), /Unbekannte Antwort/);
    assert.strictEqual((await w.noteReply(st.notes[1].id, 'ok')).msg, '👍');
    assert.strictEqual(w.state().notes.length, 1, 'beantwortete Meldung verschwindet');
    app.nsfw.private = true; assert.strictEqual(w.state().notes.length, 0, 'Privat-Modus: keine Meldungen'); app.nsfw.private = false;
    app.tools.stop(); if (w.stop) w.stop();
});

test('6.7: Grenzen & Sicherheit – Grenzen-Profil, Safeword über alle Wege, Privat-Modus 2.0, verschlüsseltes Protokoll, Geräte-Profile, Fantasien', async () => {
    const { NsfwSafe } = require('../backend/nsfwsafe');
    let store = {}, nsfwCfg = {}, toysCfg = { dev: { A: { max: 50 } }, links: {}, consent: { chat: true } }, chats = [], stopped = 0, consent = 'green';
    const app = {
        db: { setting: (k, d) => (k in store ? store[k] : d), setSetting: (k, v) => { store[k] = v; } },
        nsfw: { private: false, need() {}, access: () => ({ unlocked: true }), saveCfg: c => Object.assign(nsfwCfg, c) },
        toys: { scene: { name: 'x' }, scenes: { stop() {} }, async stopAll() { stopped++; }, async setConsent(l) { consent = l; }, cfg: () => toysCfg, saveCfg: c => { toysCfg = Object.assign({}, toysCfg, Object.fromEntries(Object.entries(c).map(([k, v]) => [k, typeof v === 'string' && v.startsWith('{') ? JSON.parse(v) : v]))); } },
        game: { osc: { chatbox: async t => { chats.push(t); } } }, tools: { host: {} },
    };
    const crypt = { encrypt: s => 'enc:' + Buffer.from(s).toString('base64'), decrypt: s => Buffer.from(s.slice(4), 'base64').toString() };
    const s = new NsfwSafe(app, crypt);
    // Grenzen
    const lim = await s.action('nsfwx_limits_save', { list: JSON.stringify([{ cat: 'Berührung', label: 'Kuscheln', level: 'yes' }, { cat: 'Tabus', label: 'Blut', level: 'no', note: 'nie' }, { cat: 'Quatsch', label: 'Neues', level: 'maybe' }, { label: '' }]) });
    assert.strictEqual(lim.limits.length, 3); assert.strictEqual(lim.limits[2].cat, 'Allgemein', 'unbekannte Kategorie → Allgemein');
    assert.deepStrictEqual([nsfwCfg.yes, nsfwCfg.no, nsfwCfg.maybe], ['Kuscheln', 'Blut', 'Neues'], 'Grenzen-Karte mit gefüllt');
    assert.match((await s.action('nsfwx_limits_text', {})).text, /Tabus:\n  🔴 Blut – nie/);
    assert.ok(store.nsfw_safe.startsWith('enc:') && !store.nsfw_safe.includes('Kuscheln'), 'verschlüsselt gespeichert');
    // Safeword
    await assert.rejects(s.action('nsfwx_cfg', { part: 'safeword', word: 'ab' }), /mindestens 3/);
    await s.action('nsfwx_cfg', { part: 'safeword', word: 'Mango', param: 'NX/Safeword', param_value: '1', toys: '1', consent_red: '1', scenes: '1', chat: '1' });
    assert.strictEqual(s.onSpeech('hallo wie geht es'), false);
    assert.strictEqual(s.onSpeech('Mango! bitte stopp'), true, 'Wort in der Spracheingabe');
    await new Promise(r => setTimeout(r, 20));
    assert.ok(stopped === 1 && consent === 'red' && app.toys.scene === null && chats.some(c => /SAFEWORD/.test(c)));
    s.onOsc('/avatar/parameters/NX/Safeword', [true]); await new Promise(r => setTimeout(r, 20));
    assert.strictEqual(stopped, 1, 'doppelte Auslöser innerhalb 3 s zusammengefasst');
    s.lastSw = 0; s.onOsc('/avatar/parameters/NX/Safeword', [true]); await new Promise(r => setTimeout(r, 20));
    assert.strictEqual(stopped, 2, 'Geste löst aus');
    s.lastSw = 0; app.nsfw.access = () => ({ unlocked: false });
    assert.strictEqual(s.onSpeech('Mango'), false, 'ohne Freigabe kein Safeword per Sprache'); app.nsfw.access = () => ({ unlocked: true });
    // Privat-Modus 2.0
    await s.action('nsfwx_cfg', { part: 'private2', hide_ui: '1', mute_notes: '1', persist: '1', auto_off_min: '0' });
    await s.action('nsfwx_private', { on: '1' });
    assert.ok(app.nsfw.private && store.nsfw_private_persist === '1');
    app.nsfw.private = false; s.restorePrivate(); assert.ok(app.nsfw.private, 'übersteht Neustart');
    await s.action('nsfwx_private', { on: '0' }); assert.ok(!app.nsfw.private && store.nsfw_private_persist === '');
    // Protokoll mit Auto-Löschen
    const lg = await s.action('nsfwx_log', {});
    assert.ok(lg.items.some(i => i.kind === 'safeword') && lg.items.some(i => i.kind === 'privat'));
    s.load().log.unshift({ t: Date.now() - 40 * 86400000, kind: 'alt', text: 'x' });
    assert.ok(!(await s.action('nsfwx_log', {})).items.some(i => i.kind === 'alt'), 'älter als 30 Tage gelöscht');
    // Geräte-Profile
    await s.action('nsfwx_dev_save', { name: 'Solo' });
    toysCfg = Object.assign({}, toysCfg, { dev: { A: { max: 90 } } });
    await s.action('nsfwx_dev_load', { name: 'Solo' });
    assert.strictEqual(toysCfg.dev.A.max, 50, 'Profil zurückgeladen');
    // Fantasien
    await assert.rejects(s.action('nsfwx_fantasy_save', { title: 'X', roles: JSON.stringify([{ name: 'A' }]) }), /zwei Rollen/);
    const f = (await s.action('nsfwx_fantasy_save', { title: 'Onsen-Abend', place: 'Onsen', roles: JSON.stringify([{ name: 'Gast', desc: 'neugierig' }, { name: 'Wirtin' }]), safeword: 'Mango' })).saved;
    assert.match((await s.action('nsfwx_fantasy_text', { id: f.id })).text, /🎭 Onsen-Abend\n📍 Onsen\n👤 Gast: neugierig\n👤 Wirtin\n🛑 Safeword: Mango/);
});

test('7.0: Clubs & Events – App reicht an nexusclubs.php durch (JSON aus „data“, Token nicht überschreibbar, nur bekannte Aktionen)', async () => {
    const { Community } = require('../backend/community');
    const sent = [];
    const fake = { account: { current: () => ({ token: 'tok' }) }, nsfw: { serviceToken: () => '', roles: () => ({ roles: [] }), access: () => ({ unlocked: false }) } };
    const c = new Community(fake);
    const old = globalThis.fetch;
    globalThis.fetch = async (url, o) => { const u = new URL(url); sent.push({ path: u.pathname, a: u.searchParams.get('a'), body: JSON.parse(o.body) }); return { ok: true, status: 200, json: async () => ({ msg: 'ok', items: [] }) }; };
    try {
        const d = await c.club('rsvp', { data: JSON.stringify({ id: 5, status: 'going', token: 'fremd', key: 'NXK1-x' }) });
        let s = sent.pop();
        assert.strictEqual(s.path, '/nexusclubs.php'); assert.strictEqual(s.a, 'rsvp');
        assert.deepStrictEqual(s.body, { id: 5, status: 'going', token: 'tok', key: '' }, 'eigenes Token gewinnt, fremder Schlüssel fliegt raus');
        assert.ok(d._site, 'Webseiten-Adresse für iCal-Links');
        await c.club('join', { data: JSON.stringify({ club: 'mein-club', answers: ['Musik'] }) });
        assert.deepStrictEqual(sent.pop().body.answers, ['Musik']);
        await c.club('list', { data: 'kaputt' }); assert.deepStrictEqual(sent.pop().body, { token: 'tok', key: '' }, 'kaputtes JSON = leere Anfrage');
        await assert.rejects(c.club('media', { data: '{}' }), /Unbekannte Aktion/);
        for (const a of ['ticket_new', 'queue_decide', 'partner_request', 'invite_new', 'stats', 'appeal']) { await c.club(a, { data: '{"club":"x"}' }); assert.strictEqual(sent.pop().path, '/nexusclubs.php', '7.2: ' + a + ' durchgereicht'); }
        await assert.rejects(c.club('../nexuscomm', { data: '{}' }), /Unbekannte Aktion/);
        // 7.2.2: Steckbriefe gehen an nexuswiki.php, eigene Aktionsliste
        await c.wiki('review', { data: JSON.stringify({ kind: 'world', id: 'wrld_x', stars: 4, token: 'fremd' }) });
        s = sent.pop(); assert.strictEqual(s.path, '/nexuswiki.php'); assert.strictEqual(s.a, 'review'); assert.strictEqual(s.body.token, 'tok'); assert.strictEqual(s.body.stars, 4);
        await assert.rejects(c.wiki('rsvp', { data: '{}' }), /Unbekannte Aktion/, 'Club-Aktionen nicht über das Wiki');
        await assert.rejects(c.club('review', { data: '{}' }), /Unbekannte Aktion/, 'Wiki-Aktionen nicht über Clubs');
        globalThis.fetch = async () => ({ ok: false, status: 400, json: async () => ({ error: 'Club nicht gefunden.' }) });
        await assert.rejects(c.club('view', { data: '{"club":"x"}' }), /Club nicht gefunden/);
    } finally { globalThis.fetch = old; }
});

test('7.0.1: Android-Widgets – Zusammenfassung mit Events, Jubiläen, Benachrichtigungen und PC-Puls (kurz, ohne Welt im Privat-Modus)', () => {
    const { Home } = require('../backend/home');
    const now = Math.floor(Date.now() / 1000);
    let pcState = { bpm: 77, world: 'Club Nachtfalter', players: 9, running: true, private: false, t: Date.now() };
    const app = { game: { state: {} }, mobile: true,
        vrc: { account: () => ({ display_name: 'Me', me: { status: 'active' } }), friendList: () => [], feed: () => [],
            calendarList: () => [{ id: 1, title: 'Vorbei', starts: now - 7200, ends: now - 3600 }, { id: 2, title: 'Später', group_name: 'B', starts: now + 7200, ends: now + 9000 }, { id: 3, title: 'Gleich', group_name: 'A', starts: now + 600, ends: now + 4000, following: true }] },
        x: { notifList: () => ({ unseen: 3, items: [{ type: 'invite', title: 'Einladung', message: 'x'.repeat(300), ts: 5 }] }) }, updater: { status: () => null },
        insights: { anniversaries: () => [{ name: 'Mira', kind: 'birthday', in_days: 0, years: 0 }] },
        pclink: { status: () => ({ paired: true, pc: 'Gaming-PC', error: '', state: pcState }) } };
    const s = new Home(app).summary();
    assert.deepStrictEqual(s.events.map(e => e.title), ['Gleich', 'Später'], 'nur kommende, nach Beginn sortiert');
    assert.strictEqual(s.events[0].following, true);
    assert.deepStrictEqual(s.anniv, [{ name: 'Mira', kind: 'birthday', in_days: 0, years: 0 }]);
    assert.strictEqual(s.notif_items[0].message.length, 80, 'Texte gekürzt');
    assert.deepStrictEqual([s.pc.paired, s.pc.bpm, s.pc.world, s.pc.players, s.pc.name], [true, 77, 'Club Nachtfalter', 9, 'Gaming-PC']);
    pcState = { bpm: 0, world: '', players: 0, running: true, private: true, t: Date.now() };   // PC liefert im Privat-Modus keine Welt
    assert.deepStrictEqual([new Home(app).summary().pc.private, new Home(app).summary().pc.world], [true, '']);
    delete app.pclink; assert.strictEqual(new Home(app).summary().pc, null, 'ohne Kopplung kein PC-Teil');
    assert.ok(JSON.stringify(s).length < 32768, 'passt ins Widget (Grenze in WidgetBridge)');
});

test('7.1: Gemeinsam – Freundes-Gruppen + Sammel-Einladung, Treffen mit Erinnerung, Club-Erinnerung, Umfrage, Mini-Spiele, Event-Modus, Abzeichen', async () => {
    const { Together, QUIZ } = require('../backend/together');
    const store = {}, alerts = [], chat = [], posts = [], status = [];
    const fl = [{ id: 'usr_aaaaaaaa-1111', name: 'Mira', state: 'online', loc: { kind: 'world', world_name: 'Club' } }, { id: 'usr_bbbbbbbb-2222', name: 'Kai', state: 'offline', loc: {} }, { id: 'usr_cccccccc-3333', name: 'Luna', state: 'online', loc: {} }];
    let clubCal = { items: [] };
    const app = { db: { setting: (k, d) => store[k] ?? d, setSetting: (k, v) => { store[k] = v; } },
        vrc: { friendList: () => fl }, tools: { alert: (t, b) => alerts.push([t, b]), acc: () => ({ me: { status: 'active', statusDescription: 'chillig' } }), setStatus: async (s, d) => { status.push([s, d]); return true; } },
        game: { oscSend: async (k, o) => chat.push(o.text), state: { players: new Map([['a', { name: 'Mira' }], ['b', { name: 'Ole' }]]) } },
        post: async b => { posts.push(b); return { msg: b.ids.length + ' Einladung(en) verschickt.' }; },
        insights: { recap: () => ({ playtime: 12 * 3600, worlds_count: 30, people_count: 5, shots: 0 }) },
        account: { current: () => ({ token: 't' }) }, comm: { club: async () => clubCal } };
    const t = new Together(app);

    // Gruppen
    assert.throws(() => t.groupSave({ name: 'x' }), /mindestens 2/);
    const g = t.groupSave({ name: 'Freitagsrunde', emoji: '🍕', ids: JSON.stringify(['usr_aaaaaaaa-1111', 'usr_bbbbbbbb-2222', 'usr_cccccccc-3333', 'kaputt', 'usr_aaaaaaaa-1111']) }).groups[0];
    assert.deepStrictEqual([g.members.length, g.in_game], [3, 2], 'ungültige/doppelte IDs fliegen raus, Online-Stand stimmt');
    await t.groupInvite(g.id);
    assert.deepStrictEqual(posts[0], { act: 'invite_many', ids: ['usr_aaaaaaaa-1111', 'usr_cccccccc-3333'] }, 'nur wer im Spiel ist');

    // Treffen + Erinnerung
    const now = Math.floor(Date.now() / 1000);
    assert.throws(() => t.planSave({ title: 'Alt', when: now - 7200 }), /Zukunft/);
    t.planSave({ title: 'Filmabend', when: now + 20 * 60, remind: 15, place: 'Kino-Welt', group: g.id });
    await t.tick(now); assert.strictEqual(alerts.length, 0, 'noch zu früh');
    await t.tick(now + 6 * 60); assert.deepStrictEqual(alerts.shift(), ['⏰ Filmabend', 'in 14 min · Kino-Welt']);
    await t.tick(now + 7 * 60); assert.strictEqual(alerts.filter(a => a[0].startsWith('⏰')).length, 0, 'nur einmal');
    assert.match(t.planText(t.plans()[0].id).text, /🗓 Filmabend\n🕒 .+\n📍 Kino-Welt/);

    // Club-Erinnerung (zugesagt, beginnt bald) – nur einmal
    t.clubAt = 0;
    clubCal = { items: [{ id: 9, title: 'Tanzabend', starts: now + 600, mine: 'going', club: { name: 'Tanzclub' } }, { id: 10, title: 'Egal', starts: now + 600, mine: 'maybe' }] };
    await t.tick(now + 60); assert.deepStrictEqual(alerts.map(a => a[0]), ['🏠 Tanzabend']);
    t.clubAt = 0; await t.tick(now + 120); assert.strictEqual(alerts.length, 1, 'Club-Erinnerung nur einmal');

    // Umfrage
    await assert.rejects(t.pollStart({ q: 'Hm?', options: 'nur eine' }), /zwei Antworten/);
    await t.pollStart({ q: 'Welche Welt?', options: 'Club\nStrand\nBerg' });
    assert.strictEqual(chat.pop(), '📊 Welche Welt? 1) Club 2) Strand 3) Berg');
    t.pollVote(1, 1); t.pollVote(1, 1); t.pollVote(0, 1); t.pollVote(2, -1);
    const end = await t.pollEnd(true);
    assert.strictEqual(chat.pop(), '📊 Ergebnis: Strand (2) · Club (1) · Berg (0)');
    assert.strictEqual(end.result[0][0], 'Strand');

    // Mini-Spiele
    const dice = await t.game('dice', { arg: '3d6' });
    assert.ok(dice.rolls.length === 3 && dice.rolls.every(r => r >= 1 && r <= 6) && dice.text.endsWith('= ' + dice.rolls.reduce((a, b) => a + b, 0)));
    await assert.rejects(t.game('dice', { arg: 'abc' }), /2d6/);
    assert.match((await t.game('pick', {})).text, /^👉 Ausgewählt: (Mira|Ole) \(aus 2\)$/, 'ohne Namen: Leute in der Instanz');
    assert.match((await t.game('wheel', { arg: 'Pizza, Sushi' })).text, /Pizza|Sushi/);
    const q = await t.game('quiz', { chatbox: '1' }); assert.ok(QUIZ.some(x => x[1] === q.answer) && chat.pop() === q.text, 'Quiz: Frage in die Chatbox, Antwort nur in der App');
    const b = await t.game('bingo', {}); assert.strictEqual(b.card.length, 9); assert.strictEqual(new Set(b.card).size, 9); assert.strictEqual(b.card[4], '⭐ Frei');

    // Event-Modus: Status setzen, stumm, danach alter Status zurück
    const on = await t.eventOn({ title: 'Clubnacht', status: 'busy', chatbox: '1', mute: '1' });
    assert.ok(t.muted() && on.event.prev_status === 'active');
    assert.deepStrictEqual(status.pop(), ['busy', '🎉 Clubnacht']); assert.strictEqual(chat.pop(), '🎉 Clubnacht');
    await t.eventOff();
    assert.ok(!t.muted()); assert.deepStrictEqual(status.pop(), ['active', 'chillig'], 'alter Status zurück');

    // Abzeichen aus echten Werten
    const bd = t.badges();
    assert.ok(bd.find(x => x.id === 'play10').got && !bd.find(x => x.id === 'play100').got && bd.find(x => x.id === 'worlds25').got && bd.find(x => x.id === 'events1').got);
    assert.strictEqual(bd.find(x => x.id === 'play100').value, 12);
});

test('7.2: Stream-Bot – Ziel zählt mit, Stream-Leiste oben, Twitch-Panel nur mit Freigaben (Privat-Modus, keine Mod-Befehle), Panel-Stimmen zählen', async () => {
    const { StreamBot } = require('../backend/streambot');
    const store = {};
    const crypt = { encrypt: s => 'e:' + s, decrypt: s => s.startsWith('e:') ? s.slice(2) : '' };
    const app = { db: { setting: (k, d) => store[k] ?? d, setSetting: (k, v) => { store[k] = v; } }, game: { state: { running: true, worldName: 'The Black Cat', players: new Map([['a', {}], ['b', {}]]), since: 1 } },
        heart: { active: true, bpm: 91 }, auto: { music: 'Lofi – Snow' }, nsfw: { private: false } };
    const sb = new StreamBot(app, crypt);
    sb.reply = () => {};
    let c = sb.cfg();
    c.commands.push({ name: 'geheim', response: 'nur mods', perm: 'mod', on: true });
    sb.writeCfg(c);
    await sb.action('stream_goal_save', { on: '1', text: 'Abo-Ziel', cur: '2', max: '10', auto: 'subs' });
    sb.onEvent('sub', 'twitch', 'Mira', {});
    sb.onEvent('subgift', 'twitch', 'Kai', { menge: '5' });
    sb.onEvent('bits', 'twitch', 'Ole', { menge: '300' });
    assert.strictEqual(sb.cfg().goal.cur, 8, 'Abo + 5 Geschenk-Abos, Bits zählen hier nicht');
    const bar = sb.barState();
    assert.deepStrictEqual([bar.world, bar.players, bar.heart, bar.music, bar.goal.cur, bar.recent[0].user], ['The Black Cat', 2, 91, 'Lofi – Snow', 8, 'Ole']);
    await sb.action('stream_bar_save', { infos: 'Hallo\n\nFolgt gern' });
    assert.deepStrictEqual(sb.barState().infos.slice(0, 2), ['Hallo', 'Folgt gern']);
    // Panel-Daten
    let snap = sb.extSnapshot();
    assert.ok(snap.world === 'The Black Cat' && snap.heart === 91 && snap.goal.cur === 8);
    assert.ok(!snap.commands.some(x => x.name === 'geheim'), 'nur Befehle für alle');
    app.nsfw.private = true; snap = sb.extSnapshot();
    assert.ok(!('world' in snap), 'Privat-Modus: keine Welt'); app.nsfw.private = false;
    await sb.action('stream_ext_save', { heart: '0', top: '0', discord: 'https://discord.gg/ghost' });
    snap = sb.extSnapshot();
    assert.ok(!('heart' in snap) && !('top' in snap) && snap.discord === 'https://discord.gg/ghost');
    await assert.rejects(sb.action('stream_ext_save', { discord: 'javascript:alert(1)' }), /discord/i);
    await assert.rejects(sb.action('stream_ext_save', { key: 'falsch' }), /Verbindungscode/);
    // Push + Stimmen aus dem Panel
    const sent = [];
    const old = globalThis.fetch;
    sb.pollStart('Welche Welt?', ['Strand', 'Club']);
    const pid = sb.poll.started;
    globalThis.fetch = async (u, o) => { sent.push({ u: String(u), b: JSON.parse(o.body) }); return { ok: true, status: 200, json: async () => ({ ok: true, votes: [{ poll: pid, uid: 'U1aa', option: 1 }, { poll: pid, uid: 'U2bb', option: 1 }, { poll: 1, uid: 'U3cc', option: 0 }, { poll: pid, uid: 'U4dd', option: 9 }, { poll: pid, uid: 'x', option: 0 }] }) }; };
    try {
        await sb.action('stream_ext_save', { on: '1', key: 'gnx_' + 'a'.repeat(40) });
        await sb.extPush();
        assert.ok(sent.length >= 1 && sent[0].u.endsWith('/twitchext.php?a=push') && sent[0].b.key === 'gnx_' + 'a'.repeat(40));
        assert.ok(store.stream_keys.startsWith('e:'), 'Code verschlüsselt gespeichert');
        const r = sb.pollResult();
        assert.deepStrictEqual(r.options.map(o => o.votes), [0, 2], 'nur gültige Stimmen der laufenden Umfrage');
        assert.strictEqual(sb.status().ext.state, 'verbunden');
    } finally { globalThis.fetch = old; sb.stop(); }
});

test('7.3: Vertrauen & Fürsorge – Vertrauensliste mit Rechten, Check-in-Timer (Uhr, E2E-Nachricht), Aftercare, Event-Ampel, Gruppen-Safeword ohne Schleife', async () => {
    const { NsfwCare, GSW } = require('../backend/nsfwcare');
    const { NsfwSafe } = require('../backend/nsfwsafe');
    const store = {}, sent = [], chats = [], params = [], notes = [];
    let unlocked = true, stopped = 0;
    const app = {
        db: { setting: (k, d) => (k in store ? store[k] : d), setSetting: (k, v) => { store[k] = v; } },
        nsfw: { private: false, need() { if (!unlocked) throw new Error('Gesperrt'); }, access: () => ({ unlocked }), saveCfg() {} },
        toys: { scenes: { stop() {} }, async stopAll() { stopped++; }, async setConsent() {} },
        game: { state: { worldName: 'Lofi Café' }, osc: { chatbox: async t => { chats.push(t); }, sendParam: (n, v, t) => { params.push([n, v, t]); } } },
        chat: { async send(id, text) { if (id.includes('dead')) throw new Error('offline'); sent.push([id, text]); } },
        watch: { note: (t, b, m) => notes.push({ t, b, m }) }, tools: { host: { notify() {} } },
    };
    const crypt = { encrypt: s => 'enc:' + Buffer.from(s).toString('base64'), decrypt: s => Buffer.from(s.slice(4), 'base64').toString() };
    app.nsfwsafe = new NsfwSafe(app, crypt); const c = app.nsfwcare = new NsfwCare(app, crypt);
    const A = 'usr_aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', B = 'usr_bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', K = 'usr_cccccccc-cccc-cccc-cccc-cccccccccccc';
    // Vertrauensliste
    await assert.rejects(c.action('nsfwt_trust_save', { id: 'Mira', level: 'partner' }), /VRChat-ID/);
    await c.action('nsfwt_trust_save', { id: A.toUpperCase(), name: 'Mira', level: 'partner' });
    await c.action('nsfwt_trust_save', { id: B, name: 'Kai', level: 'trusted', perms: JSON.stringify({ group_sw: false }) });
    await c.action('nsfwt_trust_save', { id: K, name: 'Neu', level: 'known' });
    assert.ok(c.allowed(A, 'remote') && !c.allowed(B, 'remote') && c.allowed(B, 'checkin') && !c.allowed(B, 'group_sw') && !c.allowed(K, 'checkin'), 'Stufen + einzelne Rechte');
    assert.deepStrictEqual(c.state().trust.map(t => t.name), ['Mira', 'Kai', 'Neu'], 'sortiert nach Stufe');
    assert.ok(store.nsfw_care.startsWith('enc:') && !store.nsfw_care.includes('Mira'), 'verschlüsselt');
    // Check-in
    await assert.rejects(c.action('nsfwt_checkin_start', { minutes: 2 }), /5 bis 480/);
    const t0 = Date.now();
    const ci = c.checkinStart({ label: 'Treffen mit Neu', minutes: 30, grace: 5, contacts: JSON.stringify([A, B, K]), share_world: '1' }, t0);
    assert.deepStrictEqual(ci.contacts, [A, B], 'nur Personen mit Check-in-Recht');
    await c.tick(t0 + 29 * 60000); assert.strictEqual(notes.length, 0);
    await c.tick(t0 + 30 * 60000);
    const n = notes.pop(); assert.match(n.t, /Ist alles ok/); assert.deepStrictEqual(n.m.replies.map(r => r[0]), ['ok', 'extend', 'help']);
    await n.m.onReply('extend'); assert.strictEqual(c.load().checkin.state, 'running', 'auf der Uhr verlängert');
    await c.tick(t0 + 46 * 60000); await c.tick(t0 + 52 * 60000);
    assert.strictEqual(sent.length, 2); assert.match(sent[0][1], /^🛟 Mein Check-in ist ausgeblieben.*Treffen mit Neu.*Welt: Lofi Café/);
    app.nsfw.private = true; assert.strictEqual(c.worldText(), '', 'im Privat-Modus keine Welt'); app.nsfw.private = false;
    assert.match((await c.action('nsfwt_checkin_ok', {})).msg, /Schreib deinen Vertrauenspersonen/);
    assert.strictEqual(c.load().checkin, null);
    c.checkinStart({ minutes: 60 }, t0); sent.length = 0;
    assert.match((await c.action('nsfwt_checkin_help', {})).msg, /2 Person/); assert.match(sent[0][1], /^🆘/);
    c.checkinOk();
    // Aftercare
    await c.action('nsfwt_cfg', { part: 'aftercare', on: '1', delay_min: 10, after_safeword: '1' });
    const af = c.afterSession('session', t0); assert.strictEqual(af.due, t0 + 600000);
    await c.tick(t0 + 600000); const an = notes.pop(); assert.match(an.t, /Aftercare/);
    assert.match((await an.m.onReply('break')).tip, /Zeit/); assert.strictEqual(c.state().moods[0].m, 'break', 'Stimmung lokal gemerkt');
    // Event-Ampel
    await c.action('nsfwt_cfg', { part: 'ampel', chatbox: '1', param: 'NX/Ampel' });
    await assert.rejects(c.action('nsfwt_cfg', { part: 'ampel', param: '../x y' }), /ungültig/);
    await c.setAmpel('yellow', 2, t0);
    assert.deepStrictEqual(params.pop(), ['NX/Ampel', 2, 'int']); assert.strictEqual(chats.pop(), '🟡 Nur nach Absprache');
    app.nsfw.private = true; await c.setAmpel('green', 1, t0); assert.strictEqual(chats.length, 0, 'Privat-Modus: keine Chatbox'); app.nsfw.private = false;
    await c.tick(t0 + 3600000 + 1); assert.strictEqual(c.load().ampel, null, 'geht nach Ablauf aus'); assert.deepStrictEqual(params.pop(), ['NX/Ampel', 0, 'int']);
    // Gruppen-Safeword: eigenes → an Mira (Kai hat kein Recht), Aftercare vorgemerkt
    sent.length = 0; c.load().after = null;
    const sw = await app.nsfwsafe.safeword('Knopf');
    assert.deepStrictEqual(sent.map(x => x[0]), [A]); assert.ok(sent[0][1].startsWith(GSW)); assert.ok(sw.done.includes('Gruppe (1)'));
    assert.ok(c.load().after, 'Aftercare nach dem Safeword');
    // eingehend: von Mira → stoppt hier, ohne zurückzusenden; von Kai/Fremden → nichts
    sent.length = 0; app.nsfwsafe.lastSw = 0; const before = stopped;
    assert.strictEqual(c.onChat(B, GSW + ' – bitte alles stoppen.'), false);
    assert.strictEqual(c.onChat('usr_dddddddd-dddd-dddd-dddd-dddddddddddd', GSW), false);
    assert.strictEqual(c.onChat(A, GSW + ' – bitte alles stoppen.'), true);
    await new Promise(r => setTimeout(r, 20));
    assert.strictEqual(stopped, before + 1); assert.strictEqual(sent.length, 0, 'keine Schleife');
    // ohne Freigabe: nichts
    unlocked = false; assert.strictEqual(c.allowed(A, 'remote'), false); await assert.rejects(c.action('nsfwt_state', {}), /Gesperrt/);
    c.stop();
});

test('8.2: Sicherheits-Center – Check, Sperrliste (verschlüsselt, stiller Hinweis, Fernsteuerung gesperrt), gemeinsame Sperrliste nur an Vertrauenspersonen', async () => {
    const { Safety } = require('../backend/safety');
    const { NsfwCare } = require('../backend/nsfwcare');
    const { NsfwSafe } = require('../backend/nsfwsafe');
    const store = {}, sent = [], notes = [];
    let unlocked = true;
    const ME = 'usr_00000000-0000-0000-0000-000000000001', BAD = 'usr_bad00000-0000-0000-0000-000000000002', FRIEND = 'usr_f0000000-0000-0000-0000-000000000003';
    const app = {
        db: { setting: (k, d) => (k in store ? store[k] : d), setSetting: (k, v) => { store[k] = v; } },
        nsfw: { private: false, access: () => ({ unlocked }), myId: () => ME, cfg: () => ({ panic_toys: true }) },
        chat: { async send(id, text) { sent.push([id, text]); } },
        tools: { host: { notify: (t, b) => notes.push([t, b]) } }, settings: { all: () => ({}) },
    };
    const crypt = { encrypt: s => 'enc:' + Buffer.from(s).toString('base64'), decrypt: s => Buffer.from(s.slice(4), 'base64').toString() };
    app.nsfwsafe = new NsfwSafe(app, crypt); app.nsfwcare = new NsfwCare(app, crypt);
    const sf = app.safety = new Safety(app, crypt);
    let r = await sf.action('safety_state', {});
    assert.ok(r.check.total >= 8 && r.check.items.find(i => i.id === 'panic').ok && !r.check.items.find(i => i.id === 'contacts').ok);
    await assert.rejects(sf.action('safety_block', { id: 'bob' }), /VRChat-ID/);
    await assert.rejects(sf.action('safety_block', { id: ME }), /selbst/);
    r = await sf.action('safety_block', { id: BAD.toUpperCase().replace('USR_', 'usr_'), name: 'Troll', note: 'drängelt' });
    assert.ok(/gesperrt/.test(r.msg) && sf.isBlocked(BAD) && !store.nsfw_blocks.includes('drängelt'), 'verschlüsselt gespeichert');
    // Beitritt → stiller Hinweis, nie Chatbox; alter Eintrag oder fremde Person → nichts
    assert.strictEqual(sf.onGameEvent({ kind: 'player_join', player_id: FRIEND, ts: Math.floor(Date.now() / 1000) }), false);
    assert.strictEqual(sf.onGameEvent({ kind: 'player_join', player_id: BAD, player_name: 'Troll', ts: Math.floor(Date.now() / 1000) - 600 }), false);
    assert.strictEqual(sf.onGameEvent({ kind: 'player_join', player_id: BAD, player_name: 'Troll', ts: Math.floor(Date.now() / 1000), world_name: 'Lofi' }), true);
    assert.ok(notes.length === 1 && /Gesperrt: Troll/.test(notes[0][0]) && /drängelt/.test(notes[0][1]));
    app.nsfw.private = true; sf.onGameEvent({ kind: 'player_join', player_id: BAD, ts: Math.floor(Date.now() / 1000) }); assert.strictEqual(notes.length, 1, 'Privat-Modus: kein Hinweis'); app.nsfw.private = false;
    // Fernsteuerung: gesperrt geht vor Freigabeliste
    const { ToyRemote } = require('../backend/toyremote');
    const fake = { cfg: () => ({ recv_on: true, web: true, allow: [{ uid: BAD, name: 'Troll' }] }), allowed: () => true, myId: () => ME, app, note() {} };
    await assert.rejects(ToyRemote.prototype.receive.call(fake, { v: 1, from: BAD, to: ME, ts: Date.now(), n: 'a'.repeat(20) }, 'web'), /nicht auf der Freigabeliste/);
    // Teilen nur an Vertrauenspersonen, Notizen nur auf Wunsch, übernommene nicht weiter
    await assert.rejects(sf.action('safety_share', { to: FRIEND }), /Vertrauensliste/);
    app.nsfwcare.saveTrust({ id: FRIEND, name: 'Mika', level: 'trusted' });
    r = await sf.action('safety_share', { to: FRIEND });
    assert.ok(/Mika/.test(r.msg) && sent.length === 1 && sent[0][1].includes('NXB1.'));
    const code = sent[0][1].match(/NXB1\.\S+/)[0];
    assert.ok(!Buffer.from(code.slice(5), 'base64url').toString().includes('drängelt'), 'ohne Notiz');
    r = await sf.action('safety_export', { notes: '1' }); assert.ok(Buffer.from(r.code.slice(5), 'base64url').toString().includes('drängelt'));
    // zweites Gerät übernimmt
    const store2 = {}; const app2 = Object.assign({}, app, { db: { setting: (k, d) => (k in store2 ? store2[k] : d), setSetting: (k, v) => { store2[k] = v; } }, nsfw: Object.assign({}, app.nsfw, { myId: () => FRIEND }) });
    const sf2 = new Safety(app2, crypt);
    r = await sf2.action('safety_import', { code: 'schau mal: ' + code, from: 'Luna' });
    assert.ok(/1 Einträge/.test(r.msg) && sf2.isBlocked(BAD) && r.blocks[0].from === 'Luna');
    assert.ok(/1 Einträge/.test((await sf2.action('safety_import', { code })).msg) === false, 'doppelt wird übersprungen');
    await assert.rejects(sf2.action('safety_export', {}), /keine eigenen/);
    await assert.rejects(sf2.action('safety_import', { code: 'NXB1.!!!!' }), /Sperrlisten-Code|beschädigt/);
    r = await sf.action('safety_unblock', { id: BAD }); assert.ok(!sf.isBlocked(BAD) && r.blocks.length === 0);
    unlocked = false; await assert.rejects(sf.action('safety_state', {}), /18\+/);
});

test('8.2: Wearables (bHaptics, Mock) – folgen der Spielzeug-Stärke, Fläche/Welle, nur lokale Adresse, Stopp ohne eigene Nachricht, nur mit Freigabe', async () => {
    const { Wearables } = require('../backend/wearables');
    const store = {}, msgs = [];
    let unlocked = true;
    class FakeWS { constructor(url) { this.url = url; this.readyState = 1; FakeWS.last = this; setImmediate(() => this.onopen && this.onopen()); } send(m) { msgs.push(JSON.parse(m)); } close() { this.readyState = 3; if (this.onclose) this.onclose(); } }
    const cur = new Map([[0, 0.8], [1, 0.2]]);
    const app = { db: { setting: (k, d) => (k in store ? store[k] : d), setSetting: (k, v) => { store[k] = v; } }, nsfw: { access: () => ({ unlocked, features: unlocked ? ['toys'] : [] }) }, toys: { cur, status: () => ({ ok: 1 }) } };
    const w = new Wearables(app); w.WebSocket = FakeWS;
    assert.throws(() => w.saveCfg({ url: 'ws://evil.example:15881/v2/feedbacks' }), /diesem PC/);
    await w.action('wear_cfg', { on: '1', parts: 'vest,arms,nope', gain: '50' });
    clearInterval(w.timer); w.timer = null;   // Takt im Test selbst auslösen
    assert.deepStrictEqual(w.cfg().parts, ['vest', 'arms']);
    await new Promise(r => setImmediate(r));
    assert.ok(/15881\/v2\/feedbacks\?app_id=vrc-nexus/.test(FakeWS.last.url) && w.state === 'verbunden');
    w.tick();
    const m = msgs.pop();
    assert.deepStrictEqual(m.Submit.map(x => x.Frame.Position), ['VestFront', 'VestBack', 'ForearmL', 'ForearmR']);
    assert.ok(m.Submit[0].Frame.DotPoints.length === 20 && m.Submit[0].Frame.DotPoints.every(d => d.Intensity === 40), 'stärkstes Gerät × 50 %');
    await w.action('wear_cfg', { device: '1', style: 'wave' }); clearInterval(w.timer); w.timer = null;
    w.tick(); const m2 = msgs.pop();
    assert.ok(Math.max(...m2.Submit[0].Frame.DotPoints.map(d => d.Intensity)) === 10, 'folgt Gerät 1 (20 % × 50 %)');
    assert.ok(new Set(m2.Submit[0].Frame.DotPoints.map(d => d.Intensity)).size > 1, 'Welle = unterschiedliche Stärken');
    cur.set(1, 0); const n = msgs.length; w.tick(); assert.strictEqual(msgs.length, n, 'Stärke 0 → keine Nachricht, Rahmen laufen aus');
    await w.action('wear_test', {}); assert.ok(msgs.pop().Submit[0].Frame.DurationMillis === 600);
    unlocked = false; cur.set(1, 1); const n2 = msgs.length; w.tick(); assert.strictEqual(msgs.length, n2, 'ohne Freigabe nichts');
    await assert.rejects(w.action('wear_cfg', { on: '0' }), /Freigabe/);
    unlocked = true; await w.action('wear_cfg', { on: '0' }); assert.ok(w.state === 'aus' && !w.timer && !w.ws);
});

test('8.2: Szenen-Begleiter (lokal) – Start, Edging, Gelb, Puls (nie Chatbox), Pause, Check-Takt, Szenen-Ende, Privat-Modus still', async () => {
    const { Companion } = require('../backend/companion');
    const store = {}, notes = [], chat = [], watch = [];
    const toys = { session: { start: 0, due: false }, lust: { edgeHold: false }, consent: 'green', scene: null, paused: null, status: () => ({}) };
    const app = { db: { setting: (k, d) => (k in store ? store[k] : d), setSetting: (k, v) => { store[k] = v; } }, nsfw: { private: false, access: () => ({ unlocked: true, features: ['toys'] }) }, toys,
        heart: { active: true, bpm: 80 }, tools: { host: { notify: (t, b) => notes.push(b) } }, watch: { note: (t, b) => watch.push(b) }, game: { osc: { chatbox: async t => { chat.push(t); } } } };
    const c = new Companion(app);
    await c.action('comp_cfg', { on: '1', style: 'verspielt', check_min: '5', heart_max: '130', chat: '1' }); c.stop();
    let t0 = Date.now();
    assert.strictEqual(c.tick(t0), '', 'ohne Session still');
    toys.session.start = t0; assert.match(c.tick(t0), /bereit|Los geht/);
    toys.lust.edgeHold = true; assert.match(c.tick(t0 + 5000), /noch nicht|knapp/i);
    assert.strictEqual(c.tick(t0 + 10000), '', 'Edging nur beim Übergang');
    toys.consent = 'yellow'; assert.match(c.tick(t0 + 15000), /Gelb/);
    app.heart.bpm = 150; const h = c.tick(t0 + 20000); assert.match(h, /Herz|atmen/i);
    assert.ok(!chat.some(x => x.includes(h)), 'Puls nie in die Chatbox');
    assert.strictEqual(c.tick(t0 + 25000), '', 'Puls-Hinweis höchstens alle 2 min');
    app.heart.bpm = 80;
    toys.paused = { until: t0 + 999999 }; assert.match(c.tick(t0 + 30000), /Pause/);
    toys.paused = null;
    assert.match(c.tick(t0 + 5 * 60000 + 1000), /Check|grün|Daumen/);
    toys.scene = { name: 'x' }; c.tick(t0 + 5 * 60000 + 6000); toys.scene = null; toys.session.start = 0;
    assert.match(c.tick(t0 + 5 * 60000 + 11000), /war's|gut gemacht/);
    assert.ok(notes.length >= 7 && watch.length === notes.length && chat.length >= 5);
    // Privat-Modus: nur im Verlauf
    app.nsfw.private = true; const n = notes.length; toys.session.start = Date.now(); c.s.session = 0; c.tick(Date.now()); assert.strictEqual(notes.length, n); assert.ok(c.status().log.length >= 1);
    await assert.rejects(c.action('comp_cfg', {}).then(() => { app.nsfw.access = () => ({ unlocked: false }); return c.action('comp_cfg', {}); }), /Freigabe/);
    c.stop();
});

test('7.3.1: Handy-Datenbank klein halten – alte Verläufe weg, Aktuelles und offene Benachrichtigungen bleiben, Datei wird kleiner', async () => {
    const os = require('os'), path = require('path'), fs = require('fs');
    const { openDatabase } = require('../backend/db');
    const { trimForPhone } = require('../backend/dbtrim');
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nx-trim-')), 'nexus.sqlite');
    const db = await openDatabase(file);
    const now = Math.floor(Date.now() / 1000), old = now - 200 * 86400, big = 'x'.repeat(2000);
    db.exec('BEGIN');
    const f = db.prepare("INSERT INTO feed (user_id, ts, type, vrc_id) VALUES (1, ?, 'online', ?)");
    for (let i = 0; i < 3000; i++) f.run(i < 2900 ? old : now - 60, 'usr_' + i);
    const c = db.prepare('INSERT INTO user_cache (vrc_id, data, fetched) VALUES (?, ?, ?)');
    for (let i = 0; i < 500; i++) c.run('usr_c' + i, big, i < 490 ? old : now);
    db.exec('COMMIT');
    let cols = []; try { cols = db.prepare('PRAGMA table_info(notif_log)').all().map(r => r.name); } catch (e) { /* egal */ }
    db.save(); const before = fs.statSync(file).size;
    const r = trimForPhone(db, { now });
    db.save(); const after = fs.statSync(file).size;
    assert.strictEqual(r.removed.feed, 2900); assert.strictEqual(r.removed.cache, 490);
    assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM feed').get().n, 100, 'letzte 30 Tage bleiben');
    assert.ok(after < before / 2, 'Datei verkleinert (' + before + ' → ' + after + ')');
    assert.ok(cols.includes('active'), 'notif_log hat „active“ (offene bleiben immer)');
    assert.strictEqual(trimForPhone(db, { now }).total, 0, 'zweiter Lauf: nichts mehr zu tun');
    db.close();
});

test('7.3.2: 18+ – Paar-Profile/Vorlagen/Einlass-Liste gehen an nexusclubs.php, Grenzen-Vorschau nur auf Wunsch und nur aus dem eigenen Profil', async () => {
    const { Community } = require('../backend/community');
    const sent = [];
    const fake = { account: { current: () => ({ token: 'tok' }) }, nsfw: { serviceToken: () => '', roles: () => ({ roles: [] }), access: () => ({ unlocked: true }) },
        nsfwsafe: { limitsText: () => 'Tabus:\n  🔴 Blut' } };
    const c = new Community(fake);
    const old = globalThis.fetch;
    globalThis.fetch = async (url, o) => { const u = new URL(url); sent.push({ path: u.pathname, a: u.searchParams.get('a'), body: JSON.parse(o.body) }); return { ok: true, status: 200, json: async () => ({ msg: 'ok', items: [] }) }; };
    try {
        for (const a of ['couple_invite', 'couple_answer', 'tpl_list', 'tpl_save', 'tpl_rate', 'door', 'door_check']) { await c.club(a, { data: '{"id":1}' }); const s = sent.pop(); assert.strictEqual(s.path, '/nexusclubs.php', a); assert.strictEqual(s.a, a); }
        await c.action('comm_req_send', { id: 'usr_x', message: 'Hallo', limits: 'gefälscht' });
        let s = sent.pop(); assert.strictEqual(s.body.limits, '', 'ohne Wunsch keine Vorschau, fremder Text fliegt raus');
        await c.action('comm_req_send', { id: 'usr_x', message: 'Hallo', with_limits: '1' });
        s = sent.pop(); assert.strictEqual(s.body.limits, 'Tabus:\n  🔴 Blut'); assert.ok(!('with_limits' in s.body));
        fake.nsfw.access = () => ({ unlocked: false });
        await assert.rejects(c.action('comm_req_send', { id: 'usr_x', with_limits: '1' }), /nicht freigegeben/);
    } finally { globalThis.fetch = old; }
});

test('7.3.4: Leistungsmessung – alle Prozesse zusammen, VR-FPS, VRChat-Vergleich, Aufnahme mit Auswertung, Bericht, Verlauf', async () => {
    const { PerfMon, summarize, verdict } = require('../backend/perfmon');
    const store = {};
    let metrics = [{ type: 'Browser', cpu: { percentCPUUsage: 1.5 }, memory: { workingSetSize: 150 * 1024 } }, { type: 'Tab', cpu: { percentCPUUsage: 2 }, memory: { workingSetSize: 200 * 1024 } },
        { type: 'GPU', cpu: { percentCPUUsage: 0.5 }, memory: { workingSetSize: 80 * 1024 } }, { type: 'Utility', cpu: { percentCPUUsage: 0 }, memory: { workingSetSize: 20 * 1024 } }, { type: 'Utility', cpu: { percentCPUUsage: 0.2 }, memory: { workingSetSize: 10 * 1024 } }];
    const calls = [];
    const app = { db: { setting: (k, d) => (k in store ? store[k] : d), setSetting: (k, v) => { store[k] = v; }, size: () => 2048 * 1024 }, game: { state: { running: true } },
        tools: { host: { appMetrics: () => metrics, vrFps: () => ({ app: 89.6, min: 71.2, at: Date.now() }),
            execFile: async (cmd, args) => { calls.push([cmd, ...args]); return '"VRChat.exe","4242","Console","1","3.145.728 K"\r\n'; } } } };
    const p = new PerfMon(app);
    try {
        const s = p.sample(Date.now());
        assert.strictEqual(s.mem, 460, 'alle Prozesse zusammen (MB)');
        assert.strictEqual(s.cpu, 4.2);
        assert.deepStrictEqual(s.procs.helper, { mem: 30, cpu: 0.2, n: 2 }, 'Helfer zusammengefasst');
        assert.deepStrictEqual([s.fps, s.fps_min], [89.6, 71.2]);
        if (process.platform === 'win32') assert.ok(calls.length); else assert.strictEqual(calls.length, 0, 'tasklist nur unter Windows');
        if (process.platform === 'win32') { await new Promise(r2 => setTimeout(r2, 20)); assert.strictEqual(p.vrc.mem, 3072, 'tasklist-Ausgabe (3.145.728 K) gelesen'); }
        p.vrc = { mem: 3072, at: Date.now() };
        assert.strictEqual(p.sample(Date.now()).vrc_mem, 3072);
        // Aufnahme: 3 Minuten mit wachsendem Speicher und kurzen Hängern
        const r = await p.action('perf_start', { label: 'Club-Abend' });
        assert.strictEqual(r.rec.label, 'Club-Abend');
        await assert.rejects(p.action('perf_start', {}), /läuft schon/);
        for (let i = 0; i < 36; i++) { metrics[1].memory.workingSetSize = (200 + i * 8) * 1024; p.lag = i % 12 === 0 ? 150 : 5; p.tick(Date.now() + i * 5000); }
        const st = await p.action('perf_stop', {});
        const x = st.result;
        assert.ok(x.samples >= 36 && x.minutes > 2.5, 'Dauer und Messpunkte');
        assert.ok(x.mem.growth > 100, 'Zuwachs erkannt');
        assert.ok(x.fps && x.fps.avg === 89.6 && x.vr_share === 100);
        assert.strictEqual(x.vrchat_mem, 3072);
        assert.ok(x.verdict.notes.includes('mem_growth') && x.verdict.notes.includes('vs_vrchat') === false);
        assert.strictEqual(st.history[0].id, x.id, 'im Verlauf gespeichert');
        const rep = (await p.action('perf_report', { id: x.id })).text;
        assert.match(rep, /Leistungsmessung „Club-Abend“/); assert.match(rep, /VR: Ø 89\.6 FPS/); assert.match(rep, /→ /);
        assert.ok(!/usr_|wrld_/.test(rep), 'keine IDs, Welten oder Namen im Bericht');
        await assert.rejects(p.action('perf_stop', {}), /keine Messung/);
        // Einschätzung
        const S = (mem, cpu, lag) => Array.from({ length: 30 }, (_, i) => ({ t: i * 5000, mem, cpu, lag, procs: {}, fps: null }));
        assert.strictEqual(summarize(S(300, 1, 5), 16384, 8).verdict.rust, 'no', 'leicht → kein Umbau nötig');
        assert.strictEqual(summarize(S(700, 3, 5), 16384, 8).verdict.level, 'mid');
        assert.strictEqual(summarize(S(1200, 40, 400), 16384, 8).verdict.rust, 'helper', 'schwer → Helfer auslagern');
        assert.ok(verdict(summarize(S(300, 1, 5).slice(0, 5), 16384, 8)).notes.includes('short'), 'kurze Messung markiert');
        // ohne Electron (Handy): nur der eigene Prozess
        const q = new PerfMon({ db: app.db, tools: { host: {} } });
        const qs = q.sample(); assert.ok(qs.procs.main && qs.mem > 0 && Object.keys(qs.procs).length === 1);
        q.stop();
        // Verlauf höchstens 10
        for (let i = 0; i < 12; i++) { p.startRec('x' + i); p.tick(); p.stopRec(); await new Promise(r2 => setTimeout(r2, 2)); }
        assert.ok(p.history().length <= 10);
    } finally { p.stop(); }
});

test('8.0: Tages-Tagebuch (Welten, Begegnungen, Fotos, Puls, Notiz), VR-Pausen-Coach (Pause, Später, echte Pause, still im Schlafmodus), Diagnose ohne Geheimnisse', async () => {
    const os = require('os'), path = require('path'), fs = require('fs');
    const { openDatabase } = require('../backend/db');
    const { Diary, dayOf } = require('../backend/diary');
    const { Coach } = require('../backend/coach');
    const { Diag } = require('../backend/diag');
    const db = await openDatabase(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nx-diary-')), 'nexus.sqlite'));
    const alerts = [];
    let fps = null, sleep = false;
    const app = { db, heart: { active: true, bpm: 80 }, vrc: { account: () => ({ me: { displayName: 'Ich' } }) }, nsfw: { private: false },
        game: { state: { running: true } }, comfort: { sleep: false }, together: { eventState: () => ({ on: false }) },
        tools: { host: { vrFps: () => fps }, alert: (t, b, k, meta) => alerts.push({ t, b, meta }) },
        settings: { all: () => ({ 'ui.lang': 'de', 'int.webhook': 'https://discord.com/api/webhooks/123/abc', 'vrc.auth_token': 'TOPSECRET42', 'osc.port': 9001, 'ui.note': 'Freund usr_12345678-aaaa-bbbb-cccc-1234567890ab' }), get: k => (k === 'ui.lang' ? 'de' : '') } };
    Object.defineProperty(app.comfort, 'sleep', { get: () => sleep });
    const diary = app.diary = new Diary(app);
    // Spiel-Log eines Tages
    const base = Math.floor(new Date(2026, 10, 20, 18, 0, 0).getTime() / 1000), D = '2026-11-20';
    const ins = db.prepare('INSERT INTO game_log (user_id, ts, kind, world_id, world_name, player_id, player_name, detail, hash) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)');
    let h = 0; const ev = (dt, kind, o = {}) => ins.run(base + dt, kind, o.w || '', o.wn || '', o.p || '', o.pn || '', o.d || '', 'h' + (h++));
    ev(0, 'world_join', { w: 'wrld_a', wn: 'Lofi Café' }); ev(60, 'player_join', { p: 'usr_1', pn: 'Mira' }); ev(70, 'player_join', { pn: 'Ich' }); ev(120, 'screenshot', { d: 'C:\\Pics\\VRChat_1.png' });
    ev(1800, 'world_join', { w: 'wrld_b', wn: 'Club Nacht' }); ev(1900, 'player_join', { p: 'usr_1', pn: 'Mira' }); ev(1950, 'player_join', { p: 'usr_2', pn: 'Kai' }); ev(2000, 'avatar');
    ev(5400, 'world_join', { w: 'wrld_a', wn: 'Lofi Café' }); ev(6000, 'vrc_quit');
    const a = diary.auto(D);
    assert.deepStrictEqual(a.worlds.map(w => [w.name, w.min, w.visits]), [['Club Nacht', 60, 1], ['Lofi Café', 40, 2]], 'Welten mit Zeit, gleiche zusammengefasst');
    assert.deepStrictEqual(a.people.map(p => [p.name, p.n]), [['Mira', 2], ['Kai', 1]], 'Begegnungen ohne mich selbst');
    assert.deepStrictEqual([a.photos, a.avatars, a.play_min], [1, 1, 100]);
    // Puls minütlich, Notiz, Monat, Text
    const noon = new Date(2026, 10, 20, 19, 0).getTime();
    diary.tick(noon); app.heart.bpm = 100; diary.tick(noon + 60000); app.heart.bpm = 60; diary.tick(noon + 120000);
    const dd = (await diary.action('diary_save', { day: D, note: 'Schöner Abend mit Mira', mood: '🥳', star: '1' }));
    assert.deepStrictEqual(dd.hr, { min: 60, max: 100, avg: 80, minutes: 3 });
    assert.ok(dd.mood === '🥳' && dd.star && dd.note === 'Schöner Abend mit Mira');
    await assert.rejects(diary.action('diary_day', { day: '20.11.2026' }), /Ungültiges Datum/);
    assert.strictEqual((await diary.action('diary_save', { day: D, mood: '💩' })).mood, '', 'nur erlaubte Stimmungen');
    const m = await diary.action('diary_month', { month: '2026-11' });
    const d20 = m.days.find(x => x.day === D);
    assert.ok(m.days.length === 30 && d20.worlds === 3 && d20.photos === 1);
    const txt = (await diary.action('diary_text', { day: D })).text;
    assert.match(txt, /## 🌐 Welten\n- Club Nacht \(60 min\)/); assert.match(txt, /Mira, Kai/); assert.match(txt, /❤ Puls: Ø 80/);
    app.nsfw.private = true; assert.deepStrictEqual(diary.day(D).auto.photo_files, [], 'Privat-Modus: keine Dateipfade'); app.nsfw.private = false;
    // Coach
    const coach = app.coach = new Coach(app);
    assert.strictEqual(coach.tick(Date.now()), null, 'aus = nichts');
    await coach.action('coach_cfg', { on: '1', source: 'fps', break_min: 30, snooze_min: 10, drink: '', eyes: '', rest_min: 5 });
    const t0 = new Date(2026, 10, 21, 20, 0).getTime();
    fps = { app: 90 }; coach.tick(t0);
    assert.strictEqual(coach.tick(t0 + 29 * 60000), null);
    assert.strictEqual(coach.tick(t0 + 30 * 60000), 'break');
    const al = alerts.pop(); assert.match(al.t, /Pause/); assert.deepStrictEqual(al.meta.replies.map(r => r[0]), ['done', 'later'], 'Antwort-Knöpfe (auch Uhr)');
    assert.strictEqual(typeof al.meta.onReply, 'function'); coach.reply('later', t0 + 30 * 60000);
    assert.strictEqual(coach.tick(t0 + 35 * 60000), null, 'später = Ruhe'); 
    assert.strictEqual(coach.tick(t0 + 41 * 60000), 'break', 'nach der Schlummerzeit wieder');
    sleep = true; coach.next.brk = 0; assert.strictEqual(coach.tick(t0 + 42 * 60000), null, 'Schlafmodus: still'); sleep = false;
    // echte Pause: 6 min ohne VR
    fps = null; coach.tick(t0 + 50 * 60000); coach.tick(t0 + 56 * 60000);
    const v = diary.day(dayOf(t0)).vr;
    assert.ok(v.breaks === 1 && v.longest >= 49 && v.min >= 40, 'Pause, längste Strecke und VR-Minuten im Tagebuch: ' + JSON.stringify(v));
    fps = { app: 90 }; coach.tick(t0 + 60 * 60000); assert.strictEqual(coach.status(t0 + 61 * 60000).minutes, 1, 'Zähler neu gestartet');
    // Diagnose
    const dg = app.diag = new Diag(app);
    dg.note('tick', new Error('Fehler mit usr_12345678-aaaa-bbbb-cccc-1234567890ab'));
    const r = await dg.run({ net: false });
    const text = dg.text(r);
    assert.ok(!/TOPSECRET42|webhooks\/123|usr_12345678/.test(text), 'keine Tokens, Webhooks oder IDs im Bericht');
    assert.match(text, /vrc\.auth_token=•••/); assert.match(text, /osc\.port=9001/);
    assert.ok(r.checks.some(c => c.k === 'login' && c.st === 'ok') && r.checks.some(c => c.k === 'errors'));
    assert.match(text, /\[tick\] Fehler mit usr_…/);
    db.close();
});

test('8.0.1: Energie-Modus drosselt nur bei Akku/an (jeder N-te Takt) · Smart-Home: WLED/Home Assistant/Webhook, Token verschlüsselt, Welt/Puls/Panik/Schlaf, Privat-Modus', async () => {
    const { Energy } = require('../backend/energy');
    const { SmartHome, nameColor } = require('../backend/smarthome');
    const store = {};
    let battery = false;
    const app = { db: { setting: (k, d) => (k in store ? store[k] : d), setSetting: (k, v) => { store[k] = v; } }, tools: { host: { onBattery: () => battery } }, nsfw: { private: false }, heart: { active: true, bpm: 70 } };
    const en = app.energy = new Energy(app);
    assert.strictEqual(en.skip('x', 5000, 0), false, 'auto + Netzteil = nie drosseln');
    battery = true;
    const t = 1e6, runs = [0, 5000, 10000, 15000, 20000, 25000, 30000].map(dt => !en.skip('x', 5000, t + dt));
    assert.deepStrictEqual(runs, [true, false, false, true, false, false, true], 'Faktor 3: jeder dritte Takt');
    await en.action('energy_cfg', { mode: 'off', factor: 3, ui_eco: '1' });
    assert.strictEqual(en.skip('x', 5000, t + 31000), false, 'aus = nie drosseln, auch mit Akku');
    assert.strictEqual((await en.action('energy_status', {})).battery, true);
    // Smart-Home
    const crypt = { encrypt: s => 'enc:' + Buffer.from(s).toString('base64'), decrypt: s => Buffer.from(s.slice(4), 'base64').toString() };
    const sh = new SmartHome(app, crypt), sent = [];
    const old = globalThis.fetch;
    globalThis.fetch = async (url, o) => { sent.push({ url, body: JSON.parse(o.body), auth: (o.headers || {}).Authorization || '' }); return { ok: !url.includes('kaputt'), status: url.includes('kaputt') ? 500 : 200 }; };
    try {
        await assert.rejects(sh.action('shome_target_save', { kind: 'wled', url: 'ftp://x' }), /http/);
        await assert.rejects(sh.action('shome_target_save', { kind: 'ha', url: 'http://ha.local:8123', entity: 'switch.x', token: 't' }), /light\./);
        await assert.rejects(sh.action('shome_target_save', { kind: 'ha', url: 'http://ha.local:8123', entity: 'light.wohnzimmer' }), /Token/);
        await sh.action('shome_target_save', { kind: 'wled', url: '192.168.1.50' });
        await sh.action('shome_target_save', { kind: 'ha', url: 'http://ha.local:8123/', entity: 'light.wohnzimmer', token: 'GEHEIM-TOKEN-123' });
        await sh.action('shome_target_save', { kind: 'hook', url: 'https://example.test/hook', name: 'Mein Hook' });
        const st = await sh.action('shome_status', {});
        assert.deepStrictEqual(st.targets.map(x => [x.kind, x.url]), [['wled', 'http://192.168.1.50'], ['ha', 'http://ha.local:8123'], ['hook', 'https://example.test/hook']]);
        assert.ok(!JSON.stringify(st).includes('GEHEIM-TOKEN') && st.targets[1].has_token, 'Token nie in der Oberfläche');
        assert.ok(store.smarthome_targets.startsWith('enc:') && !store.smarthome_targets.includes('GEHEIM'), 'Token verschlüsselt gespeichert');
        // aus = nichts
        assert.strictEqual(sh.onWorld('Lofi Café'), null);
        await sh.action('shome_cfg', { on: '1', world: '1', heart: '1', panic: '1', sleep: '1', panic_color: '#ff0000', panic_bri: 100, sleep_bri: 5 });
        sent.length = 0; await sh.onWorld('Lofi Café');
        const w = sent.find(x => x.url === 'http://192.168.1.50/json/state'), ha = sent.find(x => x.url.includes('/api/services/light/turn_on')), hk = sent.find(x => x.url.includes('hook'));
        const col = nameColor('Lofi Café'), rgb = [1, 3, 5].map(i => parseInt(col.slice(i, i + 2), 16));
        assert.deepStrictEqual(w.body.seg[0].col[0], rgb, 'WLED bekommt die Weltfarbe');
        assert.ok(ha.auth === 'Bearer GEHEIM-TOKEN-123' && ha.body.entity_id === 'light.wohnzimmer' && ha.body.rgb_color.join() === rgb.join());
        assert.strictEqual(hk.body.world, 'Lofi Café');
        await sh.action('shome_map', { world: 'Lofi Café', color: '#112233' });
        app.nsfw.private = true; sent.length = 0; await sh.onWorld('LOFI CAFÉ');
        const hk2 = sent.find(x => x.url.includes('hook'));
        assert.ok(!hk2.body.world && hk2.body.color === '#112233', 'eigene Farbe; im Privat-Modus kein Weltname');
        app.nsfw.private = false;
        // Puls: nur alle 10 s und nur bei Farbwechsel
        sent.length = 0; assert.ok(sh.tickHeart(1e9)); await new Promise(r => setTimeout(r, 5));
        assert.strictEqual(sh.tickHeart(1e9 + 5000), null, 'nicht öfter als alle 10 s');
        assert.strictEqual(sh.tickHeart(1e9 + 11000), null, 'gleiche Farbe = nichts senden');
        app.heart.bpm = 150; assert.ok(sh.tickHeart(1e9 + 22000));
        // Panik und Schlaf
        sent.length = 0; await sh.onPanic();
        assert.ok(sent.some(x => x.url.endsWith('/json/state') && x.body.bri === 255 && x.body.seg[0].col[0].join() === '255,0,0'));
        assert.ok(sh.status().locked, '9.9: Panik sperrt die Regeln');
        sent.length = 0; await sh.onWorld('Andere Welt'); await sh.onSleep(true);
        assert.strictEqual(sent.length, 0, 'nach Panik wird nichts mehr gesendet');
        await sh.action('shome_unlock', {});
        sent.length = 0; await sh.onSleep(true);
        assert.ok(sent.some(x => x.url.endsWith('/json/state') && x.body.bri === Math.round(5 * 2.55)));
        // 9.9 Hue (lokale API v1, gemocktes HTTP)
        await assert.rejects(sh.action('shome_hue_pair', { url: 'http://8.8.8.8' }), /Heimnetz/);
        await assert.rejects(sh.action('shome_hue_pair', { url: 'https://192.168.1.20' }), /Heimnetz/);
        const oldF = globalThis.fetch; let pressed = false;
        globalThis.fetch = async (url, o) => url === 'http://192.168.1.20/api' ? { ok: true, json: async () => pressed ? [{ success: { username: 'HUE-SCHLUESSEL' } }] : [{ error: { type: 101 } }] } : oldF(url, o);
        await assert.rejects(sh.action('shome_hue_pair', { url: '192.168.1.20' }), /Knopf/);
        pressed = true; globalThis.fetch = async (url, o) => url === 'http://192.168.1.20/api' ? { ok: true, json: async () => [{ success: { username: 'HUE-SCHLUESSEL' } }] } : oldF(url, o);
        const hp = await sh.action('shome_hue_pair', { url: '192.168.1.20', entity: 'groups/2' });
        globalThis.fetch = oldF;
        assert.ok(!JSON.stringify(hp).includes('HUE-SCHLUESSEL') && store.smarthome_targets.startsWith('enc:'), 'Hue-Schlüssel nie in der Oberfläche, verschlüsselt gespeichert');
        sent.length = 0; await sh.apply({ event: 'test', color: '#ff0000', bri: 50 });
        const hu = sent.find(x => x.url === 'http://192.168.1.20/api/HUE-SCHLUESSEL/groups/2/action');
        assert.ok(hu && hu.body.on === true && hu.body.bri === 127 && hu.body.xy[0] > 0.6, 'Hue bekommt xy-Farbe + Helligkeit');
        sent.length = 0; await sh.apply({ event: 'test', color: '#ffffff', bri: 0 });
        assert.deepStrictEqual(sent.find(x => x.url.includes('/groups/2/action')).body, { on: false });
        await assert.rejects(sh.action('shome_target_save', { kind: 'hue', url: 'http://192.168.1.20', entity: 'scenes/1', token: 'x' }), /Gruppe oder Lampe/);
        // Fehler landen im Protokoll, nicht als Absturz
        await sh.action('shome_target_save', { kind: 'hook', url: 'https://kaputt.test/x' });
        const r = await sh.action('shome_test', {});
        assert.match(r.msg, /Fehler/); assert.ok(r.log.some(l => /HTTP 500/.test(l.m)));
    } finally { globalThis.fetch = old; }
});

test('8.0.2: Einstellungs-Abgleich (3-Wege, verschlüsselt, Konflikt 409, falsches Passwort) · Plugin-Rechte 2.0 (einzeln aus, Nutzung, alle pausieren)', async () => {
    const { SettingSync } = require('../backend/settingsync');
    // Server wie client.php sync_get/sync_put
    const srv = { rev: 0, device: '', data: '' };
    let race = 0;
    const link = { base: () => 'https://x.test', token: () => 't', req: async (m, a, b) => {
        if (a === 'sync_get') return { ok: true, rev: srv.rev, device: srv.device, data: srv.data };
        if (race) { race--; srv.rev++; }   // jemand anderes war schneller
        if (b.base !== srv.rev) throw new Error('Dashboard antwortet mit HTTP 409.');
        Object.assign(srv, { rev: srv.rev + 1, device: b.device, data: b.data }); return { ok: true, rev: srv.rev };
    } };
    const dev = (s, pass) => {
        const store = {}, set = Object.assign({}, s);
        const app = { db: { setting: (k, d) => (k in store ? store[k] : d), setSetting: (k, v) => { store[k] = v; } }, link, backup: { pass: () => pass },
            ctools: { exportSettings: () => ({ settings: Object.assign({}, set) }), importSettings: d => Object.assign(set, d.settings) } };
        return { app, set, store, sync: new SettingSync(app, null) };
    };
    const A = dev({ 'ui.theme': 'dark', 'ui.lang': 'de' }, 'pw1'), B = dev({ 'ui.theme': 'light', 'ui.lang': 'de' }, 'pw1');
    A.store.comfort_cfg = JSON.stringify({ sleep: true });
    let r = await A.sync.sync(); assert.ok(r.pushed && srv.rev === 1);
    assert.ok(!Buffer.from(srv.data, 'base64').toString('latin1').includes('dark'), 'Server sieht nur Verschlüsseltes');
    r = await B.sync.sync(); assert.ok(!r.pushed && r.pulled === 2, 'erstes Mal: der vorhandene Stand gewinnt');
    assert.strictEqual(B.set['ui.theme'], 'dark'); assert.deepStrictEqual(JSON.parse(B.store.comfort_cfg), { sleep: true });
    B.set['ui.lang'] = 'en'; A.set['ui.theme'] = 'blue';
    await A.sync.sync(); assert.strictEqual(srv.rev, 2);
    r = await B.sync.sync(); assert.ok(r.pushed);
    assert.deepStrictEqual([B.set['ui.theme'], B.set['ui.lang']], ['blue', 'en'], 'beide Änderungen bleiben');
    r = await A.sync.sync(); assert.ok(!r.pushed && A.set['ui.lang'] === 'en' && A.set['ui.theme'] === 'blue');
    // Konflikt: zwischen Holen und Hochladen ändert jemand → neu holen, dann klappt es
    A.set['ui.lang'] = 'fr';
    let once = true; const orig = link.req;
    link.req = async (m, a, b) => { if (a === 'sync_put' && once) { once = false; throw new Error('Dashboard antwortet mit HTTP 409.'); } return orig(m, a, b); };
    r = await A.sync.sync(); assert.ok(r.pushed && !once); link.req = orig;
    race = 1; A.set['ui.lang'] = 'ja'; r = await A.sync.sync(); assert.ok(r.pushed && race === 0, 'nach 409 neu geholt und hochgeladen');
    // falsches Passwort
    const C = dev({ 'ui.theme': 'x' }, 'anders');
    await assert.rejects(C.sync.sync()); assert.ok(C.sync.state().err, 'Fehler wird gemerkt');
    await assert.rejects(dev({}, '').sync.sync(), /Sicherungs-Passwort/);
    const st = await A.sync.action('sync_status', {}); assert.ok(st.has_pass && st.linked && st.rev === srv.rev);
    // Plugin-Rechte 2.0
    const { Plugins } = require('../backend/plugins');
    const settings = {}, sent = [];
    const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-plug802-'));
    const app = { db: { setting: (k, d) => (k in settings ? settings[k] : d), setSetting: (k, v) => { settings[k] = v; } }, tools: { userData: ud, host: {} },
        game: { oscSend: async (k, p) => { sent.push([k, p]); }, osc: { params: {} }, state: {}, isPrivate: () => false } };
    const P = new Plugins(app);
    const wait = ms => new Promise(res => setTimeout(res, ms));
    try {
        const ins = await P.action('plug_inspect', { example: '1' }, {});
        await P.action('plug_install', { token: ins.token }, {});
        await wait(400);
        const id = 'text-plugin';
        await P.action('plug_ui', { id, type: 'click', el: 'send', values: JSON.stringify({ text: 'eins' }) }, {}); await wait(200);
        let it = P.list().find(x => x.id === id);
        assert.deepStrictEqual(it.rights.map(x => [x.id, x.on, x.n]), [['chatbox', true, 1]], 'Nutzung wird gezählt');
        await assert.rejects(P.action('plug_perm', { id, perm: 'vrchat', on: '1' }), /nicht angefragt/, 'nur angefragte Rechte');
        r = await P.action('plug_perm', { id, perm: 'chatbox', on: '0' }); await wait(400);
        it = r.items.find(x => x.id === id); assert.ok(!it.rights[0].on);
        sent.length = 0;
        await P.action('plug_ui', { id, type: 'click', el: 'send', values: JSON.stringify({ text: 'zwei' }) }, {}).catch(() => {}); await wait(200);
        assert.strictEqual(sent.length, 0, 'entzogenes Recht greift sofort');
        await P.action('plug_perm', { id, perm: 'chatbox', on: '1' }); await wait(400);
        r = await P.action('plug_pause_all', { on: '1' }); await wait(200);
        assert.ok(r.paused && settings.plugins_paused === '1');
        assert.notStrictEqual(P.list().find(x => x.id === id).status, 'running', 'pausiert');
        P.start(); await wait(300); assert.notStrictEqual(P.list().find(x => x.id === id).status, 'running', 'bleibt nach Neustart pausiert');
        assert.strictEqual((await P.action('plug_list', {})).paused, true);
        r = await P.action('plug_pause_all', { on: '0' }); await wait(400);
        assert.strictEqual(P.list().find(x => x.id === id).status, 'running');
    } finally { P.stop(); await wait(300); }
});

test('8.0.3: App-Sprachbefehle – Weckwort, Panik auch ohne, Seiten/Knöpfe/OBS per Name, Prüfen löst nichts aus, nie in die Chatbox', async () => {
    const { VoiceCmd } = require('../backend/voicecmd');
    const store = {}, did = [];
    const app = { db: { setting: (k, d) => (k in store ? store[k] : d), setSetting: (k, v) => { store[k] = v; } },
        nsfw: { private: false, panic: async () => { did.push('panic'); return {}; } }, nsfwsafe: { onSpeech: () => false, setPrivate: on => { did.push('private:' + on); app.nsfw.private = on; return on; } },
        coach: { breakTaken: () => did.push('break') }, smarthome: { apply: async s => { did.push('light:' + s.bri); return { sent: 1, failed: 0 }; } },
        post: async q => { did.push('status:' + q.status); return {}; }, obs: { status: () => ({ scenes: ['Just Chatting', 'BRB Pause'] }), scene: async n => did.push('scene:' + n) },
        buttons: { cfg: () => ({ pages: [{ buttons: [{ id: 'b1', label: 'Beschäftigt' }, { id: 'b2', label: 'Ohren wackeln' }] }] }), run: async id => { did.push('btn:' + id); return {}; } },
        game: { osc: {}, oscSend: async () => {} } };
    const v = new VoiceCmd(app);
    assert.strictEqual(await v.handle('Nexus Panik'), null, 'aus = nichts');
    await v.action('vcmd_cfg', { on: '1' });
    assert.strictEqual(await v.handle('Ich habe heute Pause gemacht'), null, 'ohne Weckwort kein Befehl');
    let r = await v.handle('Hey Nexus, öffne die Freunde!'); assert.strictEqual(r.tab, 'friends');
    r = await v.handle('Panik!'); assert.strictEqual(r.id, 'panic', 'Panik auch ohne Weckwort');
    assert.strictEqual(await v.handle('das war echt keine panik heute abend bei uns'), null, 'langer Satz mit „Panik“ löst nichts aus');
    await v.handle('nexus privat an'); await v.handle('Nexus Pause.'); await v.handle('Nexus Licht aus'); await v.handle('Nexus Status beschäftigt');
    await v.handle('Nexus Szene brb'); await v.handle('Nexus Knopf Ohren');
    assert.deepStrictEqual(did, ['panic', 'private:true', 'break', 'light:0', 'status:busy', 'scene:BRB Pause', 'btn:b2']);
    r = await v.handle('Nexus Szene Gibtsnicht'); assert.match(r.msg, /nicht gefunden/);
    r = await v.handle('Nexus tanz mal'); assert.strictEqual(r.id, 'unknown'); assert.match(r.msg, /Hilfe/);
    did.length = 0; r = await v.action('vcmd_try', { text: 'Nexus Panik' }); assert.match(r.msg, /Panik/); assert.deepStrictEqual(did, [], 'Prüfen löst nichts aus');
    await assert.rejects(v.action('vcmd_cfg', { wake: 'a' }), /Weckwort/);
    await v.action('vcmd_cfg', { wake: 'Hallo Geist', panic_any: '0' });
    assert.strictEqual(await v.handle('Panik'), null, 'ohne Weckwort aus');
    assert.strictEqual((await v.handle('hallo geist pause')).id, 'break');
    // Einbindung in die Spracherkennung: Befehl geht nie in die Chatbox
    const { Speech } = require('../backend/speech');
    const chat = [];
    const sp = Object.create(Speech.prototype);
    sp.app = Object.assign({}, app, { voicecmd: v, game: { oscSend: async (k, p) => { if (k === 'chatbox') chat.push(p.text); }, osc: {} } });
    sp.cfg = () => ({ log: false, typing: false, cmd_only: true, prefix: '' }); sp.recognize = async () => ({ text: 'Hallo Geist, öffne Tagebuch' });
    r = await sp.action('speech_transcribe', { audio: Buffer.alloc(2000).toString('base64') });
    assert.ok(r.tab === 'diary' && !chat.length && /tagebuch/i.test(r.msg), JSON.stringify(r));
    sp.recognize = async () => ({ text: 'Hallo zusammen' });
    r = await sp.action('speech_transcribe', { audio: Buffer.alloc(2000).toString('base64') });
    assert.deepStrictEqual(chat, ['Hallo zusammen'], 'normale Sätze gehen weiter in die Chatbox');
});

test('8.0.4: Heimnetz-Abgleich PC ↔ Laptop (Kopplung per Code als „PC“, nur Abgleich erlaubt, verschlüsselt, 3-Wege) · VRChat-Ordner unter Linux/Steam Deck (Proton)', async () => {
    const { NexusApp } = require('../backend/app');
    const P = require('../backend/platform');
    // Linux / Steam Deck: Proton-Präfix in einer zweiten Bibliothek (SD-Karte)
    const files = new Set(['/home/deck/.local/share/Steam', '/home/deck/.local/share/Steam/steamapps/libraryfolders.vdf', '/run/media/mmcblk0p1/steamapps/compatdata/438100/pfx/drive_c/users/steamuser/AppData/LocalLow/VRChat/VRChat']);
    const vdf = '"libraryfolders"\n{\n "0" { "path" "/home/deck/.local/share/Steam" }\n "1" { "path" "/run/media/mmcblk0p1" }\n}';
    const o = { platform: 'linux', home: '/home/deck', env: { SteamDeck: '1' }, exists: f => files.has(f), read: () => vdf };
    assert.strictEqual(P.vrchatDir(o), '/run/media/mmcblk0p1/steamapps/compatdata/438100/pfx/drive_c/users/steamuser/AppData/LocalLow/VRChat/VRChat');
    assert.deepStrictEqual([P.info(o).label, P.info({ platform: 'darwin' }).vrchat, P.info({ platform: 'win32', env: { USERPROFILE: 'C:\\U' }, home: 'C:\\U' }).label], ['Steam Deck', false, 'Windows']);
    assert.ok(P.vrchatDir({ platform: 'linux', home: '/h', env: {}, exists: () => false }).includes('compatdata/438100'), 'Vorschlag auch ohne gefundenen Ordner');
    // zwei Apps: Zentrale (Uhr/Handy-Verbindung an) und Laptop
    const crypt = { encrypt: s => s, decrypt: s => s };
    const mk = async () => { const a = new NexusApp({ db: await openDatabase(null), crypt, noTimers: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-ls-')) } }); a.game.osc.stopListen(); a.tools.alert = () => {}; a.vrc.account = () => ({ vrc_id: 'usr_x', display_name: 'Luna' }); a.backup.setPass('gemeinsam-123'); return a; };
    const hub = await mk(), lap = await mk();
    const PORT = 18000 + Math.floor(Math.random() * 800);
    try {
        await hub.post({ act: 'watch_cfg', on: '1', port: String(PORT) }, {});
        for (let i = 0; i < 50 && !hub.watch.server.listening; i++) await U.sleep(10);
        assert.strictEqual((await hub.post({ act: 'lsync_status' }, {})).role, 'hub');
        assert.strictEqual((await lap.post({ act: 'lsync_status' }, {})).role, 'off');
        await assert.rejects(lap.post({ act: 'lsync_pair', addr: '127.0.0.1:' + PORT, pin: '12' }, {}), /6-stellig/);
        let r = await lap.post({ act: 'lsync_pair', addr: '127.0.0.1:' + PORT, pin: hub.watch.pin }, {});
        assert.ok(r.role === 'peer' && r.pc === 'Luna', JSON.stringify(r));
        assert.ok(hub.watch.cfg().devices.some(d => d.kind === 'pc'));
        // gekoppelter PC darf nichts außer Abgleich
        const ls = JSON.parse(lap.db.setting('lansync', '{}')), tok = { id: ls.id, key: Buffer.from(ls.key, 'base64') };
        assert.ok(!ls.token && tok.key.length === 32, '9.4: ausgehandelter Schlüssel statt Klartext-Token');
        const nx = nxlClient('http://127.0.0.1:' + PORT), call = (p, body) => nx(p, body, tok).then(x => x.status);
        assert.strictEqual(await call('/watch/act', { act: 'nsfw_panic' }), 403);
        assert.strictEqual(await call('/watch/action', { a: 'chat' }), 403);
        // Abgleich: Zentrale zuerst, dann Laptop übernimmt; dann je eine Änderung auf beiden Seiten
        hub.ctools.importSettings({ settings: { 'ui.theme': 'snow', 'ui.zoom': 110 } });
        lap.ctools.importSettings({ settings: { 'ui.theme': 'midnight' } });
        r = await hub.post({ act: 'lsync_now' }, {}); assert.match(r.msg, /hochgeladen/);
        assert.ok(!hub.db.setting('lansync_blob', '').includes('snow'), 'Zentrale speichert nur Verschlüsseltes');
        r = await lap.post({ act: 'lsync_now' }, {});
        assert.strictEqual(lap.settings.all()['ui.theme'], 'snow', 'erster Abgleich: Stand der Zentrale');
        lap.ctools.importSettings({ settings: { 'ui.zoom': 125 } });
        hub.ctools.importSettings({ settings: { 'ui.theme': 'neon' } });
        await lap.post({ act: 'lsync_now' }, {});
        await hub.post({ act: 'lsync_now' }, {});
        await lap.post({ act: 'lsync_now' }, {});
        assert.deepStrictEqual([hub.settings.all()['ui.theme'], hub.settings.all()['ui.zoom'], lap.settings.all()['ui.theme'], lap.settings.all()['ui.zoom']], ['neon', 125, 'neon', 125]);
        // falsches Passwort auf dem Laptop → Fehler, nichts kaputt
        lap.backup.setPass('anderes-pw-99');
        await assert.rejects(lap.post({ act: 'lsync_now' }, {}));
        assert.strictEqual(hub.settings.all()['ui.theme'], 'neon');
        r = await lap.post({ act: 'lsync_unpair' }, {}); assert.strictEqual(r.role, 'off');
    } finally { hub.watch.stop(); }
});

test('8.2: Notfall-Stopp auf allen gekoppelten PCs (Laptop → Zentrale sofort, Zentrale → Laptop beim nächsten Blick, keine alten Paniken, kein Echo)', async () => {
    const { NexusApp } = require('../backend/app');
    const crypt = { encrypt: s => s, decrypt: s => s };
    const mk = async () => { const a = new NexusApp({ db: await openDatabase(null), crypt, noTimers: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-lp-')) } }); a.game.osc.stopListen(); a.tools.alert = () => {}; a.vrc.account = () => ({ vrc_id: 'usr_x', display_name: 'Luna' }); return a; };
    const hub = await mk(), lap = await mk();
    const PORT = 18000 + Math.floor(Math.random() * 800);
    try {
        await hub.post({ act: 'watch_cfg', on: '1', port: String(PORT) }, {});
        for (let i = 0; i < 50 && !hub.watch.server.listening; i++) await U.sleep(10);
        await lap.post({ act: 'lsync_pair', addr: '127.0.0.1:' + PORT, pin: hub.watch.pin }, {});
        const hubCalls = [], lapCalls = [];
        const origHub = hub.nsfw.panic.bind(hub.nsfw);
        hub.nsfw.panic = async (o = {}) => { hubCalls.push(o); return { ok: true }; };
        // alte Panik auf der Zentrale wird beim ersten Blick nicht nachgeholt
        hub.lansync.markPanic();
        assert.strictEqual(await lap.lansync.panicCheck(), false);
        // Panik am Laptop (echte Funktion) → Zentrale sofort, ohne Echo zurück
        const origLap = lap.nsfw.panic.bind(lap.nsfw);
        let r = await origLap();
        assert.match(r.msg, /Panik/);
        for (let i = 0; i < 50 && !hubCalls.length; i++) await U.sleep(10);
        assert.deepStrictEqual(hubCalls, [{ remote: true }], 'Zentrale stoppt mit');
        lap.nsfw.panic = async (o = {}) => { lapCalls.push(o); return { ok: true }; };
        assert.strictEqual(await lap.lansync.panicCheck(), false, 'eigene Panik kommt nicht als Echo zurück');
        // Panik an der Zentrale (echte Funktion) → Laptop beim nächsten Blick
        await U.sleep(5);
        r = await origHub();
        for (let i = 0; i < 50 && hub.lansync.panicAt() <= 0; i++) await U.sleep(10);
        assert.strictEqual(await lap.lansync.panicCheck(), true);
        assert.deepStrictEqual(lapCalls, [{ remote: true }]);
        assert.strictEqual(await lap.lansync.panicCheck(), false, 'nur einmal');
        // nur gekoppelte PCs dürfen auslösen
        const st = await fetch('http://127.0.0.1:' + PORT + '/watch/panic', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"op":"fire"}' }).then(x => x.status);
        assert.strictEqual(st, 401);
        // ausgelöst von einem anderen PC → Hinweis in der Meldung
        lap.nsfw.panic = origLap;
        r = await lap.nsfw.panic({ remote: true }); assert.match(r.msg, /gekoppelten PC/);
    } finally { hub.watch.stop(); lap.lansync.stop(); hub.lansync.stop(); }
});

test('8.2: Geräte-Hub (dieser PC, Uhr mit Akkustand aus der Kopfzeile, Puls-Quelle, Spielzeug nur mit 18+-Sicht, Warnung bei wenig Akku)', async () => {
    const { NexusApp } = require('../backend/app');
    const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-dh-')) } });
    app.game.osc.stopListen(); app.tools.alert = () => {};
    const PORT = 18000 + Math.floor(Math.random() * 800);
    try {
        await app.post({ act: 'watch_cfg', on: '1', port: String(PORT) }, {});
        for (let i = 0; i < 50 && !app.watch.server.listening; i++) await U.sleep(10);
        const nx = nxlClient('http://127.0.0.1:' + PORT);
        const w = (await nx('/watch/pair', { pin: app.watch.pin, name: 'Galaxy Watch' })).j;
        assert.ok(w.token, JSON.stringify(w));
        let r = await app.post({ act: 'devhub_list' }, {});
        assert.strictEqual(r.devices[0].name, 'Dieser PC');
        let watch = r.devices.find(x => x.kind === 'watch');
        assert.ok(watch && watch.battery === null && !watch.low);
        await nx('/watch/state', undefined, w.token, { 'X-Nexus-Battery': '14' });
        await nx('/watch/state', undefined, w.token, { 'X-Nexus-Battery': '999' });   // Unsinn wird ignoriert
        r = await app.post({ act: 'devhub_list' }, {});
        watch = r.devices.find(x => x.kind === 'watch');
        assert.ok(watch.online && watch.battery === 14 && watch.low && r.low === 1, JSON.stringify(watch));
        // Spielzeug erscheint nur mit 18+-Sicht
        const fakeToys = { status: () => ({ devices: [{ index: 0, name: 'Lush', label: 'Lush', battery: 80, out: 0 }] }) };
        const realToys = app.toys; app.toys = fakeToys;
        app.nsfwVisible = () => false; assert.ok(!(await app.post({ act: 'devhub_list' }, {})).devices.some(x => x.kind === 'toy'));
        app.nsfwVisible = () => true; r = await app.post({ act: 'devhub_list' }, {});
        assert.ok(r.devices.some(x => x.kind === 'toy' && x.battery === 80 && !x.low));
        app.toys = realToys;
        await assert.rejects(app.post({ act: 'devhub_nope' }, {}), /Unbekannt/);
        // 8.2: 🔞 je Gerät ausblenden – Panik, Safeword und Stopp bleiben immer erlaubt
        grant18(app);
        const ph = (await nx('/watch/pair', { pin: app.watch.pin, name: 'Handy', kind: 'phone' })).j;
        const pid = app.watch.cfg().devices.find(d => d.kind === 'phone').id;
        const req = (tok, p, body) => nx(p, body, tok);
        let s1 = await req(ph.token, '/watch/state');
        assert.strictEqual(s1.j.nsfw, app.nsfw.access().unlocked, 'vorher wie am PC');
        r = await app.post({ act: 'watch_dev_nsfw', id: pid, on: '0' }, {});
        assert.ok(/ausgeblendet/.test(r.msg) && r.devices.find(d => d.id === pid).nsfw === false && r.devices.find(d => d.kind === 'watch').nsfw === true);
        s1 = await req(ph.token, '/watch/state'); assert.ok(s1.j.nsfw === false && s1.j.toys === null && /ausgeblendet/.test(s1.j.nsfw_reason));
        s1 = await req(ph.token, '/watch/act', { act: 'toys_set', data: { level: '50' } }); assert.ok(s1.status >= 400 && /ausgeblendet/.test(s1.j.error), JSON.stringify(s1));
        s1 = await req(ph.token, '/watch/act', { act: 'toys_stop', data: { device: 'all' } }); assert.ok(s1.status === 200 || !/ausgeblendet/.test(s1.j.error), 'Stopp geht immer: ' + JSON.stringify(s1));
        s1 = await req(ph.token, '/watch/action', { a: 'consent', light: 'green' }); assert.ok(s1.status >= 400 && /ausgeblendet/.test(s1.j.error));
        s1 = await req(w.token, '/watch/state'); assert.strictEqual(s1.j.nsfw, app.nsfw.access().unlocked, 'die Uhr ist nicht betroffen');
        r = await app.post({ act: 'watch_dev_nsfw', id: pid, on: '1' }, {}); assert.ok(r.devices.find(d => d.id === pid).nsfw);
        await assert.rejects(app.post({ act: 'watch_dev_nsfw', id: 'nope', on: '0' }, {}), /nicht gefunden/);
        // 8.2: Schüttel-Geste – Einstellung am PC, die Uhr bekommt sie im Zustand
        s1 = await req(w.token, '/watch/state'); assert.strictEqual(s1.j.shake, 'off', 'aus ab Werk');
        r = await app.post({ act: 'watch_cfg', shake: 'safeword' }, {}); assert.strictEqual(r.cfg.shake, 'safeword');
        s1 = await req(w.token, '/watch/state'); assert.strictEqual(s1.j.shake, 'safeword');
        await assert.rejects(app.post({ act: 'watch_cfg', shake: 'rm -rf' }, {}), /Geste/);
        await app.post({ act: 'watch_cfg', shake: 'off' }, {});
    } finally { app.watch.stop(); }
});

test('8.0.5: Gesundheit (7/30 Tage, Pausen pro Stunde, Schritte, Trend, Hinweise, CSV) · Uhr: Schritte & Zifferblätter', async () => {
    const { NexusApp } = require('../backend/app');
    const { dayOf } = require('../backend/diary');
    const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-h-')) } });
    app.game.osc.stopListen();
    let r = await app.post({ act: 'health_summary', range: '7' }, {});
    assert.strictEqual(r.days.length, 7); assert.match(r.tips[0], /Noch keine Daten/);
    const D = 86400000, now = Date.now();
    // 3 Spieltage in dieser Woche, wenig Pausen, ein langer Tag; Schritte von der Uhr
    for (const [ago, vr, br, longest, steps] of [[0, 200, 1, 150, 2500], [1, 400, 1, 200, 1800], [2, 380, 0, 380, 0]]) {
        const t = now - ago * D; app.diary.addVr(vr, t); for (let i = 0; i < br; i++) app.diary.addBreak(longest, t); app.diary.stretch(longest, t); if (steps) app.diary.setSteps(steps, t);
    }
    app.diary.setSteps(100, now); assert.strictEqual(app.diary.day(dayOf(now)).steps, 2500, 'Schritte nur steigend');
    app.diary.addVr(60, now - 9 * D);   // Woche davor: wenig
    r = await app.post({ act: 'health_summary', range: '7' }, {});
    const t = r.totals;
    assert.deepStrictEqual([t.vr_total, t.play_days, t.breaks, t.longest, t.steps_avg, t.steps_days], [980, 3, 2, 380, 2150, 2]);
    assert.strictEqual(t.breaks_per_h, 0.1);
    assert.ok(t.vr_trend > 100, 'Trend gegen die Woche davor');
    assert.ok(r.tips.some(x => /Pause/.test(x)) && r.tips.some(x => /Schritte/.test(x)) && r.tips.some(x => /6 h/.test(x)), r.tips.join(' | '));
    assert.strictEqual((await app.post({ act: 'health_summary', range: '30' }, {})).days.length, 30);
    assert.strictEqual((await app.post({ act: 'health_summary', range: '5' }, {})).range, 7, 'nur 7/30/90');
    const csv = (await app.post({ act: 'health_csv', range: '7' }, {})).csv.trim().split('\n');
    assert.strictEqual(csv.length, 8); assert.ok(csv[7].startsWith(dayOf(now) + ';200;1;'));
    // Uhr: Zifferblatt + Gesundheit im Status
    await app.post({ act: 'watch_cfg', face: 'analog' }, {});
    await assert.rejects(app.post({ act: 'watch_cfg', face: 'nope' }, {}), /Zifferblatt/);
    const st = app.watch.state();
    assert.strictEqual(st.look.face, 'analog');
    assert.deepStrictEqual([st.health.vr, st.health.breaks, st.health.steps], [200, 1, 2500]);
    await app.watch.action('steps', { steps: 4321 }, { kind: 'watch' });
    assert.strictEqual(app.health.today().steps, 4321, 'Schritte von der Uhr');
    assert.ok(app.watch.status().faces.stats);
});

test('8.0.5: Eigene Themes (nur Hex-Farben, Kontrast, Teilen per Code) · Themes-Marktplatz (signiert, gleicher Schlüssel wie Plugins, ungültige übersprungen) · Handmenü-Befehle', async () => {
    const { Themes, validate } = require('../backend/themes');
    const crypto = require('crypto');
    const store = {};
    const app = { db: { setting: (k, d) => (k in store ? store[k] : d), setSetting: (k, v) => { store[k] = v; } } };
    const th = new Themes(app);
    const good = { id: 'Lavender-Dream', name: 'Lavender <b>Dream</b>', scheme: 'dark', colors: { bg: '#0A0710', panel: '#161022', accent: '#ff7ad9', text: '#f3eaff', muted: '#9a8fb3' } };
    assert.strictEqual(validate(good).id, 'lavender-dream');
    assert.strictEqual(validate(good).name, 'Lavender bDream/b', 'keine spitzen Klammern');
    assert.throws(() => validate(Object.assign({}, good, { colors: Object.assign({}, good.colors, { bg: 'red;}body{x' }) })), /#rrggbb/);
    assert.throws(() => validate(Object.assign({}, good, { colors: Object.assign({}, good.colors, { '--x': '#000000' }) })), /Unbekannter/);
    assert.throws(() => validate(Object.assign({}, good, { colors: Object.assign({}, good.colors, { text: '#111111' }) })), /Kontrast/);
    let r = await th.action('theme_save', { theme: JSON.stringify(good), use: '1' });
    assert.strictEqual(r.active, 'lavender-dream');
    const code = (await th.action('theme_code', { id: 'lavender-dream' })).code;
    assert.ok(code.startsWith('NXT1.'));
    await th.action('theme_del', { id: 'lavender-dream' }); assert.strictEqual(th.activeId(), '', 'gelöschtes aktives Theme → eingebautes');
    r = await th.action('theme_import', { code }); assert.strictEqual(r.active, 'lavender-dream');
    await assert.rejects(th.action('theme_import', { code: 'NXT1.kaputt' }), /beschädigt|gültig/);
    // Marktplatz: signierter Katalog
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    const raw = publicKey.export({ type: 'spki', format: 'der' }).slice(-32).toString('base64');
    const mk = themes => { const index = JSON.stringify({ format: 1, kind: 'themes', generated: 1, themes }); return { index, sig: crypto.sign(null, Buffer.from(index), privateKey).toString('base64'), key: raw }; };
    const pings = [];
    let body = mk([Object.assign({}, good, { id: 'ocean-night', name: 'Ocean Night', installs: 5 }), { id: 'evil', name: 'Evil', colors: { bg: 'url(x)', panel: '#000000', accent: '#ffffff', text: '#ffffff', muted: '#888888' } }]);
    th.fetch = async (u) => { if (u.includes('api=got')) { pings.push(u); return { ok: true }; } return { ok: true, json: async () => body }; };
    r = await th.action('theme_market', { refresh: '1' });
    assert.deepStrictEqual(r.items.map(x => x.id), ['ocean-night'], 'ungültiges Theme übersprungen');
    assert.strictEqual(store.market_key, raw, 'Schlüssel gemerkt (gemeinsam mit dem Plugin-Marktplatz)');
    r = await th.action('theme_install', { id: 'ocean-night' });
    assert.ok(r.active === 'ocean-night' && th.list()[0].from === 'market');
    await new Promise(res => setTimeout(res, 10)); assert.ok(pings[0].includes('id=ocean-night'));
    const other = crypto.generateKeyPairSync('ed25519');
    body = (() => { const index = JSON.stringify({ format: 1, kind: 'themes', themes: [] }); return { index, sig: crypto.sign(null, Buffer.from(index), other.privateKey).toString('base64'), key: other.publicKey.export({ type: 'spki', format: 'der' }).slice(-32).toString('base64') }; })();
    await assert.rejects(th.action('theme_market', { refresh: '1' }), /Signaturschlüssel hat sich geändert/);
    body = Object.assign(mk([]), { sig: Buffer.alloc(64).toString('base64') });
    await assert.rejects(th.action('theme_market', { refresh: '1' }), /Signatur ungültig/);
    // Handmenü: nur feste eingebaute Befehle
    const { VoiceCmd } = require('../backend/voicecmd');
    const did = [];
    const v = new VoiceCmd({ db: app.db, coach: { breakTaken: () => did.push('break') }, nsfw: { private: false, panic: async () => did.push('panic') } });
    assert.strictEqual((await v.action('vcmd_run', { id: 'break' })).id, 'break');
    await assert.rejects(v.action('vcmd_run', { id: 'open' }), /Unbekannt/);
    await assert.rejects(v.action('vcmd_run', { id: 'rm -rf' }), /Unbekannt/);
    assert.deepStrictEqual(did, ['break']);
});

test('8.0.18: Antwort der Webseite kein JSON – verständliche Meldung mit Server/HTTP-Status, PHP-Hinweis davor wird übergangen, Konto wiederholt kurze Aussetzer', async () => {
    const servers = require('../backend/servers');
    const mk = (status, body) => ({ status, url: 'https://ghostnode-labs.dev/nexusacct.php?a=me', ok: status < 400, text: async () => body });
    const off = async () => { throw new Error('offline'); };
    assert.deepStrictEqual(await servers.readJson(mk(200, '{"ok":true}'), 'nexusacct.php', off), { ok: true });
    assert.deepStrictEqual(await servers.readJson(mk(200, '<br />\n<b>Deprecated</b>: x in y on line 1<br />\n{"account":{"name":"A"}}'), 'nexusacct.php', off), { account: { name: 'A' } }, 'PHP-Hinweis vor dem JSON');
    assert.match((await servers.readJson(mk(500, ''), 'nexusacct.php', off)).error, /Serverfehler auf der Webseite \(ghostnode-labs\.dev, HTTP 500\)/);
    assert.match((await servers.readJson(mk(403, '<html>Blocked</html>'), 'nexusacct.php', off)).error, /blockiert.*HTTP 403/);
    assert.match((await servers.readJson(mk(404, '<html>Plesk</html>'), 'nexusacct.php', off)).error, /nexusacct\.php fehlt auf der Webseite/);
    assert.match((await servers.readJson(mk(200, '<html>Standardseite</html>'), 'nexusacct.php', off)).error, /kein JSON \(ghostnode-labs\.dev, HTTP 200\)/);
    assert.deepStrictEqual(await servers.readJson({ status: 200, json: async () => ({ a: 1 }) }, 'x', off), { a: 1 }, 'ältere Antwort-Objekte ohne text()');
    // Konto: erst leere 500er (Webseite wird gerade aktualisiert), dann JSON → klappt ohne Fehlermeldung
    const Account = require('../backend/account');
    const acc = new (Account.Account || Account)({ db: { setting: () => '', setSetting() {} }, vrc: { account: () => null } }, { decrypt: () => '{}', encrypt: s => s });
    const realFetch = global.fetch; let n = 0;
    global.fetch = async (u) => (!/nexusacct/.test(String(u)) ? mk(503, '') : ++n === 1 ? mk(500, '') : mk(200, '{"token":"t","account":{"vrc_id":"usr_x"}}'));   // nur Konto-Aufrufe zählen (Hintergrund-Abrufe anderer Tests nicht)
    try {
        const d = await acc.call('register', { vrc_id: 'usr_x' });
        assert.strictEqual(d.token, 't'); assert.strictEqual(n, 2, 'genau einmal wiederholt');
        n = 0; global.fetch = async (u) => { if (!/nexusacct/.test(String(u))) return mk(503, ''); n++; return mk(500, ''); };
        await assert.rejects(acc.call('register', {}), /Serverfehler auf der Webseite/); assert.strictEqual(n, 2, 'nicht endlos');
        n = 0; global.fetch = async (u) => { if (!/nexusacct/.test(String(u))) return mk(503, ''); n++; return mk(400, '{"error":"Ungültige VRChat-User-ID."}'); };
        await assert.rejects(acc.call('register', {}), /Ungültige VRChat-User-ID/); assert.strictEqual(n, 1, 'echte Fehler nicht wiederholen');
    } finally { global.fetch = realFetch; }
});

test('8.0.19: Uhren-Installer per ADB – adb laden (nur adb entpackt), koppeln/verbinden prüfen Eingaben, nur Uhren, neueste Uhr-APK aus dem Release, Signatur-Fehler verständlich', async () => {
    const fs = require('fs'), os = require('os'), path = require('path');
    const { writeZip, readZip } = require('../backend/nxp');
    const { WatchInstall } = require('../backend/watchinstall');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-adb-'));
    const calls = [];
    let installOut = 'Performing Streamed Install\nSuccess';
    const exec = async (file, args) => {
        calls.push(args.join(' '));
        if (args[0] === 'devices') return { code: 0, out: 'List of devices attached\n192.168.1.50:41234 device product:x model:Pixel_Watch_2 device:y\nRFAB12 device model:Pixel_8\n' };
        if (args[0] === 'pair') return { code: 0, out: 'Successfully paired to 192.168.1.50:37123 [guid=adb-x]' };
        if (args[0] === 'connect') return { code: 0, out: 'connected to ' + args[1] };
        if (args.includes('getprop')) return { code: 0, out: args[1] === 'RFAB12' ? 'phone\n' : 'nosdcard,watch\n' };
        if (args.includes('install')) return { code: 0, out: installOut };
        return { code: 0, out: '' };
    };
    const apk = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(4000)]);
    const zip = writeZip({ 'platform-tools/adb': Buffer.from('#!adb'), 'platform-tools/fastboot': Buffer.from('fb'), 'platform-tools/NOTICE.txt': Buffer.from('n') });
    const rel = [{ tag_name: 'vrc-nexus-v8.0.18', assets: [{ name: 'VRC-Nexus-Watch-8.0.18-wearos.apk', browser_download_url: 'https://github.com/ghostnode-labs/vrc_nexus/releases/download/vrc-nexus-v8.0.18/VRC-Nexus-Watch-8.0.18-wearos.apk', size: apk.length }] },
        { tag_name: 'vrc-nexus-v8.0.9', assets: [{ name: 'VRC-Nexus-Watch-8.0.9-wearos.apk', browser_download_url: 'https://github.com/ghostnode-labs/vrc_nexus/releases/download/x/VRC-Nexus-Watch-8.0.9-wearos.apk', size: 10 }] },
        { tag_name: 'pre', prerelease: true, assets: [{ name: 'VRC-Nexus-Watch-9.0.0-wearos.apk', browser_download_url: 'https://evil.example/a.apk' }] }];
    const fetched = [];
    const fetchFn = async (u) => { fetched.push(u);
        if (u.includes('dl.google.com')) return { ok: true, status: 200, arrayBuffer: async () => zip };
        if (u.includes('/releases?')) return { ok: true, status: 200, json: async () => rel };
        if (u.endsWith('8.0.18-wearos.apk')) return { ok: true, status: 200, arrayBuffer: async () => apk };
        throw new Error('unerwartet ' + u); };
    // 8.1.1: Zifferblatt im gleichen Release
    rel[0].assets.push({ name: 'VRC-Nexus-WatchFace-8.0.18-wearos.apk', browser_download_url: 'https://github.com/ghostnode-labs/vrc_nexus/releases/download/vrc-nexus-v8.0.18/VRC-Nexus-WatchFace-8.0.18-wearos.apk', size: apk.length });
    const savedPath = process.env.PATH; process.env.PATH = dir;   // kein System-adb
    // 8.1.1: auch die Android-SDK-Variablen ausblenden – GitHubs Build-Rechner hat adb unter ANDROID_HOME (Test schlug dort fehl, kein Release seit 8.0.19)
    const savedEnv = {}; for (const k of ['ADB', 'ANDROID_HOME', 'ANDROID_SDK_ROOT', 'HOME', 'USERPROFILE']) { savedEnv[k] = process.env[k]; delete process.env[k]; }
    process.env.HOME = dir; process.env.USERPROFILE = dir;
    try {
        const w = new WatchInstall(null, { exec, fetch: fetchFn, dir, platform: 'linux' });
        let st = await w.action('watch_adb_status');
        assert.strictEqual(st.adb, '', 'ohne adb'); await assert.rejects(w.action('watch_adb_pair', { addr: '192.168.1.50:37123', code: '123456' }), /adb fehlt/);
        st = await w.action('watch_adb_get');
        assert.strictEqual(st.adb, 'eigene'); assert.ok(fs.existsSync(path.join(dir, 'platform-tools', 'adb')));
        assert.ok(!fs.existsSync(path.join(dir, 'platform-tools', 'fastboot')), 'nur adb entpackt');
        assert.deepStrictEqual(st.devices.map(d => d.model), ['Pixel Watch 2', 'Pixel 8']);
        for (const bad of [['192.168.1.50', '123456'], ['192.168.1.50:37123; rm -rf /', '123456'], ['192.168.1.50:37123', '12a456'], ['999.1.1.1:5555', '123456']])
            await assert.rejects(w.action('watch_adb_pair', { addr: bad[0], code: bad[1] }), /Adresse|Kopplungscode/, bad.join(' '));
        assert.match((await w.action('watch_adb_pair', { addr: '192.168.1.50:37123', code: '123 456' })).msg, /gekoppelt/);
        assert.match((await w.action('watch_adb_connect', { addr: '192.168.1.50:41234' })).msg, /verbunden/);
        await assert.rejects(w.action('watch_adb_install', { serial: 'RFAB12' }), /keine Wear-OS-Uhr/, 'Handy wird nicht angefasst');
        await assert.rejects(w.action('watch_adb_install', { serial: 'a b' }), /Gerät wählen/);
        st = await w.action('watch_adb_install', { serial: '192.168.1.50:41234' });
        assert.match(st.msg, /8\.0\.18/, 'neueste stabile Version, kein Vorab-Release');
        assert.ok(calls.some(c => /^-s 192\.168\.1\.50:41234 install -r .*nexus-watch\.apk$/.test(c)));
        assert.ok(calls.some(c => /^-s 192\.168\.1\.50:41234 install -r .*nexus-face\.apk$/.test(c)), 'Zifferblatt mitinstalliert');
        assert.ok(calls.some(c => c.includes('DEBUG_SURFACE') && c.includes('set-watchface') && c.includes('dev.ghostnode.nexuswatch.face')), 'als aktives Zifferblatt gesetzt');
        assert.ok(st.log.some(l => /Zifferblatt/.test(l)), 'Hinweis im Protokoll');
        assert.ok(!fetched.some(u => u.includes('evil')));
        // 8.2: Kacheln per ADB hinzufügen – nur eigene Kacheln, nur Uhren, 🔞-Kachel nur auf Wunsch
        st = await w.action('watch_adb_tiles', { serial: '192.168.1.50:41234' });
        assert.match(st.msg, /2 Kachel/);
        assert.ok(calls.some(c => c.includes('add-tile') && c.endsWith('dev.ghostnode.nexuswatch/dev.ghostnode.nexuswatch.StatusTile')));
        assert.ok(!calls.some(c => c.includes('ToyTile')), '🔞-Kachel nicht ungefragt');
        await assert.rejects(w.action('watch_adb_tiles', { serial: '192.168.1.50:41234', tiles: 'status,evil' }), /Unbekannte Kachel/);
        await assert.rejects(w.action('watch_adb_tiles', { serial: 'RFAB12' }), /keine Wear-OS-Uhr/);
        installOut = 'Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: signatures do not match]';
        await assert.rejects(w.action('watch_adb_install', { serial: '192.168.1.50:41234' }), /andere[rn]? Signatur/);
        // readZip: Filter + eigene Grenzen, Standard bleibt streng
        assert.deepStrictEqual(Object.keys(readZip(zip, { only: n => n.endsWith('/adb') })), ['platform-tools/adb']);
        assert.throws(() => readZip(Buffer.concat([zip, Buffer.alloc(7 * 1048576)])), /zu groß/);
    } finally { process.env.PATH = savedPath; for (const [k, v] of Object.entries(savedEnv)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
});

test('8.0.20 / 9.4: Fernsteuerung über den Live-Dienst (WebSocket, Root-Server) – sofort statt Abfragen, nur mit Freigabe, Absender vom Dienst, Grenzen, Rückfall ohne Live', async () => {
    const { NexusApp } = require('../backend/app');
    const { hashId } = require('../backend/nsfw');
    const { uidHash } = require('../backend/toyremote');
    const { createLive } = require('../../nexus-live/live.js');
    const OWN = 'usr_' + '7'.repeat(8) + '-1111-2222-3333-444444444444', PART = 'usr_' + '8'.repeat(8) + '-1111-2222-3333-444444444444';
    const tokens = {}, denied = new Set();
    const L = createLive({ secret: 'x'.repeat(40), auth: async t => { if (!tokens[t] || denied.has(t)) throw new Error('Fernsteuerung nur mit Verified 18+ und NSFW an.'); return { box: uidHash(tokens[t]), vrc_id: tokens[t] }; } });
    await new Promise(r => L.server.listen(0, '127.0.0.1', r));
    delete process.env.NEXUS_NO_LIVE;
    process.env.NEXUS_OWNER_HASH = hashId(OWN); process.env.NEXUS_TOY_UDP = '17981';
    process.env.NEXUS_RELAY_BASE = 'http://127.0.0.1:' + L.server.address().port;   // dort gibt es nur /live/ws – Briefkasten (toyrelay.php) fehlt absichtlich
    const mk = async uid => { const db = await openDatabase(null); const a = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-212-')) } }); a.game.osc.stopListen(); a.vrc.account = () => ({ vrc_id: uid, me: {}, display_name: uid === OWN ? 'Besitzer' : 'Partner' }); return a; };
    const O = await mk(OWN), P = await mk(PART);
    const pub = O.nsfw.makeOwnerKey(); P.nsfw.trusted.push(pub);
    grant18(O); grant18(P);
    const tO = 'c'.repeat(64), tP = 'd'.repeat(64); tokens[tO] = OWN; tokens[tP] = PART;
    O.account.store(Object.assign(O.account.load(), { token: tO })); P.account.store(Object.assign(P.account.load(), { token: tP }));
    O.account.peer = P.account.peer = async () => true;
    O.chat.sendPayload = async (uid, msg) => { P.chat.handle({ from: OWN, at: 0 }, JSON.parse(JSON.stringify(msg)), PART); return msg; };   // E2E-Chat (Mock)
    const t = O.toys, sent = []; t.ws = { readyState: 1 }; t.req = async m => { sent.push(m); return {}; };
    t.devices.set(0, { index: 0, name: 'Testgerät', motors: [{ index: 0, type: 'Vibrate', steps: 100 }] });
    const last = () => { const l = sent.filter(m => m.ScalarCmd); return l.length ? l[l.length - 1].ScalarCmd.Scalars[0].Scalar : null; };
    try {
        await O.post({ act: 'tremote_cfg', recv_on: '1', lan: '0', max: '60', allow: PART + ' | Partner' }, {});
        await U.sleep(30); assert.ok(P.toyremote.ctlKey(OWN), 'Schlüssel über den Chat');
        await P.post({ act: 'tremote_cfg', t_uid: OWN, t_via: 'web' }, {});
        const until = async (f, ms = 3000) => { const t0 = Date.now(); while (!f()) { if (Date.now() - t0 > ms) return false; O.toyremote.liveTick(); P.toyremote.liveTick(); await U.sleep(30); } return true; };
        assert.ok(await until(() => O.toyremote.liveOk && P.toyremote.liveOk), 'beide live verbunden');
        assert.strictEqual(O.toyremote.status().live, true);
        let st = await P.post({ act: 'tremote_send', c: 'set', lv: '1' }, {});
        assert.ok(st.ctrl.via === 'web', 'über das Internet');
        assert.ok(await until(() => last() === 0.6, 1500), 'Befehl kam sofort an (ohne Abfragen) – gedeckelt auf 60 %');
        assert.ok(await until(() => P.toyremote.status().ctrl.ack && P.toyremote.status().ctrl.ack.ok, 1500), 'Antwort kam live zurück');
        // 9.4: Dienst setzt den Absender – ein fremdes Konto mit gefälschtem „from“ kommt als es selbst an
        const raw = await new Promise(ok => {
            const tE = 'e'.repeat(64); tokens[tE] = 'usr_' + '6'.repeat(8) + '-1111-2222-3333-444444444444';
            const ws = new WebSocket(process.env.NEXUS_RELAY_BASE.replace(/^http/, 'ws') + '/live/ws'), got = [];
            ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', token: tE }));
            ws.onmessage = ev => { const m = JSON.parse(ev.data); got.push(m); if (m.t === 'ready') { ws.send(JSON.stringify({ t: 'send', to: uidHash(OWN), msg: 'kein json' })); ws.send(JSON.stringify({ t: 'send', to: uidHash(OWN), msg: JSON.stringify({ v: 1, from: PART, to: OWN, ts: Date.now(), n: '55'.repeat(10), c: 'set', a: { lv: 1 } }) })); }
                if (got.filter(x => x.t === 'sent' || x.t === 'error').length >= 2) { ws.close(); ok(got); } };
        });
        assert.ok(raw[0].t === 'ready' && raw[0].send === true && raw.some(x => x.t === 'error' && /JSON-Objekt/.test(x.error)), JSON.stringify(raw));
        assert.ok(await until(() => O.toyremote.log.some(l => /Freigabeliste/.test(l.txt) && l.who.startsWith('usr_6666')), 1500), 'als fremdes Konto erkannt, nicht als Partner');
        const { identity, boxOf } = require('../../nexus-live/live.js');
        assert.strictEqual(identity({ box: boxOf(OWN), vrc_id: PART }).uid, '', 'ID passt nicht zum Briefkasten → nicht senden');
        assert.strictEqual(identity(uidHash(OWN)).uid, '', 'alte Webseite (nur box) → nur empfangen');
        // Freigabe entzogen → Live lehnt ab, App fällt zurück (kein Absturz)
        O.toyremote.liveClose(); denied.add(tO); O.toyremote.liveRetryAt = 0;
        await until(() => false, 300);
        assert.strictEqual(O.toyremote.liveOk, false, 'ohne Freigabe keine Live-Verbindung');
        // ohne Live-Dienst: Senden geht über den Briefkasten (hier nicht vorhanden → verständlicher Fehler statt Hänger)
        P.toyremote.liveClose(); P.toyremote.liveRetryAt = Date.now() + 60000;
        await assert.rejects(P.post({ act: 'tremote_send', c: 'ping' }, {}), /toyrelay\.php|HTTP 404/);
    } finally {
        for (const a of [O, P]) { a.toyremote.stop(); a.toys.stop(); a.tools.stop(); }
        L.server.close();
        process.env.NEXUS_NO_LIVE = '1';
        for (const k of ['NEXUS_OWNER_HASH', 'NEXUS_TOY_UDP', 'NEXUS_RELAY_BASE']) delete process.env[k];
    }
});

test('8.0.21: Aktionen landen im richtigen Modul – „Vertrauen & Fürsorge“ (nsfwt_) nicht mehr bei der Sammlung (nsfwc_), kein Präfix doppelt vergeben', async () => {
    const { NexusApp } = require('../backend/app');
    const { hashId } = require('../backend/nsfw');
    const OWN = 'usr_' + '9'.repeat(8) + '-1111-2222-3333-444444444444';
    process.env.NEXUS_OWNER_HASH = hashId(OWN);
    const mk = async uid => { const db = await openDatabase(null); const a = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-212-')) } }); a.game.osc.stopListen(); a.vrc.account = () => ({ vrc_id: uid, me: {}, display_name: uid === OWN ? 'Besitzer' : 'Partner' }); return a; };
    const O = await mk(OWN);
    try {
        O.nsfw.makeOwnerKey(); grant18(O);
        const st = await O.post({ act: 'nsfwt_state' }, {});
        assert.ok(Array.isArray(st.trust) && st.level_perms, 'Vertrauen & Fürsorge antwortet über den echten App-Weg (vorher: „Unbekannte Aktion“ → endlos „Lade …“)');
        const col = await O.post({ act: 'nsfwc_list' }, {});
        assert.ok(col && !col.trust, 'Sammlung bleibt bei nsfwc_');
        // Einstellungen beider Bereiche getrennt
        await O.post({ act: 'nsfwt_cfg', part: 'aftercare', on: '1', delay_min: '10' }, {});
        await assert.rejects(O.post({ act: 'nsfwc_state' }, {}), /Unbekannt/, 'altes Präfix für Fürsorge gibt es nicht mehr');
    } finally { O.toys && O.toys.stop(); O.tools.stop(); delete process.env.NEXUS_OWNER_HASH; }
    // statisch: kein Präfix wird an zwei verschiedene Module weitergeleitet
    const src = fs.readFileSync(path.join(__dirname, '../backend/app.js'), 'utf8'), seen = {};
    for (const m of src.matchAll(/act\.startsWith\('([a-z0-9_]+)'\)\) return await this\.(\w+)\.action/g)) {
        assert.ok(!seen[m[1]] || seen[m[1]] === m[2], 'Präfix „' + m[1] + '“ geht an ' + seen[m[1]] + ' und ' + m[2]);
        seen[m[1]] = m[2];
    }
    assert.ok(Object.keys(seen).length > 10, 'Weiterleitungen gefunden');
});

test('8.2: Alltag – Status-Timer (zurück, außer selbst geändert), Online-Erinnerung (einmalig), Ortszeit, Notizblock mit Kästchen, ICS-Kalender, Spielzeit-Budget, VRChat-Status, Kontakt-Pflege', async () => {
    const { NexusApp } = require('../backend/app');
    const { zoneTime, validZone } = require('../backend/kit');
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-kit-')) } });
    app.game.osc.stopListen();
    const me = { status: 'active', statusDescription: 'chillen' }, calls = [], alerts = [];
    app.vrc.account = () => ({ vrc_id: 'usr_' + 'a'.repeat(8) + '-1111-2222-3333-444444444444', me, display_name: 'Ich' });
    const orig = app.post.bind(app);
    app.post = async (i, f) => (i.act === 'status' ? (calls.push(i), { msg: 'ok' }) : orig(i, f));
    app.tools.alert = (t, b) => alerts.push([t, b]);
    const k = app.kit, F1 = 'usr_' + '1'.repeat(8) + '-1111-2222-3333-444444444444', F2 = 'usr_' + '2'.repeat(8) + '-1111-2222-3333-444444444444';
    const addF = (id, name, state, since) => { db.prepare('INSERT OR IGNORE INTO friends (user_id, vrc_id, display_name, friend_since) VALUES (1, ?, ?, ?)').run(id, name, since || 0); db.prepare('UPDATE friends SET state = ? WHERE user_id = 1 AND vrc_id = ?').run(state, id); };
    addF(F1, 'Luna', 'offline', Math.floor(new Date(2023, 4, 17, 12).getTime() / 1000)); addF(F2, 'Kai', 'online');
    try {
        // ⏰ Status-Timer
        let r = await app.post({ act: 'kit_status_start', status: 'busy', desc: 'Essen – zurück um {zeit}', minutes: '30' }, {});
        assert.ok(/\uE02A Bis \d\d:\d\d/.test(r.msg) && r.status.left_min >= 29, JSON.stringify(r));
        assert.ok(calls[0].status === 'busy' && /zurück um \d\d:\d\d$/.test(calls[0].desc), 'Endzeit eingesetzt');
        await assert.rejects(app.post({ act: 'kit_status_start', status: 'offline' }, {}), /Ungültiger Status/);
        const s = JSON.parse(db.setting('kit_status')); s.until = U.now() - 1; db.setSetting('kit_status', JSON.stringify(s));
        await k.tick();
        assert.deepStrictEqual([calls[1].status, calls[1].desc], ['active', 'chillen'], 'vorheriger Status zurück');
        assert.strictEqual((await app.post({ act: 'kit_status' }, {})).status, null);
        await app.post({ act: 'kit_status_start', status: 'ask me', desc: 'kurz weg', until: '23:59' }, {});
        Object.assign(me, { status: 'join me', statusDescription: 'selbst geändert' });
        const s2 = JSON.parse(db.setting('kit_status')); s2.until = U.now() - 1; db.setSetting('kit_status', JSON.stringify(s2));
        const n = calls.length; await k.tick();
        assert.strictEqual(calls.length, n, 'selbst geänderter Status wird nicht überschrieben');
        Object.assign(me, { status: 'active', statusDescription: 'chillen' });
        // 🔔 Online-Erinnerung
        await assert.rejects(app.post({ act: 'kit_remind_add', uid: 'quatsch', text: 'x' }, {}), /Freund/);
        await assert.rejects(app.post({ act: 'kit_remind_add', uid: F1, text: '' }, {}), /Woran/);
        r = await app.post({ act: 'kit_remind_add', uid: F1, text: 'nach dem Foto fragen' }, {});
        await app.post({ act: 'kit_remind_add', uid: F2, text: 'Geburtstag gratulieren' }, {});
        assert.ok(r.reminders[0].name === 'Luna' && !r.reminders[0].wait_offline);
        assert.ok(k.reminders().find(x => x.uid === F2).wait_offline, 'schon online → erst beim nächsten Mal');
        assert.strictEqual(k.checkReminders().length, 0);
        addF(F1, 'Luna', 'online'); addF(F2, 'Kai', 'offline');
        let fired = k.checkReminders();
        assert.ok(fired.length === 1 && alerts.some(([t, b]) => /Luna ist online/.test(t) && b === 'nach dem Foto fragen'));
        addF(F2, 'Kai', 'active'); fired = k.checkReminders();
        assert.ok(fired.length === 1 && fired[0].uid === F2, 'nach offline → online');
        r = await app.post({ act: 'kit_remind_list' }, {});
        assert.ok(r.reminders.length === 0 && r.done.length === 2, 'einmalig, danach erledigt');
        // 🕐 Ortszeit
        const tk = zoneTime('Asia/Tokyo', new Date(Date.UTC(2026, 0, 1, 0, 30)));
        assert.ok(tk.time === '09:30' && tk.offset === 540 && !tk.night, JSON.stringify(tk));
        assert.ok(zoneTime('America/New_York', new Date(Date.UTC(2026, 6, 1, 6))).night, '2 Uhr nachts in New York');
        assert.throws(() => validZone('Mars/Olympus'), /Zeitzone/); assert.throws(() => validZone('../etc'), /Zeitzone/);
        r = await app.post({ act: 'kit_tz_set', uid: F1, tz: 'Asia/Tokyo' }, {});
        assert.ok(r.list[0].name === 'Luna' && /^\d\d:\d\d$/.test(r.list[0].time) && r.zones.includes('Europe/Berlin'));
        r = await app.post({ act: 'kit_tz_set', uid: F1, tz: '' }, {}); assert.strictEqual(r.list.length, 0, 'leer = entfernt');
        // 📝 Notizblock
        await assert.rejects(app.post({ act: 'kit_note_save', title: '', text: '  ' }, {}), /leer/);
        r = await app.post({ act: 'kit_note_save', title: 'Event', text: 'Plan\n- [ ] Welt aussuchen\n- [x] Leute einladen', color: 'gold' }, {});
        const nid = r.note.id;
        await app.post({ act: 'kit_note_save', title: 'Andere', text: 'Hallo', pin: '1' }, {});
        r = await app.post({ act: 'kit_notes' }, {});
        assert.ok(r.notes[0].pin && r.notes[1].todo === 2 && r.notes[1].done === 1, 'angeheftet zuerst, Kästchen gezählt');
        r = await app.post({ act: 'kit_note_toggle', id: nid, line: '1' }, {});
        assert.strictEqual(r.notes.find(x => x.id === nid).done, 2);
        await assert.rejects(app.post({ act: 'kit_note_toggle', id: nid, line: '0' }, {}), /kein Kästchen/);
        assert.strictEqual((await app.post({ act: 'kit_notes', q: 'welt' }, {})).notes.length, 1, 'Suche');
        await app.post({ act: 'kit_note_del', id: nid }, {}); assert.strictEqual(k.notes().length, 1);
        // 📆 Kalender (Geburtstag aus der Notiz, Freundschaftstag)
        db.prepare("INSERT INTO notes (user_id, vrc_id, note) VALUES (1, ?, 'Geburtstag 24.12.')").run(F2);
        const ev = (await app.post({ act: 'kit_calendar' }, {})).events;
        assert.ok(ev.some(e => e.kind === 'birthday' && e.name === 'Kai' && e.day === 24 && e.month === 12) && ev.some(e => e.kind === 'friend' && e.name === 'Luna' && e.year === 2023 && e.month === 5));
        const ics = k.ics(new Date(Date.UTC(2026, 10, 28)));
        assert.ok(/^BEGIN:VCALENDAR\r\n/.test(ics) && ics.includes('DTSTART;VALUE=DATE:20261224') && ics.includes('RRULE:FREQ=YEARLY') && ics.includes('DTSTART;VALUE=DATE:20240517'), ics);
        assert.ok(ics.split('\r\n').every(l => l.length <= 75), 'Zeilen höchstens 75 Zeichen');
        const dl = await app.handle({ method: 'GET', query: new URLSearchParams('kit_ics=1') });
        assert.ok(/text\/calendar/.test(dl.headers['Content-Type']) && /geburtstage\.ics/.test(dl.headers['Content-Disposition']));
        // ⏳ Spielzeit-Budget (ohne Spiel-Log → eigener Online-Verlauf)
        const t0 = new Date(); t0.setHours(0, 0, 0, 0); const d0 = Math.floor(t0.getTime() / 1000);
        const nowS = U.now(), start = Math.max(d0 + 60, nowS - 120 * 60);
        db.prepare("INSERT INTO feed (user_id, ts, type, vrc_id, old, new) VALUES (1, ?, 'self', 'me', 'offline', 'wrld_1:1')").run(start);
        let b = k.budgetState();
        assert.ok(b.src === 'feed' && Math.abs(b.today - Math.round((nowS - start) / 60)) <= 1, JSON.stringify(b));
        await app.post({ act: 'kit_budget_cfg', on: '1', day_min: String(Math.max(15, b.today)), warn_pct: '80' }, {});
        assert.strictEqual(k.checkBudget(), 'full'); assert.strictEqual(k.checkBudget(), '', 'nur einmal am Tag');
        assert.ok(alerts.some(([t]) => /Budget erreicht/.test(t)));
        b = (await app.post({ act: 'kit_budget_cfg', day_min: '99999', warn_pct: '10' }, {})).cfg;
        assert.ok(b.day_min === 1440 && b.warn_pct === 50, 'Grenzen');
        // 🚦 VRChat-Status (nur Attrappe, kein echter Abruf)
        let calls2 = 0;
        const page = { status: { indicator: 'minor', description: 'Teilweise gestört' }, page: { updated_at: '2026-11-28T10:00:00Z' },
            components: [{ name: 'API', status: 'degraded_performance' }, { name: 'Gruppe', group: true }], incidents: [{ name: 'Login langsam', status: 'investigating', impact: 'minor', shortlink: 'https://stspg.io/x' }, { name: 'B', shortlink: 'https://evil.example/x' }] };
        k.fetch = async () => { calls2++; return { ok: true, status: 200, json: async () => page }; };
        r = await app.post({ act: 'kit_vrcstatus' }, {});
        assert.ok(r.indicator === 'minor' && r.components.length === 1 && r.incidents[0].link === 'https://stspg.io/x' && r.incidents[1].link === '', 'nur Status-Links');
        await app.post({ act: 'kit_vrcstatus' }, {}); assert.strictEqual(calls2, 1, 'kurz zwischengespeichert');
        assert.strictEqual(await k.checkVrcStatus(), '', 'ohne Hinweis-Wunsch nichts');
        await app.post({ act: 'kit_vrcstatus_cfg', notify: '1' }, {});
        assert.strictEqual(await k.checkVrcStatus(), 'alert'); assert.strictEqual(await k.checkVrcStatus(), '', 'gleiche Störung nur einmal');
        page.status.indicator = 'none'; assert.strictEqual(await k.checkVrcStatus(), 'ok');
        k.fetch = async () => { throw new Error('offline'); };
        await assert.rejects(app.post({ act: 'kit_vrcstatus', force: '1' }, {}), /nicht erreichbar/);
        // 💬 Kontakt-Pflege
        r = await app.post({ act: 'kit_care_set', uid: F1, days: '14' }, {});
        assert.ok(r.list[0].due && r.list[0].last === 0, 'noch nie → fällig');
        db.prepare("INSERT INTO game_log (user_id, ts, kind, player_id, player_name, hash) VALUES (1, ?, 'player_join', ?, 'Luna', 'h1')").run(U.now() - 3 * 86400, F1);
        r = await app.post({ act: 'kit_care' }, {});
        assert.ok(!r.list[0].due && r.list[0].via === 'game' && r.list[0].due_in === 11, JSON.stringify(r.list[0]));
        await app.post({ act: 'kit_care_set', uid: F2, days: '7' }, {});
        const at = new Date(); at.setHours(12, 0, 0, 0); alerts.length = 0;
        k.store('care_day', '');   // die Hintergrund-Prüfung (tick) kann heute schon gelaufen sein – sonst hängt der Test von der Uhrzeit ab
        assert.strictEqual(k.checkCare(at), 1); assert.ok(alerts.some(([, x]) => /Kai/.test(x))); assert.strictEqual(k.checkCare(at), 0, 'einmal am Tag');
        r = await app.post({ act: 'kit_care_done', uid: F2 }, {}); assert.ok(!r.list.find(x => x.uid === F2).due && r.list.find(x => x.uid === F2).via === 'manual');
        r = await app.post({ act: 'kit_care_set', uid: F2, days: '0' }, {}); assert.strictEqual(r.list.length, 1);
        const ov = await app.post({ act: 'kit_overview' }, {});
        assert.ok(ov.notes === 1 && ov.events >= 2 && ov.budget && 'care_due' in ov);
        await assert.rejects(app.post({ act: 'kit_nope' }, {}), /Unbekannt/);
    } finally { app.tools.stop(); if (app.toys) app.toys.stop(); }
});

test('8.2: 🔞 Spielzeug-Labor – Zeitleiste & Mixer als Muster, Puls-Deckel, Sanftanlauf, Ausklingen, Gruppen, verschlüsselte Statistik; Stopp/Panik haben Vorrang, nur mit Freigabe', async () => {
    const { NexusApp } = require('../backend/app');
    const { hashId } = require('../backend/nsfw');
    const { timelineAt, normTimeline } = require('../backend/toylab');
    const OWNER = 'usr_' + 'e'.repeat(8) + '-1111-2222-3333-444444444444';
    process.env.NEXUS_OWNER_HASH = hashId(OWNER);
    const db = await openDatabase(null);
    const enc = { encrypt: s => 'ENC:' + Buffer.from(s).toString('base64'), decrypt: s => Buffer.from(String(s).replace(/^ENC:/, ''), 'base64').toString() };
    const app = new NexusApp({ db, crypt: enc, noTimers: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-lab-')) } });
    app.game.osc.stopListen(); app.tools.alert = () => {};
    app.vrc.account = () => ({ vrc_id: OWNER, me: {}, display_name: 'X' });
    const t = app.toys, L = t.lab, sent = [];
    try {
        await assert.rejects(app.post({ act: 'toys_lab_state' }, {}), /Nicht freigeschaltet/, 'hinter der Altersfreigabe');
        grant18(app);
        t.ws = { readyState: 1, send() {} }; t.req = async m => { sent.push(m); return {}; };
        for (const [i, n] of [[0, 'Lush'], [1, 'Hush'], [2, 'Edge']]) t.addDevice({ DeviceIndex: i, DeviceName: n, DeviceMessageTimingGap: 0, DeviceMessages: { ScalarCmd: [{ StepCount: 20, ActuatorType: 'Vibrate' }] } });
        await U.sleep(50);
        // 📈 Zeitleiste
        assert.strictEqual(normTimeline({ points: [[0, 10]] }, 0), null, 'ein Punkt reicht nicht');
        const tl = normTimeline({ name: 'Rampe', points: [[0, 0], [10, 100, 'step'], [20, 50, 'ease'], [30, 0]] }, 0);
        assert.strictEqual(Math.round(timelineAt(tl, 5) * 100), 50, 'linear');
        assert.strictEqual(Math.round(timelineAt(tl, 15) * 100), 100, 'Stufe hält');
        assert.strictEqual(Math.round(timelineAt(tl, 25) * 100), 25, 'weich (Mitte)');
        assert.strictEqual(Math.round(timelineAt(tl, 35) * 100), 50, 'wiederholt');
        await assert.rejects(app.post({ act: 'toys_lab_cfg', timelines: JSON.stringify([{ points: [[5, 5]] }]) }, {}), /mindestens 2 Punkte/);
        let r = await app.post({ act: 'toys_lab_cfg', timelines: JSON.stringify([Object.assign({}, tl, { id: 'ramp' })]), mixes: JSON.stringify([{ id: 'wp', name: 'Wellenpuls', a: 'welle', b: 'puls', mode: 'mul' }, { id: 'bad', a: 'm:wp', b: 'puls' }, { id: 'tm', name: 'Abwechselnd', a: 't:ramp', b: 'puls', mode: 'alt', alt_s: 4 }]) }, {});
        assert.ok(r.cfg.mixes.length === 2 && !r.cfg.mixes.some(m => m.id === 'bad'), 'Mixer im Mixer gibt es nicht');
        assert.ok(t.allPatterns().some(p => p.id === 't:ramp' && /Rampe/.test(p.name)) && t.allPatterns().some(p => p.id === 'm:wp'));
        assert.strictEqual(Math.round(t.patternFn('m:wp')(0.2, {}) * 100), Math.round(require('../backend/toys').PATTERNS.welle.f(0.2) * 100), 'Welle × Puls (Puls = 1)');
        assert.strictEqual(Math.round(t.patternFn('m:tm')(5, {}) * 100), Math.round(require('../backend/toys').PATTERNS.puls.f(5) * 100), 'abwechseln: nach 4 s das zweite Muster');
        const pv = await app.post({ act: 'toys_lab_preview', id: 't:ramp' }, {}); assert.ok(pv.preview.length === 48 && pv.secs === 30);
        r = await app.post({ act: 'toys_pattern', id: 't:ramp', strength: 100, seconds: 60 }, {});
        assert.ok(/Rampe läuft/.test(r.msg) && t.pat.id === 't:ramp', 'läuft als normales Muster (auch für Szenen, Uhr, Handy)');
        await app.post({ act: 'toys_pattern_stop' }, {});
        // Faktoren nur 0…1, Ausgangslage: alles 100 %
        const d0 = t.devices.get(0), d1 = t.devices.get(1);
        t.level.set(0, 1); assert.strictEqual(Math.round(t.shaped(d0) * 100), 100);
        // ❤ Puls-Deckel
        await app.post({ act: 'toys_lab_cfg', hrcap: JSON.stringify({ on: '1', soft: 120, hard: 160, floor: 20 }) }, {});
        app.heart.bpm = 140; app.heart.at = Date.now();
        assert.strictEqual(Math.round(t.shaped(d0) * 100), 60, 'Mitte zwischen 120 und 160 → 60 %');
        app.heart.bpm = 190; assert.strictEqual(Math.round(t.shaped(d0) * 100), 20, 'Untergrenze');
        app.heart.bpm = 100; assert.strictEqual(Math.round(t.shaped(d0) * 100), 100, 'darunter frei');
        r = await app.post({ act: 'toys_lab_cfg', hrcap: JSON.stringify({ soft: 150, hard: 100 }) }, {}); assert.ok(r.cfg.hrcap.hard > r.cfg.hrcap.soft, 'Höchstpuls über dem Anfang');
        await app.post({ act: 'toys_lab_cfg', hrcap: JSON.stringify({ on: '0' }) }, {}); app.heart.bpm = 0; app.heart.at = 0;
        // 🌅 Sanftanlauf
        await app.post({ act: 'toys_lab_cfg', soft: JSON.stringify({ on: '1', secs: 10, idle_s: 20 }) }, {});
        const T0 = Date.now() + 60000;
        assert.ok(L.factor(d1, 1, T0) <= 0.06, 'Start nach Ruhepause: ganz sanft');
        assert.strictEqual(Math.round(L.factor(d1, 1, T0 + 5000) * 100), 50, 'nach der Hälfte der Anlaufzeit');
        assert.strictEqual(L.factor(d1, 1, T0 + 11000), 1, 'danach voll');
        assert.strictEqual(L.factor(d1, 1, T0 + 25000), 1, 'durchgehend an = kein neuer Anlauf');
        assert.ok(L.factor(d1, 1, T0 + 60000) < 0.1, 'nach Ruhepause wieder sanft');
        await app.post({ act: 'toys_lab_cfg', soft: JSON.stringify({ on: '0' }) }, {});
        // ⏲ Ausklingen-Timer
        r = await app.post({ act: 'toys_lab_fade', minutes: '10', fade_s: '60' }, {});
        assert.ok(r.fade && r.fade.left > 590 && /klingt dann 60 s/.test(r.msg));
        const f = L.fade, tt = f.until - 30000;
        assert.strictEqual(Math.round(L.fadeFactor(tt) * 100), 50, 'halb ausgeklungen');
        assert.strictEqual(L.fadeFactor(f.until - 120000), 1, 'vorher voll');
        const stops = sent.filter(m => m.StopAllDevices).length;
        L.tick(f.until + 1); await U.sleep(10);
        assert.ok(!L.fade && sent.filter(m => m.StopAllDevices).length === stops + 1, 'am Ende alles aus');
        await app.post({ act: 'toys_lab_fade', minutes: '30' }, {});
        await app.post({ act: 'toys_consent', light: 'red' }, {});
        assert.strictEqual(L.fade, null, 'Ampel Rot beendet den Timer sofort');
        await app.post({ act: 'toys_consent', light: 'green' }, {});
        await app.post({ act: 'toys_lab_fade', minutes: '30' }, {});
        await app.post({ act: 'nsfw_panic' }, {}).catch(() => {});
        await app.post({ act: 'toys_stop' }, {}); assert.strictEqual(L.fade, null, 'Not-Aus beendet den Timer');
        // 👥 Gruppen
        r = await app.post({ act: 'toys_lab_cfg', groups: JSON.stringify([{ id: 'vorne', name: 'Vorne', devices: ['Lush', 'Hush'], level: 50 }, { id: 'leer', devices: [] }]) }, {});
        assert.ok(r.groups.length === 1 && r.groups[0].present === 2, 'leere Gruppe fällt weg');
        t.level.set(0, 1); t.level.set(2, 1);
        assert.strictEqual(Math.round(t.shaped(d0) * 100), 50, 'Gruppen-Anteil');
        assert.strictEqual(Math.round(t.shaped(t.devices.get(2)) * 100), 100, 'Gerät außerhalb der Gruppe unberührt');
        await app.post({ act: 'toys_lab_group_mute', group: 'vorne', mute: '1' }, {}); assert.strictEqual(t.shaped(d0), 0, 'stumm');
        await app.post({ act: 'toys_lab_group_mute', group: 'vorne', mute: '0' }, {});
        r = await app.post({ act: 'toys_lab_group_set', group: 'vorne', level: '0.8' }, {});
        assert.ok(/Vorne: 80 %/.test(r.msg) && Math.round(t.level.get(0) * 100) === 80 && Math.round(t.level.get(1) * 100) === 80 && Math.round(t.level.get(2) * 100) === 100);
        await app.post({ act: 'toys_lab_group_stop', group: 'vorne' }, {});
        assert.ok(t.level.get(0) === 0 && t.level.get(1) === 0 && t.level.get(2) === 1, 'nur die Gruppe gestoppt');
        await assert.rejects(app.post({ act: 'toys_lab_group_set', group: 'nope', level: '1' }, {}), /nicht gefunden/);
        await app.post({ act: 'toys_lab_cfg', groups: '[]' }, {});
        // 📊 Statistik (aus ab Werk, verschlüsselt, löscht sich selbst)
        t.cur.set(0, 0.6); L.tick(); assert.strictEqual(L.sess, null, 'aus ab Werk: nichts aufzeichnen');
        await app.post({ act: 'toys_lab_cfg', stats: JSON.stringify({ on: '1', keep_days: 7 }) }, {});
        const base = Date.now(); t.lust.climaxes = 0; t.stats.patterns = 3;
        for (let i = 0; i < 40; i++) { t.cur.set(0, i === 20 ? 0.9 : 0.5); L.tick(base + i * 1000); }
        t.lust.climaxes = 1; t.stats.patterns = 5;
        t.cur.set(0, 0); L.tick(base + 40000); assert.ok(L.sess, 'kurze Ruhe beendet die Sitzung nicht');
        L.tick(base + 40000 + 121000); assert.strictEqual(L.sess, null);
        const raw = db.setting('toylab_stats');
        assert.ok(raw.startsWith('ENC:') && !raw.includes('peak'), 'nur verschlüsselt gespeichert');
        r = await app.post({ act: 'toys_lab_stats' }, {});
        assert.ok(r.stats.sessions === 1 && r.stats.avg_peak === 90 && r.stats.climaxes === 1 && r.stats.patterns === 2 && r.stats.recent[0].avg >= 50, JSON.stringify(r.stats));
        const old = JSON.parse(enc.decrypt(raw)); old.push(Object.assign({}, old[0], { start: Math.floor(Date.now() / 1000) - 30 * 86400 })); db.setSetting('toylab_stats', enc.encrypt(JSON.stringify(old)));
        assert.strictEqual(L.statsSummary(365).sessions, 1, 'älter als die Aufbewahrung zählt nicht');
        for (let i = 0; i < 40; i++) { t.cur.set(0, 0.5); L.tick(base + 200000 + i * 1000); }
        L.endSession(base + 400000);
        assert.strictEqual(L.loadStats().length, 2, 'beim Speichern werden alte Einträge entfernt');
        r = await app.post({ act: 'toys_lab_stats_clear' }, {}); assert.strictEqual(db.setting('toylab_stats'), '');
        await assert.rejects(app.post({ act: 'toys_lab_nope' }, {}), /Unbekannt/);
        // ohne Freigabe kein Zugriff mehr
        grant18(app, false);
        await assert.rejects(app.post({ act: 'toys_lab_fade', minutes: '5' }, {}), /Nicht freigeschaltet/);
    } finally { t.stop(); app.tools.stop(); delete process.env.NEXUS_OWNER_HASH; }
});

test('8.3: Privat-Chat mit libsignal (signal-v1) – PQXDH-Pre-Key-Nachricht, Antwort, Neustart mit gespeicherten Stores, außer der Reihe, Aushandlung mit nexus-v1-Geräten, alte Sitzungen bleiben', async () => {
    const http = require('http'), crypto = require('crypto'), E = require('../backend/e2ee'), Sg = require('../backend/signal');
    const { NexusApp } = require('../backend/app');
    assert.ok(await Sg.load(), 'libsignal lädt auf dem Desktop (Node-API-Prebuild)');
    // ---- Schein-Briefkasten wie nexuschat.php 8.3 (mit Protokoll-Liste); legacy = Server vor dem Update ----
    const devs = {}, opks = {}, sopks = {}, kybers = {}, inbox = [], seen = [];
    let nid = 1, legacy = true;
    const srv = http.createServer((req, res) => {
        let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
            const a = new URL(req.url, 'http://x').searchParams.get('a'), in_ = JSON.parse(body), me = in_.token.slice(4);
            seen.push(body);
            const out = o => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
            const sigOk = d => !legacy && d.protos && d.protos.includes('signal-v1') && d.sig;
            const counts = id => legacy ? {} : { sig_opks: (sopks[id] || []).length, sig_kybers: (kybers[id] || []).length };
            const pub = (id, d) => Object.assign({ device: id, ik_dh: d.ik_dh, ik_sig: d.ik_sig, created: d.created }, legacy ? {} : sigOk(d) ? { protos: d.protos, sig_ik: d.sig.ik, sig_bind: d.sig.bind, reg: d.sig.reg } : { protos: ['nexus-v1'] });
            if (a === 'publish') {
                const id = E.deviceId(in_.ik_sig); devs[id] = devs[id] || { uid: me, created: 1700000000 };
                Object.assign(devs[id], { ik_dh: in_.ik_dh, ik_sig: in_.ik_sig, spk: in_.spk }); opks[id] = (opks[id] || []).concat(in_.opks || []);
                if (!legacy && in_.sig) {
                    assert.ok(Sg.bindVerify(in_.ik_sig, in_.sig.ik, in_.sig.bind), 'Server prüft die Bindung');
                    devs[id].protos = in_.protos; devs[id].sig = { reg: in_.sig.reg, ik: in_.sig.ik, bind: in_.sig.bind, spk: in_.sig.spk, kyber: in_.sig.kyber };
                    sopks[id] = (sopks[id] || []).concat(in_.sig.opks); kybers[id] = (kybers[id] || []).concat(in_.sig.kybers);
                }
                return out(Object.assign({ device: id, opks: opks[id].length }, legacy ? {} : { protos: sigOk(devs[id]) ? devs[id].protos : ['nexus-v1'] }, counts(id)));
            }
            if (a === 'devices') return out({ devices: Object.entries(devs).filter(([, d]) => d.uid === in_.uid).map(([id, d]) => pub(id, d)) });
            if (a === 'bundles') return out({ bundles: Object.entries(devs).filter(([id, d]) => d.uid === in_.uid && !(in_.skip || []).includes(id)).map(([id, d]) => {
                const useSig = in_.sig && sigOk(d);
                const b = { device: id, ik_dh: d.ik_dh, ik_sig: d.ik_sig, spk: d.spk, opk: useSig ? null : (opks[id] || []).shift() || null };
                if (!legacy) b.protos = d.protos || ['nexus-v1'];
                if (useSig) b.sig = Object.assign({}, d.sig, { opk: (sopks[id] || []).shift() || null, kyber: (kybers[id] || []).shift() || d.sig.kyber });
                return b;
            }) });
            if (a === 'send') { for (const m of in_.msgs) inbox.push({ id: nid++, to: m.dev, from: me, from_dev: in_.device, body: m.body, at: Math.floor(Date.now() / 1000) }); return out({ ok: in_.msgs.length }); }
            if (a === 'fetch') return out(Object.assign({ msgs: inbox.filter(m => m.to === in_.device).map(m => ({ id: m.id, from: m.from, from_dev: m.from_dev, body: m.body, at: m.at })), opks: (opks[in_.device] || []).length }, counts(in_.device)));
            if (a === 'ack') { for (const id of in_.ids) { const k = inbox.findIndex(m => m.id === id && m.to === in_.device); if (k >= 0) inbox.splice(k, 1); } return out({ ok: true }); }
            out({ error: 'unbekannt' });
        });
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    process.env.NEXUS_CHAT_BASE = 'http://127.0.0.1:' + srv.address().port;
    const U8 = c => 'usr_' + c.repeat(8) + '-1111-2222-3333-444444444444';
    const A = U8('a'), B = U8('b'), C = U8('c'), D = U8('d');
    const apps = [];
    const mk = async (uid, db, noSignal) => {
        const app = new NexusApp({ db: db || await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-sig-')) } });
        app.game.osc.stopListen();
        app.account.current = () => ({ token: 'tok:' + uid, account: { vrc_id: uid } });
        app.chat.noSignal = !!noSignal;
        apps.push(app);
        return app;
    };
    const restart = async (app, uid, noSignal) => { app.tools.stop(); app.chat.stop(); return mk(uid, app.db, noSignal); };
    const lastBody = (from, to) => JSON.parse(inbox.filter(m => m.from === from && devs[m.to].uid === to).pop().body);
    const texts = r => r.messages.filter(m => !m.sys).map(m => m.text);
    const sysErr = r => r.messages.filter(m => m.sys).map(m => m.text);
    try {
        // ---------- 1) Zwei Desktop-Geräte mit libsignal ----------
        legacy = false;
        let a = await mk(A), b = await mk(B);
        await a.post({ act: 'chat_list' }, {}); await b.post({ act: 'chat_list' }, {});
        const dA = Object.keys(devs).find(id => devs[id].uid === A);
        assert.deepStrictEqual(devs[dA].protos, ['nexus-v1', 'signal-v1', 'nexus-ses2'], 'Gerät veröffentlicht beide Protokolle');
        assert.ok(kybers[dA].length >= 10 && devs[dA].sig.kyber.pub.length > 2000, 'Kyber-Pre-Keys (PQXDH) veröffentlicht');
        await a.post({ act: 'chat_send', uid: B, text: 'Hallo über Signal' }, {});
        let env = lastBody(A, B);
        assert.strictEqual(env.p, 'signal-v1'); assert.strictEqual(env.t, 3, 'erste Nachricht = PreKeySignalMessage');
        const kyBefore = kybers[Object.keys(devs).find(id => devs[id].uid === B)].length;
        let rb = await b.post({ act: 'chat_open', uid: A }, {});
        assert.deepStrictEqual(texts(rb), ['Hallo über Signal']); assert.deepStrictEqual(sysErr(rb), []);
        assert.ok(kyBefore < 10, 'ein Einmal-Kyber-Schlüssel wurde verbraucht');
        // Sicherheitsnummer (libsignal-Fingerprint) auf beiden Seiten gleich
        let ra = await a.post({ act: 'chat_open', uid: B }, {});
        assert.strictEqual(ra.signal.length, 1); assert.match(ra.signal[0].number, /^(\d{5} ){11}\d{5}$/);
        assert.strictEqual(ra.signal[0].number, rb.signal[0].number, 'Signal-Sicherheitsnummer stimmt überein');
        assert.strictEqual(ra.devices[0].proto, 'signal-v1');
        // Antwort (normale SignalMessage)
        await b.post({ act: 'chat_send', uid: A, text: 'Antwort' }, {});
        assert.strictEqual(lastBody(B, A).t, 2);
        ra = await a.post({ act: 'chat_open', uid: B }, {});
        assert.deepStrictEqual(texts(ra), ['Hallo über Signal', 'Antwort']);
        // Neustart beider Apps: Stores kommen aus der (verschlüsselten) DB
        a = await restart(a, A); b = await restart(b, B);
        await a.post({ act: 'chat_send', uid: B, text: 'nach Neustart' }, {});
        assert.strictEqual(lastBody(A, B).t, 2, 'bestehende Signal-Sitzung weiterbenutzt');
        rb = await b.post({ act: 'chat_open', uid: A }, {});
        assert.ok(texts(rb).includes('nach Neustart'));
        // außer der Reihe
        await a.post({ act: 'chat_send', uid: B, text: 'eins' }, {}); await a.post({ act: 'chat_send', uid: B, text: 'zwei' }, {}); await a.post({ act: 'chat_send', uid: B, text: 'drei' }, {});
        const toB = inbox.filter(m => devs[m.to].uid === B), rest = inbox.filter(m => devs[m.to].uid !== B);
        inbox.length = 0; inbox.push(...rest, toB[2], toB[0], toB[1]);
        rb = await b.post({ act: 'chat_open', uid: A }, {});
        assert.deepStrictEqual(texts(rb).slice(-3).sort(), ['drei', 'eins', 'zwei']); assert.deepStrictEqual(sysErr(rb), []);
        // Wiederholung derselben Nachricht wird abgelehnt (nicht doppelt angezeigt)
        inbox.push(Object.assign({}, toB[0], { id: nid++ }));
        rb = await b.post({ act: 'chat_open', uid: A }, {});
        assert.strictEqual(texts(rb).filter(x => x === 'eins').length, 1);
        assert.ok(!seen.some(x => /Hallo über Signal|Antwort|nach Neustart/.test(x)), 'Briefkasten sieht nie Klartext');

        // ---------- 2) Android-artiges Gerät (ohne libsignal) → nexus-v1 ----------
        const d = await mk(D, null, true);
        await d.post({ act: 'chat_list' }, {});
        const dD = Object.keys(devs).find(id => devs[id].uid === D);
        assert.ok(!devs[dD].protos, 'ohne libsignal nur nexus-v1');
        await a.post({ act: 'chat_send', uid: D, text: 'an das Handy' }, {});
        assert.ok(!lastBody(A, D).p && lastBody(A, D).h, 'Rückfall auf nexus-v1');
        let rd = await d.post({ act: 'chat_open', uid: A }, {});
        assert.deepStrictEqual(texts(rd), ['an das Handy']);
        assert.strictEqual(rd.signal.length, 0, 'keine Signal-Nummer ohne libsignal'); assert.ok(rd.safety, 'Nexus-Sicherheitsnummer bleibt');
        await d.post({ act: 'chat_send', uid: A, text: 'vom Handy' }, {});
        ra = await a.post({ act: 'chat_open', uid: D }, {});
        assert.deepStrictEqual(texts(ra), ['an das Handy', 'vom Handy']);
        assert.strictEqual(ra.devices[0].proto, 'nexus-v1');

        // ---------- 3) Alte nexus-v1-Sitzung (vor dem Update) bleibt lesbar ----------
        legacy = true;
        let c = await mk(C, null, true);   // „alte“ Version: kein libsignal, Server ohne Protokoll-Liste
        await c.post({ act: 'chat_list' }, {});
        const b2 = await mk(B, null, true); // zweites Gerät von B, ebenfalls alt
        await b2.post({ act: 'chat_list' }, {});
        await c.post({ act: 'chat_send', uid: B, text: 'alt 1' }, {});
        await b2.post({ act: 'chat_open', uid: C }, {});
        await c.post({ act: 'chat_send', uid: B, text: 'alt 2 (unterwegs)' }, {});   // liegt noch im Briefkasten, während beide aktualisieren
        // Update: Server + App können jetzt signal-v1
        legacy = false;
        c = await restart(c, C, false);
        const b2n = await restart(b2, B, false);
        let r2 = await b2n.post({ act: 'chat_open', uid: C }, {});
        assert.deepStrictEqual(texts(r2), ['alt 1', 'alt 2 (unterwegs)'], 'Verlauf + Nachricht unterwegs lesbar');
        await c.post({ act: 'chat_list' }, {});
        const dC = Object.keys(devs).find(id => devs[id].uid === C);
        assert.deepStrictEqual(devs[dC].protos, ['nexus-v1', 'signal-v1', 'nexus-ses2'], 'nach dem Update signal-v1 veröffentlicht');
        const b3 = await mk(B);   // ganz neues Desktop-Gerät von B (nach dem Update)
        await b3.post({ act: 'chat_list' }, {});
        const dB3 = E.deviceId(b3.chat.get(b3.chat.key('chat_dev'), null).idSig.pub), dB1 = E.deviceId(b.chat.get(b.chat.key('chat_dev'), null).idSig.pub);
        await c.post({ act: 'chat_send', uid: B, text: 'neu nach Update' }, {});
        const toB2 = inbox.filter(m => m.from === C && devs[m.to] && devs[m.to].uid === B), bodyTo = id => JSON.parse(toB2.filter(m => m.to === id).pop().body);
        const dB2 = E.deviceId(b2n.chat.get(b2n.chat.key('chat_dev'), null).idSig.pub);
        assert.ok(!bodyTo(dB2).p && !bodyTo(dB1).p, 'bestehende Sitzungen bleiben nexus-v1');
        assert.strictEqual(bodyTo(dB3).p, 'signal-v1', 'neue Sitzung (neues Gerät von B) nutzt signal-v1');
        assert.strictEqual(bodyTo(dB3).t, 3);
        r2 = await b2n.post({ act: 'chat_open', uid: C }, {});
        assert.ok(texts(r2).includes('neu nach Update'));
        for (const x of [b, b3]) { const r = await x.post({ act: 'chat_open', uid: C }, {}); assert.ok(texts(r).includes('neu nach Update')); assert.deepStrictEqual(sysErr(r), []); }
        rb = await b.post({ act: 'chat_open', uid: C }, {});
        assert.deepStrictEqual(texts(rb), ['alt 1', 'alt 2 (unterwegs)', 'neu nach Update'], 'altes Gerät: Verlauf vollständig');
        // Gegenseite mit falscher Bindung wird nicht für signal-v1 akzeptiert
        assert.strictEqual(Sg.remoteCapable({ protos: ['nexus-v1', 'signal-v1'], ik_sig: devs[dA].ik_sig, sig_ik: devs[dC].sig.ik, sig_bind: devs[dA].sig.bind }), false);
        void crypto;
    } finally { for (const x of apps) { try { x.tools.stop(); x.chat.stop(); } catch (e) { /* egal */ } } delete process.env.NEXUS_CHAT_BASE; srv.close(); }
});

test('8.3: 🔞 Spielzeug-Quellen 2.0 – Modus/Bereich/Kurve/Glättung/Leerlauf, Bewegung, Stroker folgt der Tiefe, TPS, Vorlagen, Einfach/Experte, Teilen; Stopp/Ampel/Freigabe haben Vorrang', async () => {
    const TS = require('../backend/toysrc');
    const H = require('../backend/haptics');
    const near = (a, b, e = 0.011) => Math.abs(a - b) <= e;
    // reine Logik
    const n0 = TS.normLink({});
    assert.deepStrictEqual(n0, TS.LINK_DEF, 'fehlende Felder = neutral');
    assert.strictEqual(TS.shape(0.37, n0, true), 0.37, 'neutral: Wert bleibt gleich (alte Verknüpfungen unverändert)');
    assert.strictEqual(TS.shape(0, n0, true), 0);
    const nb = TS.normLink({ lo: 20, hi: 80, curve: 2, idle: 10, mode: 'mix', sens: 9, smooth: -5 });
    assert.ok(nb.sens === 5 && nb.smooth === 0 && nb.mode === 'mix', 'Grenzen geprüft');
    assert.ok(near(TS.shape(0.5, nb, true), 0.2 + 0.6 * 0.25), 'Bereich + Kurve');
    assert.strictEqual(TS.shape(0, nb, true), 0.1, 'Leerlauf solange der Avatar sendet');
    assert.strictEqual(TS.shape(0, nb, false), 0, 'ohne Signal kein Leerlauf');
    assert.strictEqual(TS.normLink({ lo: 90, hi: 50 }).lo, 45, 'Min unter Max');
    assert.ok(TS.smoothStep(0, 1, 100, 300) > 0.2 && TS.smoothStep(0, 1, 100, 300) < 0.35, 'Glättung');
    assert.strictEqual(TS.smoothStep(0, 1, 100, 0), 1, 'ohne Glättung sofort');
    assert.strictEqual(TS.smoothStep(0.005, 0, 50, 500), 0, 'fast aus → aus');
    const now = 100000;
    assert.ok(near(TS.motionLevel({ speed: 1, at: now }, now, 1), 0.5), 'Bewegung: 1 Tiefe/s = 50 %');
    assert.ok(TS.motionLevel({ speed: 1, at: now - 1500 }, now, 1) < 0.01, 'Bewegung klingt ohne neue Werte ab');
    assert.strictEqual(TS.pickMode(0.3, 0.8, 'depth'), 0.3); assert.strictEqual(TS.pickMode(0.3, 0.8, 'motion'), 0.8); assert.strictEqual(TS.pickMode(0.3, 0.8, 'mix'), 0.8);
    assert.deepStrictEqual(TS.strongest([0.2, 0.7, 0.5]), { win: 1, v: 0.7 }); assert.strictEqual(TS.strongest([0, 0]).win, -1);
    // Stroker-Planer: tief = unten, Dauer passt zum Höchsttempo, Ruhestellung, Mindestabstand
    const st = { pos: 1, at: 0, activeAt: 0 }, o = { min: 10, max: 90, speed: 2, rest: 100, rest_after: 3000, every: 90 };
    let p = TS.linPlan(st, 1, 1000, o);
    assert.ok(near(p.position, 0.1) && p.duration >= Math.round(0.9 / 2 * 1000) - 1, 'volle Tiefe → unten, nicht schneller als 2 Hübe/s: ' + JSON.stringify(p));
    assert.strictEqual(TS.linPlan(st, 0.5, 1050, o), null, 'Mindestabstand');
    p = TS.linPlan(st, 0.5, 1200, o); assert.ok(near(p.position, 0.5), 'halbe Tiefe → Mitte des Bereichs');
    assert.strictEqual(TS.linPlan(st, 0, 2000, o), null, 'kurz nichts → bleibt stehen');
    p = TS.linPlan(st, 0, 5000, o); assert.ok(near(p.position, 0.9), 'länger nichts → Ruhestellung oben');
    assert.strictEqual(TS.linPlan({ pos: 0.9, at: 0, activeAt: 0 }, 0, 9000, o), null, 'nie aktiv → keine Bewegung');
    // TPS & Zonen-Liste
    assert.deepStrictEqual([H.parse('TPS_Internal/Orf/Anal/Depth_In').sys, H.parse('TPS_Internal/Orf/Anal/Depth_In').kind, H.parse('TPS_Internal/Orf/Anal/Depth_In').key], ['tps', 'sockets', 'penothers']);
    assert.ok(H.parse('TPS_Internal/Pen/Dick/RootRoot').kind === 'plugs' && H.parse('TPS_Internal/Pen/Dick/Other').meta, 'TPS-Hilfswerte zählen nicht');
    assert.ok(H.isNsfw('TPS_Internal/Pen/Dick/RootRoot'), 'TPS gilt als intim');
    assert.ok(H.detect(['TPS_Internal/Orf/Anal/Depth_In']).tps.sockets.includes('Anal'));
    const sl = TS.sourceList({ plugs: {}, sockets: { Vag: { penothers: { v: 0.5, at: now }, touchself: { v: 0.2, at: now } } }, touch: {} }, ['OGB/Touch/Ears/Others', 'OGB/Plug/Dick/LengthMult1'], now, now - 3000);
    assert.deepStrictEqual(sl.map(s => [s.id, s.others, s.self, s.live]), [['sockets:Vag', 50, 20, true], ['touch:Ears', 0, 0, false]], 'Zonen aus Live-Werten + Parameter-Liste, ohne Maß-Werte');
    // Vorlagen & Code
    for (const id of Object.keys(TS.PRESETS)) { const l = TS.autoLinks(id); assert.ok(l.length >= 2 && l.every(x => x.src && !x.src.pen_self && !x.src.touch_self), id + ': nur fremde Berührungen'); }
    assert.ok(TS.autoLinks('beruehrung').every(x => !x.src.pen_others), 'nur Berührung: kein Eindringen');
    assert.deepStrictEqual(TS.importCode(TS.exportCode({ A: [{ type: 'constant', value: 5 }] }, {})).links.A[0].value, 5);
    assert.strictEqual(TS.importCode('NXTL1.kaputt'), null); assert.strictEqual(TS.importCode('hallo'), null);

    // mit der App (nur Mocks)
    const { NexusApp } = require('../backend/app');
    const { hashId } = require('../backend/nsfw');
    const OWNER = 'usr_' + 'e'.repeat(8) + '-1111-2222-3333-444444444444';
    process.env.NEXUS_OWNER_HASH = hashId(OWNER);
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-83-')) } });
    app.game.osc.stopListen();
    app.vrc.account = () => ({ vrc_id: OWNER, me: {}, display_name: 'X' });
    grant18(app);
    const t = app.toys, sent = [];
    try {
        t.ws = { readyState: 1, send() {} }; t.req = async m => { sent.push(m); return {}; };
        t.addDevice({ DeviceIndex: 0, DeviceName: 'Vibi', DeviceMessages: { ScalarCmd: [{ StepCount: 100, ActuatorType: 'Vibrate' }] } });
        t.addDevice({ DeviceIndex: 1, DeviceName: 'Stroker', DeviceMessages: { LinearCmd: [{ StepCount: 100 }] } });
        const lastScalar = () => { const l = sent.filter(m => m.ScalarCmd && m.ScalarCmd.DeviceIndex === 0); return l.length ? l[l.length - 1].ScalarCmd.Scalars[0].Scalar : null; };
        const osc = (n, v) => t.onOsc('/avatar/parameters/' + n, [v]);
        assert.strictEqual(t.status().devices[0].src_mode, 'off', 'ohne Verknüpfung: aus');
        // Einfach: folgt meinem Avatar
        let r = await app.post({ act: 'toys_follow', name: 'Vibi', mode: 'simple', preset: 'normal' }, {});
        assert.ok(r.cfg.links_on && r.devices[0].src_mode === 'simple' && /folgt deinem Avatar/.test(r.msg), 'Einschalten aktiviert die Avatar-Steuerung');
        osc('OGB/Socket/Vag/DepthOthers', 0.6); osc('OGB/Socket/Vag/DepthSelf', 1);
        t.compute(); await U.sleep(20);
        const info = t.status().link_info.Vibi;
        assert.ok(info && info.win === 1 && near(info.vals[1] / 100, 0.05 + 0.95 * 0.6, 0.02), 'Sockets gewinnt, eigene Tiefe ignoriert: ' + JSON.stringify(info));
        assert.ok(near(lastScalar(), info.lv / 100, 0.02), 'Gerät bekommt die stärkste Quelle');
        assert.ok(t.status().sources.some(s => s.id === 'sockets:Vag' && s.others === 60 && s.self === 100), 'Zone mit Live-Wert');
        let live = await app.post({ act: 'toys_live' }, {});
        assert.ok(live.connected && live.devices.length === 2 && live.link_info.Vibi, 'schlanker Live-Stand');
        // Experte: startet mit der Vorlage, eigene Einstellungen wirken
        r = await app.post({ act: 'toys_follow', name: 'Vibi', mode: 'expert', preset: 'sanft' }, {});
        assert.strictEqual(r.cfg.links.Vibi.length, 3, 'Experte startet mit den Quellen der Vorlage');
        const L = r.cfg.links; L.Vibi = [Object.assign({}, L.Vibi[1], { mode: 'depth', lo: 0, hi: 50, curve: 1, smooth: 0 })];
        await app.post({ act: 'toys_cfg', links: JSON.stringify(L) }, {});
        osc('OGB/Socket/Vag/DepthOthers', 0.8); t.compute(); await U.sleep(20);
        assert.ok(near(lastScalar(), 0.4), 'Bereich 0–50 % bei Tiefe 0,8 = 40 %: ' + lastScalar());
        // Bewegung statt Tiefe
        L.Vibi[0].mode = 'motion'; await app.post({ act: 'toys_cfg', links: JSON.stringify(L) }, {});
        await U.sleep(60); osc('OGB/Socket/Vag/DepthOthers', 0.2); t.compute(); await U.sleep(20);
        assert.ok(lastScalar() > 0.1, 'schnelle Bewegung → Stärke');
        // Stroker folgt der Tiefe
        await app.post({ act: 'toys_dev', name: 'Stroker', data: JSON.stringify({ lin_mode: 'follow', lin_min: 0, lin_max: 100, lin_speed: 3 }) }, {});
        await app.post({ act: 'toys_follow', name: 'Stroker', mode: 'simple', preset: 'normal' }, {});
        osc('OGB/Socket/Vag/DepthOthers', 0.75); t.compute();
        const sd = t.devices.get(1); await t.drive(sd, false);
        const lin = sent.filter(m => m.LinearCmd && m.LinearCmd.DeviceIndex === 1).pop();
        assert.ok(lin && near(lin.LinearCmd.Vectors[0].Position, 0.25) && lin.LinearCmd.Vectors[0].Duration >= 90, 'Tiefe 0,75 → Position 0,25 (Buttplug LinearCmd): ' + JSON.stringify(lin));
        // Ampel rot hat Vorrang
        await app.post({ act: 'toys_consent', light: 'red' }, {});
        assert.ok(!t.cfg().links_on && t.linDepth.size === 0, 'Rot stoppt alles und schaltet die Avatar-Steuerung aus');
        await app.post({ act: 'toys_cfg', links_on: '1' }, {});
        sd.linOn = true; sd.linSt = null; const n1 = sent.length; t.compute(); await t.drive(sd, false); await U.sleep(10);
        assert.ok(sent.slice(n1).some(m => m.StopDeviceCmd && m.StopDeviceCmd.DeviceIndex === 1) && !sent.slice(n1).some(m => m.LinearCmd), 'bei Rot fährt der Stroker nicht');
        await app.post({ act: 'toys_consent', light: 'green' }, {});
        // Höchststärke deckelt alles
        await app.post({ act: 'toys_cfg', max: '30', links_on: '1' }, {});
        osc('OGB/Socket/Vag/DepthOthers', 1); L.Vibi[0] = Object.assign(L.Vibi[0], { mode: 'depth', hi: 100 }); await app.post({ act: 'toys_cfg', links: JSON.stringify(L) }, {});
        t.compute(); await U.sleep(20);
        assert.ok(lastScalar() <= 0.3 + 1e-9, 'Höchststärke deckelt: ' + lastScalar());
        await app.post({ act: 'toys_cfg', max: '100' }, {});
        // Avatar-Wechsel: nur Zonen vom aktuellen Avatar
        t.onOsc('/avatar/change', ['avtr_x']);
        assert.ok(!t.status().sources.some(s => s.id === 'sockets:Vag' && s.live), 'nach Avatar-Wechsel keine alten Live-Zonen');
        // Teilen als Text
        const ex = await app.post({ act: 'toys_links_export', name: 'Vibi' }, {});
        assert.ok(ex.code.startsWith('NXTL1.'));
        await app.post({ act: 'toys_follow', name: 'Stroker', mode: 'off' }, {});
        r = await app.post({ act: 'toys_links_import', code: ex.code, name: 'Stroker' }, {});
        assert.ok(r.cfg.links.Stroker && r.cfg.links.Stroker[0].hi === 100 && r.cfg.links.Vibi, 'auf anderes Gerät übernommen, bestehende bleiben: ' + r.msg);
        await assert.rejects(app.post({ act: 'toys_links_import', code: 'quatsch' }, {}), /kein Zuordnungs-Code/);
        // ALLES STOPPEN
        await app.post({ act: 'toys_stop' }, {});
        assert.ok(!t.cfg().links_on && !t.linkInfo.size, 'Stopp schaltet die Avatar-Steuerung aus');
        // ohne Freigabe nichts
        grant18(app, false);
        await assert.rejects(app.post({ act: 'toys_live' }, {}), /Nicht freigeschaltet/);
        await assert.rejects(app.post({ act: 'toys_follow', name: 'Vibi', mode: 'simple' }, {}), /Nicht freigeschaltet/);
    } finally { t.stop(); app.tools.stop(); delete process.env.NEXUS_OWNER_HASH; }
});

test('🔞 Stream Deck (zweites Plugin, nur Webseite): gleicher Schlüssel, Recht + 18+ nötig, Panik/Stopp/Safeword/Rot immer, falscher Schlüssel 401, Plugin gegen nachgebaute Stream-Deck-App, Neo-Infoleiste, nicht im Release', async () => {
    const { NexusApp } = require('../backend/app');
    const { hashId } = require('../backend/nsfw');
    const { WebSocketServer } = require('ws');
    const { spawn } = require('child_process');
    const OWNER = 'usr_' + 'e'.repeat(8) + '-1111-2222-3333-444444444444';
    process.env.NEXUS_OWNER_HASH = hashId(OWNER);
    const db = await openDatabase(null);
    const enc = { encrypt: s => 'ENC:' + Buffer.from(s).toString('base64'), decrypt: s => Buffer.from(String(s).replace(/^ENC:/, ''), 'base64').toString() };
    const app = new NexusApp({ db, crypt: enc, noTimers: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-sda-')) } });
    app.game.osc.stopListen(); app.tools.alert = () => {}; app.game.osc.chatbox = async () => {}; app.game.osc.sendParam = async () => {};
    app.vrc.account = () => ({ vrc_id: OWNER, me: {}, display_name: 'X' });
    app.account.action = async () => { throw new Error('offline (Test)'); };   // Panik: NSFW wird dann lokal aus gemerkt
    const PORT = 17996;
    app.settings.save({ 'int.api': true, 'int.api_port': PORT });
    app.tools.api.apply();
    await U.sleep(100);
    const tok = app.settings.get('int.api_token'), t = app.toys, sent = [];
    const call = async (method, p, body, key = tok) => { const r = await fetch('http://127.0.0.1:' + PORT + '/api/' + p, { method, headers: { 'X-Nexus-Token': key, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { code: r.status, d: await r.json().catch(() => ({})) }; };
    const adult = (o, x, key) => call('POST', 'adult', Object.assign({ op: o }, x || {}), key);
    let child = null, wss = null;
    try {
        // falscher Schlüssel → 401, auch für Panik
        assert.strictEqual((await call('GET', 'adult/state', null, 'falsch')).code, 401);
        assert.strictEqual((await adult('panic', {}, 'falsch')).code, 401, 'falscher Schlüssel: auch Panik abgelehnt');
        // ohne Recht und ohne 18+: gesperrt, keine 🔞-Daten
        let r = await call('GET', 'adult/state');
        assert.ok(r.code === 200 && r.d.locked && r.d.why === 'right' && r.d.level === undefined && r.d.patterns === undefined, 'gesperrt ohne Freigabe, ohne Daten: ' + JSON.stringify(r.d));
        await assert.rejects(app.post({ act: 'sdadult_set', on: '1' }, {}), /Nicht freigeschaltet/, 'Recht lässt sich nur mit 18+ einschalten');
        assert.strictEqual(app.sdadult.ui().visible, false, 'Schalter in der App ohne 18+ unsichtbar');
        for (const [o, x] of [['level', { level: 50 }], ['level_step', { step: 10 }], ['pattern', { id: 'welle' }], ['surprise'], ['private'], ['follow'], ['scene'], ['fade'], ['consent', { light: 'green' }], ['consent', { light: 'next' }]]) {
            r = await adult(o, x);
            assert.ok(r.code === 403 && r.d.locked, o + ' gesperrt: ' + JSON.stringify(r));
        }
        // Sicherheits-Aktionen gehen immer
        for (const [o, x] of [['stop'], ['safeword'], ['consent', { light: 'red' }], ['panic']]) { r = await adult(o, x); assert.ok(r.code === 200 && r.d.ok, o + ' geht immer: ' + JSON.stringify(r)); }
        assert.strictEqual(t.consent, 'red', 'Ampel-Rot auch gesperrt');
        // /api/action und Mehrfach-Aktionen erreichen die 🔞-Aktionen nie
        r = await call('POST', 'action', { action: 'multi', steps: [{ action: 'level', level: 50 }] });
        assert.ok(r.code === 400 && /Unbekannte Aktion/.test(r.d.error), 'Mehrfach-Aktion kennt keine 🔞-Aktion');
        // 18+ freigeschaltet, Recht noch aus → weiter gesperrt
        grant18(app);
        r = await call('GET', 'adult/state');
        assert.ok(r.d.locked && r.d.why === 'right', 'ohne bewusst erlaubtes Recht gesperrt');
        assert.strictEqual(app.sdadult.ui().visible, true);
        r = await app.post({ act: 'sdadult_set', on: '1' }, {});
        assert.ok(r.on && /erlaubt/.test(r.msg));
        assert.ok((await app.post({ act: 'tools_settings' }, {})).status.sd_adult.on, 'Werkzeuge → Stream Deck zeigt den Schalter');
        // App-Schlüssel ohne Stufe „alles“ → gesperrt
        const k = app.ctools.createApp('Bot', 'avatar').key;
        r = await call('GET', 'adult/state', null, k);
        assert.ok(r.d.locked && r.d.why === 'scope', 'App-Schlüssel „Avatar“ reicht nicht');
        assert.strictEqual((await adult('level', { level: 20 }, k)).code, 403);
        assert.strictEqual((await adult('stop', {}, k)).code, 200, 'Stopp auch mit kleinem App-Schlüssel');
        // Geräte (Mock)
        t.ws = { readyState: 1, send() {} }; t.req = async m => { sent.push(m); return {}; };
        t.addDevice({ DeviceIndex: 0, DeviceName: 'Lush', DeviceMessageTimingGap: 0, DeviceMessages: { ScalarCmd: [{ StepCount: 20, ActuatorType: 'Vibrate' }] } });
        await U.sleep(30);
        r = await call('GET', 'adult/state');
        assert.ok(!r.d.locked && r.d.devices === 1 && r.d.patterns.some(p => p.id === 'welle') && r.d.consent === 'red', 'freigegeben: ' + JSON.stringify(r.d).slice(0, 200));
        await adult('consent', { light: 'green' });
        assert.strictEqual(t.consent, 'green');
        r = await adult('level', { level: 40 });
        assert.ok(r.code === 200 && t.status().devices[0].level === 40, 'Stärke setzen: ' + JSON.stringify(r));
        await adult('level_step', { step: 15 });
        assert.strictEqual(t.status().devices[0].level, 55, 'Stärke +15');
        await adult('level_step', { step: -80 });
        assert.strictEqual(t.status().devices[0].level, 0, 'nicht unter 0');
        // Labor-Muster erscheinen in der Liste und lassen sich starten
        await app.post({ act: 'toys_lab_cfg', timelines: JSON.stringify([{ id: 'ramp', name: 'Rampe', points: [[0, 0], [10, 100], [20, 0]] }]) }, {});
        assert.ok((await call('GET', 'adult/state')).d.patterns.some(p => p.id === 't:ramp'), 'Labor-Muster in der Auswahl');
        r = await adult('pattern', { id: 't:ramp', strength: 70, toggle: '1' });
        assert.ok(r.d.running && t.pat && t.pat.id === 't:ramp', 'Muster läuft');
        r = await adult('pattern', { id: 't:ramp', toggle: '1' });
        assert.ok(!r.d.running && !t.pat, 'nochmal drücken stoppt');
        await adult('surprise'); assert.ok(t.pat && t.pat.surprise, 'Überraschung');
        r = await adult('private'); assert.ok(r.d.value && app.nsfw.private, 'Privat-Modus an');
        r = await adult('private', { on: '0' }); assert.ok(!r.d.value && !app.nsfw.private, 'Privat-Modus aus');
        r = await adult('follow'); assert.ok(r.d.value && t.status().devices[0].src_mode === 'simple', 'folgt meinem Avatar');
        assert.ok((await call('GET', 'adult/state')).d.follow);
        r = await adult('follow'); assert.ok(!r.d.value && t.status().devices[0].src_mode === 'off', 'Avatar-Steuerung aus');
        r = await adult('scene', { name: 'Test', minutes: 5 }); assert.ok(t.scene && t.scene.name === 'Test', 'Szene startet');
        assert.strictEqual((await call('GET', 'adult/state')).d.scene.name, 'Test');
        await adult('scene_stop'); assert.ok(!t.scene, 'Szene beendet');
        r = await adult('fade', { seconds: 20 }); assert.ok(t.lab.fade && /20 s/.test(r.d.msg), 'Ausklingen');
        await adult('consent', { light: 'next' }); assert.strictEqual(t.consent, 'yellow', 'Ampel weiter: Gelb');
        assert.strictEqual((await adult('quatsch')).code, 400);

        // ---------- Plugin gegen nachgebaute Stream-Deck-App ----------
        wss = new WebSocketServer({ port: 0, host: '127.0.0.1' });
        await new Promise(ok => wss.on('listening', ok));
        const got = []; let sock = null;
        wss.on('connection', s => { sock = s; s.on('message', m => got.push(JSON.parse(m))); });
        const PLUGIN = path.join(__dirname, '..', 'streamdeck-adult', 'de.ghostnode.vrcnexus.adult.sdPlugin', 'bin', 'plugin.js');
        child = spawn(process.execPath, [PLUGIN, '-port', String(wss.address().port), '-pluginUUID', 'UU', '-registerEvent', 'registerPlugin', '-info', '{}'], { stdio: 'ignore' });
        const wait = async (fn, ms = 6000) => { const s0 = Date.now(); while (Date.now() - s0 < ms) { const x = got.find(fn); if (x) return x; await U.sleep(40); } throw new Error('Zeitüberschreitung'); };
        const tx = o => sock.send(JSON.stringify(o));
        const P = 'de.ghostnode.vrcnexus.adult.';
        await wait(m => m.event === 'getGlobalSettings');
        tx({ event: 'didReceiveGlobalSettings', payload: { settings: { port: PORT, token: tok } } });
        const keys = { level: ['cL', { mode: 'set', value: 25 }], meter: ['cM', { show: 'level' }], consent: ['cC', {}], panic: ['cP', {}] };
        for (const [kk, [ctx, se]] of Object.entries(keys)) tx({ event: 'willAppear', action: P + kk, context: ctx, payload: { settings: se, controller: 'Keypad' } });
        tx({ event: 'willAppear', action: P + 'infobar', context: 'cN', payload: { settings: {}, controller: 'Neo' } });
        tx({ event: 'willAppear', action: P + 'dial', context: 'cD', payload: { settings: {}, controller: 'Encoder' } });
        const lay = await wait(m => m.event === 'setFeedbackLayout' && m.context === 'cN');
        assert.strictEqual(lay.payload.layout, 'layouts/infobar.json', 'Neo: eigenes Layout für die Infoleiste');
        await wait(m => m.event === 'setTitle' && m.context === 'cL' && /25 %/.test(m.payload.title));
        await wait(m => m.event === 'setImage' && m.context === 'cC' && m.payload.image.startsWith('data:image/svg+xml;base64,'));
        let n = got.length;
        tx({ event: 'keyDown', action: P + 'level', context: 'cL', payload: { settings: keys.level[1] } });
        assert.strictEqual((await wait(m => got.indexOf(m) >= n && m.context === 'cL' && ['showOk', 'showAlert'].includes(m.event))).event, 'showOk');
        assert.strictEqual(t.status().devices[0].level, 25, 'Taste setzt die Stärke');
        await wait(m => m.event === 'setTitle' && m.context === 'cM' && /Stärke\n\d+ %/.test(m.payload.title));
        const fb = await wait(m => m.event === 'setFeedback' && m.context === 'cN' && /^Stärke \d+ %/.test(m.payload.line1));
        assert.ok(fb.payload.lvl && typeof fb.payload.lvl.value === 'number' && /^data:image\/svg\+xml/.test(fb.payload.light), 'Infoleiste: Balken + Ampel-Punkt');
        await wait(m => m.event === 'setFeedback' && m.context === 'cD' && /%$/.test(m.payload.value));
        n = got.length;
        tx({ event: 'dialRotate', action: P + 'dial', context: 'cD', payload: { settings: { step: 5 }, ticks: 2, controller: 'Encoder' } });
        for (let i = 0; i < 50 && t.status().devices[0].level !== 35; i++) await U.sleep(40);
        assert.strictEqual(t.status().devices[0].level, 35, 'Regler: 2 Rasten × 5 %');
        // diskret: neutrale Wörter
        tx({ event: 'didReceiveGlobalSettings', payload: { settings: { port: PORT, token: tok, discreet: true } } });
        await wait(m => m.event === 'setFeedback' && m.context === 'cN' && /^Stufe /.test(m.payload.line1));
        await wait(m => m.event === 'setTitle' && m.context === 'cM' && /^Stufe\n/.test(m.payload.title));
        // Recht entziehen → Tasten zeigen „gesperrt“, Panik bleibt
        tx({ event: 'didReceiveGlobalSettings', payload: { settings: { port: PORT, token: tok } } });
        await app.post({ act: 'sdadult_set', on: '0' }, {});
        await wait(m => m.event === 'setTitle' && m.context === 'cL' && /gesperrt/.test(m.payload.title));
        await wait(m => m.event === 'setFeedback' && m.context === 'cN' && /gesperrt/.test(m.payload.line2));
        n = got.length;
        tx({ event: 'keyDown', action: P + 'level', context: 'cL', payload: { settings: keys.level[1] } });
        assert.strictEqual((await wait(m => got.indexOf(m) >= n && m.context === 'cL' && ['showOk', 'showAlert'].includes(m.event))).event, 'showAlert', 'gesperrt: Taste lehnt ab');
        await app.post({ act: 'sdadult_set', on: '1' }, {});
        n = got.length;
        tx({ event: 'keyDown', action: P + 'panic', context: 'cP', payload: { settings: {} } });
        assert.strictEqual((await wait(m => got.indexOf(m) >= n && m.context === 'cP' && ['showOk', 'showAlert'].includes(m.event))).event, 'showOk', 'Panik-Taste');
        assert.ok(!app.nsfw.access().unlocked && !t.status().devices[0].level, 'Panik: Spielzeug aus und 18+ aus');
        r = await call('GET', 'adult/state');
        assert.ok(r.d.locked && r.d.why === 'nsfw', 'nach der Panik gesperrt (18+ aus)');

        // ---------- Paket: gültiges .streamDeckPlugin, Bilder in allen Größen, nicht im Release ----------
        const { readZip } = require('../backend/nxp');
        const { pack, DIR } = require('../streamdeck-adult/tools/sync-web.js');
        const pk = pack(), zip = readZip(pk.buf, { limits: { files: 500, packed: 20 * 1048576, total: 50 * 1048576, file: 10 * 1048576 } });
        const names = Object.keys(zip);
        assert.ok(names.length > 20 && names.every(x => x.startsWith(DIR + '/')), 'ZIP mit genau einem *.sdPlugin-Ordner');
        const man = JSON.parse(zip[DIR + '/manifest.json']);
        const png = rel => { const b = zip[DIR + '/' + rel + '.png']; assert.ok(b, 'Bild fehlt: ' + rel); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
        assert.ok(man.UUID === 'de.ghostnode.vrcnexus.adult' && man.Software.MinimumVersion === '7.6' && zip[DIR + '/' + man.CodePath] && zip[DIR + '/' + man.PropertyInspectorPath]);
        assert.deepStrictEqual(png(man.Icon), [256, 256]); assert.deepStrictEqual(png(man.Icon + '@2x'), [512, 512]);
        assert.deepStrictEqual(png(man.CategoryIcon), [28, 28]); assert.deepStrictEqual(png(man.CategoryIcon + '@2x'), [56, 56]);
        for (const a of man.Actions) {
            assert.ok(a.UUID.startsWith(man.UUID + '.'), a.UUID);
            assert.deepStrictEqual(png(a.Icon), [20, 20]); assert.deepStrictEqual(png(a.Icon + '@2x'), [40, 40]);
            for (const s of a.States) { assert.deepStrictEqual(png(s.Image), [72, 72]); assert.deepStrictEqual(png(s.Image + '@2x'), [144, 144]); }
            assert.ok(a.Controllers.length && a.Controllers.every(c => ['Keypad', 'Encoder', 'Neo'].includes(c)));
        }
        for (const pl of [path.join(__dirname, '..', 'streamdeck-adult', DIR), path.join(__dirname, '..', 'streamdeck', 'de.ghostnode.vrcnexus.sdPlugin')]) {   // beide Infoleisten-Layouts: 232 × 50, keine Überlappung
            const L = JSON.parse(fs.readFileSync(path.join(pl, 'layouts', 'infobar.json'), 'utf8'));
            assert.strictEqual(L.controller, 'Neo');
            for (const it of L.items) { const [x, y, w, h] = it.rect; assert.ok(x >= 0 && y >= 0 && x + w <= 232 && y + h <= 50, it.key + ' passt in 232 × 50'); }
            for (const a of L.items) for (const b of L.items) if (a !== b && (a.zOrder || 0) === (b.zOrder || 0)) assert.ok(a.rect[0] + a.rect[2] <= b.rect[0] || b.rect[0] + b.rect[2] <= a.rect[0] || a.rect[1] + a.rect[3] <= b.rect[1] || b.rect[1] + b.rect[3] <= a.rect[1], a.key + '/' + b.key + ' überlappen');
        }
        const m1 = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'streamdeck', 'de.ghostnode.vrcnexus.sdPlugin', 'manifest.json'), 'utf8'));
        assert.ok(m1.Software.MinimumVersion === '7.6' && m1.Actions.some(a => a.UUID === 'de.ghostnode.vrcnexus.infobar' && a.Controllers.join() === 'Neo'), 'Plugin 1: Neo-Infoleiste (braucht Stream Deck 7.6)');
        const ib = require('../streamdeck/de.ghostnode.vrcnexus.sdPlugin/bin/plugin.js').infobarLines;
        assert.deepStrictEqual(ib({}, { game: { running: true, world: 'Testwelt', players: 7 }, heart: { on: true, active: true, bpm: 72 }, friends: { in_game: 3, online: 5 }, notifs: 2, warn: { present: 0 } }), ['Testwelt · 7 Spieler', '♥ 72 · 3 im Spiel · 🔔 2']);
        assert.deepStrictEqual(ib({ mode: 'custom', line1: 'A {x}', line2: '{y}' }, { vars: { x: '1' } }), ['A 1', '–']);
        // nicht im Release: weder electron-builder noch Workflow noch Android nehmen den Ordner mit
        const pj = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
        assert.ok(!JSON.stringify(pj.build).includes('streamdeck-adult') && !pj.build.files.some(f => /streamdeck/.test(f)), 'electron-builder ohne 🔞-Plugin');
        const wfDir = path.join(__dirname, '..', '..', '..', '.github', 'workflows');   // im Windows-Build liegt nur der App-Ordner vor
        if (fs.existsSync(wfDir)) for (const f of fs.readdirSync(wfDir)) assert.ok(!/streamdeck-adult|adult\.sdPlugin|Nexus-18/.test(fs.readFileSync(path.join(__dirname, '..', '..', '..', '.github', 'workflows', f), 'utf8')), 'Workflow ' + f + ' ohne 🔞-Plugin');
    } finally {
        if (child) child.kill(); if (wss) wss.close();
        app.tools.api.stop(); t.stop(); app.tools.stop(); delete process.env.NEXUS_OWNER_HASH;
    }
});

/** vroverlay.js ohne echtes Electron laden (CI installiert Electron ohne Programmdatei) */
function loadVrOverlay() { const M = require('module'), real = M._load; M._load = function (r, ...a) { if (r === 'electron') return { BrowserWindow: function () {} }; return real.call(this, r, ...a); }; try { delete require.cache[require.resolve('../vroverlay')]; return require('../vroverlay'); } finally { M._load = real; } }

test('9.0: 🥽 SteamVR-Werkzeuge – Geräte, Akku-Warnung (einmal je Schwelle, nach dem Laden erneut), Befehle an den Helfer (gemockt)', async () => {
    const { VrOverlay } = loadVrOverlay();
    const notes = [], sent = [];
    const vo = new VrOverlay({ exe: '/gibt/es/nicht.exe', notify: (t, b) => notes.push(t + ' ' + b) });
    vo.cfg = { 'vr.bat_warn': 20 };
    assert.ok(vo.wantHelper(), 'Werkzeuge sind ab Werk an');
    vo.cfg['vr.tools'] = false; assert.ok(!vo.wantHelper()); vo.cfg['vr.tools'] = true;
    const dev = (bat, chg) => ({ ev: 'devices', list: [{ i: 0, cls: 'hmd', on: true, bat: -1 }, { i: 1, cls: 'controller', role: 'left', model: 'Knuckles', serial: 'L1', on: true, bat, chg: !!chg }], area: [3, 2.5], ss: 1.5, ss_manual: true, render: [2000, 2000] });
    vo.onEvent(JSON.stringify(dev(55)));
    assert.strictEqual(vo.vrTools('state', {}).devices.list.length, 2); assert.deepStrictEqual(vo.devices.area, [3, 2.5]);
    assert.strictEqual(notes.length, 0);
    vo.onEvent(JSON.stringify(dev(18))); vo.onEvent(JSON.stringify(dev(17)));
    assert.strictEqual(notes.length, 1, 'einmal bei 20 %'); assert.ok(/Linker Controller/.test(notes[0]));
    vo.onEvent(JSON.stringify(dev(9))); assert.strictEqual(notes.length, 2, 'zweite Warnung bei 10 %');
    vo.onEvent(JSON.stringify(dev(9, true))); vo.onEvent(JSON.stringify(dev(15))); assert.strictEqual(notes.length, 3, 'nach dem Laden erneut');
    vo.cfg['vr.bat_notify'] = false; vo.batWarned = {}; vo.onEvent(JSON.stringify(dev(5))); assert.strictEqual(notes.length, 3, 'abschaltbar');
    assert.throws(() => vo.vrTools('haptic', { index: 1 }), /läuft nicht/);
    vo.proc = { stdin: { write: b => sent.push(JSON.parse(Buffer.from(b).subarray(5).toString('utf8'))) } };
    vo.vrTools('haptic', { index: '99', ms: '99999' });
    assert.deepStrictEqual(sent.pop(), { cmd: 'haptic', index: 63, ms: 3000 }, 'Grenzen');
    assert.ok(/150 %/.test(vo.vrTools('ss', { value: '1.5' }).msg)); assert.deepStrictEqual(sent.pop(), { cmd: 'ss', value: 1.5 });
    vo.vrTools('ss', { value: 'auto' }); assert.deepStrictEqual(sent.pop(), { cmd: 'ss', value: 0 });
    assert.throws(() => vo.vrTools('ss', { value: 'x' }), /Ungültig/);
    vo.proc = null;
});

test('9.0: Uhr – Akkus der SteamVR-Geräte (Aufbau, Drosselung mit eingespeister Zeit, Aus-Zustände)', () => {
    const { buildList, makeBat } = require('../backend/watchbat');
    const dv = (i, cls, role, bat, o) => Object.assign({ i, cls, role, model: 'M' + i, serial: 'S' + i, on: true, bat, chg: false }, o);
    const devs = [dv(3, 'tracker', '', 55), dv(2, 'controller', 'right', 40), dv(0, 'hmd', '', 80), dv(1, 'controller', 'left', 12, { chg: true }),
        dv(4, 'base', '', -1), dv(5, 'controller', 'left', 70, { on: false }), dv(6, 'tracker', '', -1), dv(7, 'other', '', 50)];
    const l = buildList(devs);
    assert.deepStrictEqual(l.map(x => x.kind), ['hmd', 'left', 'right', 'tracker'], 'Reihenfolge, ohne Basis/aus/ohne Akku/sonstige');
    assert.strictEqual(l[1].pct, 12); assert.strictEqual(l[1].chg, true); assert.strictEqual(l[1].id, 'S1');
    assert.strictEqual(buildList(null).length, 0);
    let now = 1000000; const bat = makeBat(() => now);
    const src = (list, warn) => ({ enabled: true, devices: { list, at: now }, warn });
    const a = bat(src(devs, 20));
    assert.strictEqual(a.warn, 20); assert.strictEqual(a.list.length, 4);
    now += 5000; assert.strictEqual(bat(src(devs, 20)), a, 'unverändert → dieselbe Nutzlast');
    const d39 = devs.map(d => d.i === 2 ? Object.assign({}, d, { bat: 39 }) : d);
    now += 5000; const b = bat(src(d39, 20));
    assert.notStrictEqual(b, a, 'Änderung um 1 % → neu'); assert.strictEqual(b.list[2].pct, 39);
    now += 5000; assert.strictEqual(bat(src(d39, 20)), b);
    now += 60000; const c = bat(src(d39, 20));
    assert.notStrictEqual(c, b, 'spätestens nach 60 s neu'); assert.strictEqual(c.t, now);
    assert.strictEqual(bat(src(devs, 99)).warn, 60, 'Schwelle begrenzt (5–60)');
    assert.strictEqual(bat(src(devs, 'x')).warn, 20, 'Standard 20 %');
    assert.strictEqual(bat({ enabled: false, devices: { list: devs, at: now } }), null, 'Werkzeuge aus → nichts');
    assert.strictEqual(bat(null), null); assert.strictEqual(bat({ enabled: true, devices: null }), null);
    assert.strictEqual(bat({ enabled: true, devices: { list: devs, at: now - 6 * 60000 } }), null, 'veraltete Daten → nichts');
    assert.strictEqual(bat(src([dv(4, 'base', '', -1)], 20)), null, 'keine Geräte mit Akku → nichts');
    // Anbindung in Watch.batInfo: Host liefert vrTools('state'); ohne Host oder mit vr.tools=false kein „bat“
    const { Watch } = require('../backend/watch');
    const w = Object.create(Watch.prototype); w.batOut = makeBat(() => Date.now());
    const mk = (tools, host) => { w.app = { tools: { host }, settings: { get: k => ({ 'vr.tools': tools, 'vr.bat_warn': 25 })[k] } }; return w.batInfo(); };
    const host = { vrTools: op => { assert.strictEqual(op, 'state'); return { devices: { list: devs, at: Date.now() } }; } };
    const r = mk(true, host); assert.strictEqual(r.warn, 25); assert.strictEqual(r.list.length, 4);
    assert.strictEqual(mk(false, host), null, 'SteamVR-Werkzeuge aus'); assert.strictEqual(mk(true, {}), null, 'kein Host');
    assert.strictEqual(mk(true, { vrTools: () => { throw new Error('x'); } }), null, 'Fehler → nichts');
});

test('9.1: Layout je Seite (ui.card_sizes) – Unterseiten-Schlüssel, Spaltenzahl der Listen und Reihenfolge der Bereichskarten', async () => {
    const { Settings } = require('../backend/settings');
    const db = await openDatabase(null);
    const s = new Settings(db);
    s.save({ 'ui.card_sizes': {
        'nsfw#lust': { pcs: 'l', '@order:nc-grid': ['pcs', 'stimm-kopplung', 'pcs', 'BÖSE', 7, 'szenen-timer'] },
        'locations': { '@cols:locbox': '3', '@cols:zu-viel': '5', '@cols:zahl': 2, '@order:leer': [], '@order:kein-array': 'pcs' },
        'tools#t9-steamvr~x': { a: 'xl' }, 'böse seite': { a: 'm' },
    } });
    assert.deepStrictEqual(s.get('ui.card_sizes'), {
        'nsfw#lust': { pcs: 'l', '@order:nc-grid': ['pcs', 'stimm-kopplung', 'szenen-timer'] },
        locations: { '@cols:locbox': '3' },
        'tools#t9-steamvr~x': { a: 'xl' },
    }, 'nur gültige Spalten (1–4) und Reihenfolgen (Schlüssel, ohne Doppelte); Unterseiten bleiben erhalten');
    const s2 = new Settings(db);
    assert.deepStrictEqual(s2.get('ui.card_sizes').locations, { '@cols:locbox': '3' }, 'bleibt nach Neustart');
});

test('9.0: Kachel-Größen (ui.card_sizes) – nur s|m|l|xl, begrenzt, bleibt gespeichert, nicht im Einstellungs-Formular', async () => {
    const { Settings, TABS } = require('../backend/settings');
    const db = await openDatabase(null);
    const s = new Settings(db);
    assert.deepStrictEqual(s.get('ui.card_sizes'), {});
    s.save({ 'ui.card_sizes': { friends: { 'meine-liste': 'xl', zwei: 'S', drei: 'riesig', 'böse key': 'm', vier: 7 }, 'seite mit leerzeichen': { a: 'm' }, leer: { x: 'q' }, tools: ['m'] } });
    assert.deepStrictEqual(s.get('ui.card_sizes'), { friends: { 'meine-liste': 'xl' } }, 'ungültige Größen/Schlüssel/Seiten verworfen');
    s.save({ 'ui.card_sizes': 'quatsch' });
    assert.deepStrictEqual(s.get('ui.card_sizes'), {}, 'kein Objekt → leer');
    const big = {};
    for (let p = 0; p < 300; p++) { big['p' + p] = {}; for (let c = 0; c < 300; c++) big['p' + p]['c' + c] = 'l'; }
    s.save({ 'ui.card_sizes': big });
    const kept = s.get('ui.card_sizes');
    assert.ok(Object.keys(kept).length <= 120 && Object.values(kept).every(o => Object.keys(o).length <= 120), 'Größe begrenzt');
    s.save({ 'ui.card_sizes': { notifs: { a: 'l', b: 's' } } });
    const s2 = new Settings(db);                                     // „Neustart“: aus der Datenbank neu lesen
    assert.deepStrictEqual(s2.get('ui.card_sizes'), { notifs: { a: 'l', b: 's' } });
    assert.deepStrictEqual(s2.ui()['ui.card_sizes'], { notifs: { a: 'l', b: 's' } }, 'kommt mit window.VRCX.ui in die Oberfläche');
    assert.ok(!TABS.layout && s2.schema().fields.find(f => f.key === 'ui.card_sizes').tab === 'layout', 'eigener, nicht angezeigter Reiter');
    s2.save({ 'ui.card_sizes': {} });
    assert.deepStrictEqual(s2.get('ui.card_sizes'), {}, 'Zurücksetzen');
});

test('9.0: 📐 Spielbereich-Profile, 🖥 Render-Auflösung je Welt, 📍 Tracker, 🔋 HUD-Akkus (Helfer gemockt)', async () => {
    const V = require('../backend/vrtools');
    const I = [1, 0, 0, 0.5, 0, 1, 0, 0, 0, 0, 1, -1.25];
    const quad = [0, 0, 0, 0, 2.43, 0, 1, 2.43, 0, 1, 0, 0];
    const area = { std: I, sit: I, size: [3, 2.5], bounds: quad.concat(quad) };
    // Prüfung: gültig / ungültig
    assert.deepStrictEqual(V.validateArea(area).size, [3, 2.5]);
    assert.ok(V.validPose(I));
    assert.ok(!V.validPose([2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]), 'skaliert');
    assert.ok(!V.validPose([-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]), 'gespiegelt');
    assert.ok(!V.validPose([1, 0, 0, 999, 0, 1, 0, 0, 0, 0, 1, 0]), 'zu weit weg');
    assert.ok(!V.validPose(I.slice(0, 11)) && !V.validPose(I.map((v, i) => (i === 3 ? NaN : v))));
    assert.throws(() => V.validateArea(Object.assign({}, area, { bounds: [1, 2, 3] })), /Begrenzung/);
    assert.throws(() => V.validateArea(Object.assign({}, area, { size: [-1, 2] })), /Größe/);
    assert.throws(() => V.validateArea(Object.assign({}, area, { std: 'x' })), /stehend/);
    assert.throws(() => V.validateArea(Object.assign({}, area, { sit: [0] })), /sitzend/);
    assert.throws(() => V.areaCommand({}), /stehend/);
    const c = V.areaCommand(area, 'q1');
    assert.strictEqual(c.cmd, 'area_set'); assert.strictEqual(c.id, 'q1'); assert.strictEqual(c.bounds.length, 24); assert.deepStrictEqual(c.sit, I);
    assert.ok(!('sit' in V.areaCommand(Object.assign({}, area, { sit: null }))));
    assert.throws(() => V.parseArea({ ok: false, msg: 'Kein Spielbereich eingerichtet' }), /Kein Spielbereich/);
    // Regeln je Welt
    const W1 = 'wrld_11111111-2222-3333-4444-555555555555', W2 = 'wrld_aaaaaaaa-2222-3333-4444-555555555555';
    const rc = V.cleanRules({ on: true, def: 'keep', rules: [{ world: 'wrld_11111111-2222-3333-4444-555555555555'.toUpperCase().replace('WRLD', 'wrld'), value: 9 }, { world: W1, value: 1 }, { world: 'quatsch', value: 1 }, { world: W2, value: 'x' }] });
    assert.deepStrictEqual(rc.rules, [{ world: W1, name: '', value: 5 }], 'klein geschrieben, begrenzt, doppelt/ungültig raus');
    assert.deepStrictEqual(V.ssForWorld(rc, W1), { value: 5, rule: true });
    assert.strictEqual(V.ssForWorld(rc, W2), null, 'unverändert');
    assert.deepStrictEqual(V.ssForWorld(Object.assign({}, rc, { def: 'auto' }), W2), { value: 0, rule: false });
    assert.deepStrictEqual(V.ssForWorld(V.cleanRules({ def: '1.25' }), W2), { value: 1.25, rule: false });
    assert.strictEqual(V.ssValue('auto'), 0); assert.strictEqual(V.ssValue('0.1'), 0.2); assert.throws(() => V.ssValue('abc'), /Ungültiger Wert/);

    // App mit gemocktem Helfer
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const calls = [];
    let live = JSON.parse(JSON.stringify(area)), failSet = false;
    const devices = { list: [{ i: 0, cls: 'hmd', on: true, bat: -1 }, { i: 1, cls: 'controller', role: 'left', on: true, bat: 15, serial: 'CL' }, { i: 2, cls: 'controller', role: 'right', on: true, bat: 80, chg: true, serial: 'CR' },
        { i: 3, cls: 'tracker', on: true, bat: 60, serial: 'LHR-1', trk: 'ok', trole: 'TrackerRole_Waist' }, { i: 4, cls: 'tracker', on: true, bat: 9, serial: 'LHR-2', trk: 'range', trole: 'TrackerRole_None' }] };
    const host = { userData: os.tmpdir(), notify: () => {}, vrTools: (op, input) => {
        calls.push([op, input]);
        if (op === 'state') return { running: true, devices };
        if (op === 'area_get') return Promise.resolve(Object.assign({ ev: 'area', ok: true }, JSON.parse(JSON.stringify(live))));
        if (op === 'area_set') { V.areaCommand(input.data); if (failSet) return Promise.resolve({ ok: false, msg: 'abgelehnt' }); live = JSON.parse(JSON.stringify(input.data)); return Promise.resolve({ ok: true }); }
        if (op === 'ss') return { msg: 'ok' };
        if (op === 'find') return { msg: 'Markierung' };
        throw new Error('?');
    } };
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host, noTimers: true });
    app.game.osc.stopListen();
    try {
        const P = (act, x) => app.post(Object.assign({ act }, x || {}), {});
        await assert.rejects(P('svr_area_save', { name: '  ' }), /Namen/);
        let s = await P('svr_area_save', { name: 'Wohnzimmer' });
        assert.strictEqual(s.profiles.length, 1); assert.strictEqual(s.profiles[0].quads, 2);
        const id1 = s.profiles[0].id;
        live.std = [1, 0, 0, 2, 0, 1, 0, 0, 0, 0, 1, 2]; live.size = [2, 2];
        s = await P('svr_area_save', { name: 'Büro' });
        const id2 = s.profiles[1].id;
        s = await P('svr_area_rename', { id: id2, name: 'Arbeitszimmer' }); assert.strictEqual(s.profiles[1].name, 'Arbeitszimmer');
        // anwenden: erst Sicherung, dann schreiben
        s = await P('svr_area_apply', { id: id1 });
        assert.deepStrictEqual(live.size, [3, 2.5]); assert.ok(s.backup && s.backup.name === 'Wohnzimmer');
        const ops = calls.map(x => x[0]).filter(o => o.startsWith('area'));
        assert.deepStrictEqual(ops.slice(-2), ['area_get', 'area_set'], 'Sicherung vor dem Schreiben');
        s = await P('svr_area_undo'); assert.deepStrictEqual(live.size, [2, 2], 'Rückgängig'); assert.strictEqual(s.backup, null);
        await assert.rejects(P('svr_area_undo'), /Keine Sicherung/);
        // kaputtes Profil wird nie geschrieben
        const bad = app.vrtools.profiles(); bad[0].data.std = [9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9]; db.setSetting('svr_areas', JSON.stringify(bad));
        const n = calls.length;
        await assert.rejects(P('svr_area_apply', { id: id1 }), /stehend/);
        assert.strictEqual(calls.length, n, 'nichts an den Helfer');
        failSet = true; await assert.rejects(P('svr_area_apply', { id: id2 }), /abgelehnt/); failSet = false;
        s = await P('svr_area_delete', { id: id1 }); assert.strictEqual(s.profiles.length, 1);
        await assert.rejects(P('svr_area_delete', { id: 'nix' }), /nicht gefunden/);

        // Render-Auflösung je Welt
        app.game.state.worldId = '';
        await assert.rejects(P('svr_ss_rule', { current: '1', value: '1.5' }), /keiner Welt/);
        app.game.state.worldId = W1; app.game.state.worldName = 'Pug';
        s = await P('svr_ss_rule', { current: '1', value: '1.5' }); assert.deepStrictEqual(s.ss.rules, [{ world: W1, name: 'Pug', value: 1.5 }]);
        s = await P('svr_ss_rule', { world: 'https://vrchat.com/home/world/' + W2, value: 'auto' }); assert.strictEqual(s.ss.rules[1].value, 0);
        await assert.rejects(P('svr_ss_rule', { world: 'wrld_kaputt' }), /Welt-ID/);
        const ss = () => calls.filter(x => x[0] === 'ss').map(x => x[1].value);
        app.vrtools.onGameEvent({ kind: 'world_join', world_id: W1, world_name: 'Pug' });
        assert.deepStrictEqual(ss(), [], 'aus = nichts');
        await P('svr_ss_cfg', { on: '1', def: 'keep' });
        app.vrtools.onGameEvent({ kind: 'world_join', world_id: W1, world_name: 'Pug' });
        app.vrtools.onGameEvent({ kind: 'world_join', world_id: W2, world_name: 'B' });
        app.vrtools.onGameEvent({ kind: 'world_join', world_id: 'wrld_00000000-0000-0000-0000-000000000000', world_name: 'C' });
        assert.deepStrictEqual(ss(), [1.5, 'auto'], 'Regel, Regel automatisch, ohne Regel unverändert');
        await P('svr_ss_cfg', { def: '1' });
        app.game.onEvent({ kind: 'world_join', world_id: 'wrld_00000000-0000-0000-0000-000000000000', world_name: 'C' });
        assert.deepStrictEqual(ss().pop(), 1, 'Standardwert (über GameLog)');
        s = await P('svr_ss_rule_del', { world: W2 }); assert.strictEqual(s.ss.rules.length, 1);

        // Tracker
        s = await P('svr_x_state');
        assert.strictEqual(s.trackers.list.length, 2); assert.strictEqual(s.trackers.list[0].svr_label, 'Hüfte'); assert.ok(!s.trackers.all_ok); assert.strictEqual(s.trackers.lost, 1);
        s = await P('svr_trk_label', { key: 'LHR-2', role: 'left_foot' }); assert.strictEqual(s.trackers.list[1].label, 'left_foot');
        await assert.rejects(P('svr_trk_label', { key: 'LHR-2', role: 'quatsch' }), /Rolle/);
        devices.list[4].trk = 'ok'; assert.ok((await P('svr_x_state')).trackers.all_ok);
        assert.ok(/Markierung/.test((await P('svr_find', { index: '4' })).msg));
        // HUD-Akkus nur mit vr.hud_bat; schwache zuerst
        assert.deepStrictEqual(app.hudState().bat, []);
        app.settings.save({ 'vr.hud_bat': true });
        const b = app.hudState().bat;
        assert.deepStrictEqual(b.map(x => x.label), ['Linker Fuß', 'L', 'Hüfte', 'R']);
        assert.ok(b[0].low && b[1].low && !b[3].low && b[3].chg);
        // bisherige Befehle laufen weiter
        assert.strictEqual((await P('svr_state')).running, true);
    } finally { app.tools.stop(); }
});

test('9.0: SteamVR-Helfer – Anfrage/Antwort mit id (Spielbereich), Prüfung vor dem Senden, Finden', async () => {
    const { VrOverlay } = loadVrOverlay();
    const sent = [];
    const vo = new VrOverlay({ exe: '/gibt/es/nicht.exe' });
    assert.throws(() => vo.vrTools('area_get', {}), /läuft nicht/);
    vo.proc = { stdin: { write: b => sent.push(JSON.parse(Buffer.from(b).subarray(5).toString('utf8'))) } };
    const p = vo.vrTools('area_get', {});
    const q = sent.pop(); assert.strictEqual(q.cmd, 'area_get'); assert.ok(q.id);
    vo.onEvent(JSON.stringify({ ev: 'area', id: 'fremd', ok: true }));
    vo.onEvent(JSON.stringify({ ev: 'area', id: q.id, ok: true, size: [1, 1] }));
    assert.deepStrictEqual((await p).size, [1, 1]);
    assert.throws(() => vo.vrTools('area_set', { data: { std: [1] } }), /stehend/);
    assert.strictEqual(sent.length, 0, 'ungültig → nichts gesendet');
    const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
    const p2 = vo.vrTools('area_set', { data: { std: I, size: [2, 2], bounds: [] } });
    const s2 = sent.pop(); assert.strictEqual(s2.cmd, 'area_set'); assert.deepStrictEqual(s2.std, I); assert.ok(!('sit' in s2));
    vo.onEvent(JSON.stringify({ ev: 'area_set', id: s2.id, ok: true }));
    assert.ok((await p2).ok);
    vo.vrTools('find', { index: '99', ms: '1' }); assert.deepStrictEqual(sent.pop(), { cmd: 'find', index: 63, ms: 1000 });
    vo.proc = null;
});

test('9.2: Profil bearbeiten – nur geänderte Felder, Prüfung (Bio, Sprachen, Links, Status), VRC+-Felder nur mit Fähigkeit, Fehler', async () => {
    const PE = require('../backend/profedit');
    const { NexusApp } = require('../backend/app');
    const API = 'https://api.test/api/1', FILE = 'file_00000000-0000-4000-8000-000000000001';
    const user = { id: 'usr_me', displayName: 'Ich', status: 'active', statusDescription: 'hallo', bio: 'alt', pronouns: 'sie/ihr', bioLinks: ['https://a.test'], tags: ['system_trust_known', 'language_deu', 'show_social_rank'], userIcon: '' };
    const cur = PE.normalize(user), caps = PE.capabilities(user), ctx = { apiBase: API };
    assert.deepStrictEqual(cur.languages, ['deu']);
    assert.ok(!caps.vrcPlus && !caps.userIcon && !caps.iconFrame, 'ohne VRC+ keine Zusatzfelder');
    // nichts geändert → leere Nutzlast
    assert.deepStrictEqual(PE.buildUpdate(cur, { status: 'active', statusDescription: 'hallo', bio: 'alt', pronouns: 'sie/ihr', bioLinks: ['https://a.test'], languages: ['deu'] }, caps, ctx), { payload: {}, changed: [] });
    // nur das Geänderte
    let r = PE.buildUpdate(cur, { status: 'busy', statusDescription: 'hallo', bio: 'neu' }, caps, ctx);
    assert.deepStrictEqual(r.payload, { status: 'busy', bio: 'neu' }); assert.deepStrictEqual(r.changed, ['status', 'bio']);
    r = PE.buildUpdate(cur, { statusDescription: '  ' }, caps, ctx); assert.deepStrictEqual(r.payload, { statusDescription: '' }, 'Text leeren ist eine Änderung');
    r = PE.buildUpdate(cur, { languages: ['eng', 'deu'] }, caps, ctx);
    assert.deepStrictEqual(r.payload, { tags: ['show_social_rank', 'language_eng', 'language_deu'] }, 'system_-Tags gehören VRChat, übrige bleiben');
    r = PE.buildUpdate(cur, { bioLinks: ['https://b.test', 'https://b.test', ''] }, caps, ctx); assert.deepStrictEqual(r.payload, { bioLinks: ['https://b.test'] }, 'Duplikate/Leere raus');
    // Prüfungen
    const bad = (ch, re) => assert.throws(() => PE.buildUpdate(cur, ch, caps, ctx), re);
    bad({ status: 'weg' }, /Ungültiger Status/);
    bad({ statusDescription: 'x'.repeat(33) }, /Status-Text/);
    bad({ pronouns: 'y'.repeat(33) }, /Pronomen/);
    bad({ bio: '🦊'.repeat(513) }, /Bio: höchstens 512/);
    assert.deepStrictEqual(PE.buildUpdate(cur, { bio: '🦊'.repeat(512) }, caps, ctx).changed, ['bio'], '512 Zeichen (nicht Bytes) sind erlaubt');
    bad({ languages: ['eng', 'fra', 'jpn', 'kor'] }, /höchstens 3/);
    bad({ languages: ['xx'] }, /Ungültige Sprache/);
    bad({ bioLinks: ['https://1.test', 'https://2.test', 'https://3.test', 'https://4.test'] }, /höchstens 3/);
    bad({ bioLinks: ['javascript:alert(1)'] }, /Ungültiger Link/);
    bad({ userIcon: FILE + ':1' }, /nicht verfügbar/);
    bad({ iconFrame: 'invt_x' }, /nicht verfügbar/);
    // VRC+: Bilder und Dekoration
    const plus = Object.assign({}, user, { tags: user.tags.concat('system_supporter'), userIcon: API + '/file/' + FILE + '/1' });
    const pc = PE.capabilities(plus), pcur = PE.normalize(plus);
    assert.ok(pc.vrcPlus && pc.userIcon && pc.profilePicOverride && pc.iconFrame && pc.nameplateEffect && pc.profileEffect);
    assert.deepStrictEqual(PE.buildUpdate(pcur, { userIcon: FILE + ':3', iconFrame: 'invt_f1' }, pc, ctx).payload, { userIcon: API + '/file/' + FILE + '/3', iconFrame: 'invt_f1' });
    assert.deepStrictEqual(PE.buildUpdate(pcur, { userIcon: '' }, pc, ctx).payload, { userIcon: '' }, 'Entfernen');
    assert.throws(() => PE.buildUpdate(pcur, { userIcon: 'file_kaputt' }, pc, ctx), /ungültiges Bild/);
    assert.throws(() => PE.buildUpdate(pcur, { profileEffect: 'a b' }, pc, ctx), /Ungültiger Wert/);

    // über die App: Abruf, Speichern (nur Änderungen an VRChat), Fehler von VRChat kommen als Meldung an
    const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir() } });
    app.game.osc.stopListen();
    app.vrc.account = () => ({ vrc_id: 'usr_me', cookie_jar: {}, display_name: 'Ich' });
    const calls = []; let live = Object.assign({}, user), fail = null;
    app.vrc.call = async (acc, m, p, q, b) => {
        calls.push([m, p, b]);
        if (p === '/users/usr_me' && m === 'GET') return live;
        if (p === '/users/usr_me' && m === 'PUT') { if (fail) throw new U.UserError(fail); live = Object.assign({}, live, b); return live; }
        if (p.startsWith('/cosmetics/index/')) return [];
        throw new U.UserError('unerwartet ' + m + ' ' + p);
    };
    const g = await app.post({ act: 'profedit_get' }, {});
    assert.strictEqual(g.cur.bio, 'alt'); assert.deepStrictEqual(g.cur.languages, ['deu']); assert.strictEqual(g.limits.bio, 512); assert.ok(!g.caps.vrcPlus && !('tags' in JSON.parse(JSON.stringify(g.cur))));
    calls.length = 0;
    const s1 = await app.post({ act: 'profedit_save', data: JSON.stringify({ status: 'active', bio: 'neu', pronouns: 'sie/ihr' }) }, {});
    assert.deepStrictEqual(s1.changed, ['bio']);
    assert.deepStrictEqual(calls.filter(c => c[0] === 'PUT').map(c => c[2]), [{ bio: 'neu' }], 'nur das geänderte Feld geht an VRChat');
    calls.length = 0;
    assert.strictEqual((await app.post({ act: 'profedit_save', data: JSON.stringify({ bio: 'neu' }) }, {})).msg, 'Keine Änderungen.');
    assert.ok(!calls.some(c => c[0] === 'PUT'), 'ohne Änderung kein PUT');
    await assert.rejects(app.post({ act: 'profedit_save', data: JSON.stringify({ bio: 'x'.repeat(600) }) }, {}), /Bio: höchstens 512/);
    await assert.rejects(app.post({ act: 'profedit_save', data: 'kaputt{' }, {}), /Ungültige Eingabe/);
    await assert.rejects(app.post({ act: 'profedit_save', data: JSON.stringify({ iconFrame: 'invt_x' }) }, {}), /nicht verfügbar/);
    assert.ok(!calls.some(c => c[0] === 'PUT'), 'abgelehnte Eingaben erreichen VRChat nicht');
    fail = 'VRChat sagt nein.';
    await assert.rejects(app.post({ act: 'profedit_save', data: JSON.stringify({ status: 'busy' }) }, {}), /VRChat sagt nein/);
    app.tools.stop();
});

test('9.3: Avatar-Galerie – Tags/Notizen lokal (Bereinigung, Löschen, 18+ nur freigeschaltet), Leistungs-Bewertung je Plattform (gemockt)', async () => {
    const { NexusApp } = require('../backend/app');
    const AGm = require('../backend/avatargallery');
    const A = n => 'avtr_' + String(n).padStart(8, '0') + '-1111-2222-3333-444444444444';
    // Bewertung: Standard-Variante zählt, Impostor nicht, ungültige Stufen („None“) fehlen, neueste Standard-Version gewinnt
    const pk = (platform, performanceRating, o) => Object.assign({ platform, performanceRating, variant: 'standard', created_at: '2026-01-01T00:00:00Z' }, o);
    assert.deepStrictEqual(AGm.perfOf([pk('standalonewindows', 'Poor'), pk('android', 'VeryPoor'), pk('standalonewindows', 'Excellent', { variant: 'impostor' }), pk('ios', 'None'), pk('web', 'Good')]), { PC: 'Poor', Quest: 'VeryPoor' });
    assert.deepStrictEqual(AGm.perfOf([pk('standalonewindows', 'Good', { created_at: '2026-01-01T00:00:00Z' }), pk('standalonewindows', 'Medium', { created_at: '2026-03-01T00:00:00Z' })]), { PC: 'Medium' });
    assert.deepStrictEqual(AGm.perfOf(null), {}); assert.deepStrictEqual(AGm.perfOf([{ platform: 'android' }]), {});
    assert.strictEqual(AGm.perfDetail([pk('android', 'Good', { unityVersion: '2022.3.22f1' })]).Quest.unity, '2022.3.22f1');
    assert.ok(AGm.isAdult(['author_tag_x', 'content_sex']) && !AGm.isAdult(['author_tag_x']) && !AGm.isAdult(null));
    assert.deepStrictEqual(AGm.cleanTags(' #Fuchs, fuchs ,<b>Quest</b>;;  ,' + 'x'.repeat(60)), ['fuchs', 'bquest/b', 'x'.repeat(24)]);
    assert.strictEqual(AGm.cleanTags(Array.from({ length: 30 }, (_, i) => 't' + i)).length, 12);

    const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-avg-')) }, noTimers: true });
    app.game.osc.stopListen();
    const acc = { vrc_id: 'usr_me', cookie_jar: {}, display_name: 'Ich', me: { currentAvatar: A(1) } };
    app.vrc.account = () => acc;
    const list = [
        { id: A(1), name: 'Leicht', tags: [], unityPackages: [pk('standalonewindows', 'Excellent'), pk('android', 'Good')] },
        { id: A(2), name: 'Schwer', tags: ['author_tag_x'], unityPackages: [pk('standalonewindows', 'VeryPoor')] },
        { id: A(3), name: 'Erwachsen', tags: ['content_sex'], unityPackages: [pk('standalonewindows', 'Poor')] },
    ];
    app.vrc.call = async (a, m, p) => { if (p === '/avatars') return list; if (p.startsWith('/avatars/avtr_')) return list.find(x => x.id === p.slice(9)); throw new U.UserError('unerwartet ' + m + ' ' + p); };
    app.nsfwVisible = () => false;
    let r = await app.post({ act: 'avatars', kind: 'mine' }, {});
    assert.deepStrictEqual(r.avatars.map(a => a.name), ['Leicht', 'Schwer'], '18+-Avatar ohne Freischaltung nicht in der Galerie');
    assert.deepStrictEqual(r.avatars[0].perf, { PC: 'Excellent', Quest: 'Good' }); assert.deepStrictEqual(r.avatars[1].perf, { PC: 'VeryPoor' });
    app.nsfwVisible = () => true;
    r = await app.post({ act: 'avatars', kind: 'mine' }, {});
    assert.strictEqual(r.avatars.length, 3); assert.ok(r.avatars[2].adult && !r.avatars[0].adult);
    const d = await app.post({ act: 'avatar', id: A(2) }, {});
    assert.deepStrictEqual(d.avatar.perf, { PC: 'VeryPoor' }); assert.ok(d.avatar.perf_detail.PC);

    // Tags/Notizen
    app.nsfwVisible = () => false;
    assert.deepStrictEqual((await app.post({ act: 'avgal_get' }, {})).entries, {});
    let s = await app.post({ act: 'avgal_set', id: A(1), tags: '#Fuchs, Alltag, fuchs', note: '  Lieblings-Avatar\n<b>x</b>  ' }, {});
    assert.deepStrictEqual(s.tags, ['fuchs', 'alltag']); assert.strictEqual(s.note, 'Lieblings-Avatar\n<b>x</b>');
    await app.post({ act: 'avgal_set', id: A(2), tags: ['schwer'] }, {});
    assert.deepStrictEqual((await app.post({ act: 'avgal_get' }, {})).entries[A(1)], { tags: ['fuchs', 'alltag'], note: 'Lieblings-Avatar\n<b>x</b>' });
    await assert.rejects(app.post({ act: 'avgal_set', id: 'evil', tags: 'x' }, {}), /Ungültige Avatar-ID/);
    await assert.rejects(app.post({ act: 'avgal_set', id: A(3), tags: 'x', adult: 1 }, {}), /Nicht verfügbar/, '18+ nur freigeschaltet speichern');
    app.nsfwVisible = () => true;
    await app.post({ act: 'avgal_set', id: A(3), tags: 'geheim', note: 'privat', adult: 1 }, {});
    assert.ok((await app.post({ act: 'avgal_get' }, {})).entries[A(3)]);
    app.nsfwVisible = () => false;   // Privat-Modus / Panik: Eintrag verschwindet aus der Oberfläche, bleibt aber erhalten
    assert.ok(!(await app.post({ act: 'avgal_get' }, {})).entries[A(3)]);
    app.nsfwVisible = () => true; assert.strictEqual((await app.post({ act: 'avgal_get' }, {})).entries[A(3)].note, 'privat');
    // Leeren löscht die Zeile; lange Notizen werden gekürzt; es gibt keinen Weg nach außen (nur Tabelle in der eigenen DB)
    await app.post({ act: 'avgal_set', id: A(2), tags: '', note: '' }, {});
    assert.ok(!(await app.post({ act: 'avgal_get' }, {})).entries[A(2)]);
    assert.strictEqual((await app.post({ act: 'avgal_set', id: A(1), tags: 'a', note: 'n'.repeat(5000) }, {})).note.length, 2000);
    assert.strictEqual(app.db.prepare('SELECT COUNT(*) AS n FROM avatar_notes').get().n, 2);
    await assert.rejects(app.post({ act: 'avgal_nope' }, {}), /Unbekannte Aktion/);
    app.tools.stop();
});

// Voice 2.0 (Etappe 1): Mumble-Protokoll-Kern gegen Mock-Server
require('./mumble.test')(test);
require('./mumble-udp.test')(test);

// 9.9 Paket A: Event-Modus (automatisch, Overlay, Panik), Bühne, Clubs-Oberfläche
require('./clubs99a.test')(test);

// Voice 2.0 (Etappe 3): Audio-Logik im Renderer (Attrappen, kein Gerät)
require('./voice2-audio.test')(test);

// Voice 2.0 (Etappe 4): App-Einbindung backend/voice2.js (Mock-Mumble + gemockte Webseite), Panik/NSFW-Haken, Renderer-Brücke
require('./voice2.test')(test);

// 9.2 Android 2.0: Offline-Modus + Push über GhostNode Live (Mocks)
require('./offline.test')(test);

// 9.2 Öffnung & Föderation: Einstellungs-Abgleich 2.0 (Mocks)
require('./settingsync2.test')(test);
// 9.9: Cloud-Sicherung mit Plugin-Daten (NXC1) – Rundreise, Manipulation, Pfad-Angriffe, Restore mit Ersatzkopie
require('./cloudpack99.test')(test);
require('./license99.test')(test);   // 9.9: Lizenzen 2.0 in der App (Gerät, Übersicht, Geräte entfernen)
// 9.2 Öffnung & Föderation: Community-Übersetzungen (Prüfung, CLI, eigene Ersatz-Datei)
require('./i18ncommunity.test')(test);
require('./zeichen.test')(test);   // eigene Zeichen und Seitenbilder statt Emojis
// 9.3 Kreativ: Welt-Statistiken für eigene Welten + Welt-Planer (Mocks)
require('./worldstats.test')(test);
// 9.4: sichere Heimnetz-Verbindung (NXL1) – Vektoren, Kopplung, Uhr-Java
require('./lanlink.test')(test);
// 9.4: GhostNode Live – Absender vom Dienst, Grenzen
require('./live94.test')(test);
require('./toyweb.test')(test);   // Ghost18 E5: Live-Dienst, Browser-Fernsteuerung
require('./toydeny.test')(test);   // Fernsteuerung: Zugang verweigert → alles anhalten
require('./g18e6.test')(test);   // Ghost18 E6: neues Kink-Format, signierte Fernsteuerung von der Webseite (App-Empfang „toyapp“)
// 9.3 Clip-Rückblick + Musik-Visualisierung (Attrappen: Aufnahme, Ton, Uhr)
require('./capture.test')(test);
require('./avatartest.test')(test);
require('./kreativ.test')(test);   // 9.3 🔞 Kreativ-Werkzeuge
// 9.3 Stream-Studio (Mock-OBS)
require('./studio.test')(test);
require('./creator.test')(test);
// 9.3 OSC-Szenen teilen: Schema, Signatur, 18+-Sperre, Drosselung, Vorschau == Senden (Mocks)
require('./oscshare.test')(test);
// 9.3: SPS/OGB/TPS-Zonen-Modell (Tiefe aus Abstand/Länge, Root/Tip, Close, TPS nur ohne SPS)
require('./spszone.test')(test);
// 9.3 Foto-Studio: Kamera-Fahrten, Serien, Bearbeitung (Attrappen)
require('./photostudio.test')(test);
// 9.3 globale Audio-Einstellungen (Speichern, Prüfung, Sicherung ohne Geräte-IDs)
require('./audio.test')(test);
// 9.4 „Mein VRChat-Jahr“: Jahresauswertung aus dem lokalen Spiel-Log
require('./year.test')(test);
// 9.4 Offline-Hilfe: Volltextsuche und Hilfe-Artikel
require('./help.test')(test);
// 9.4 Sicherheit: Update-Signaturen, Adressen nach draußen, CSP + Schlüssel für nexus.php (Wegwerf-Schlüssel, Mocks)
require('./security94.test')(test);
// 9.4 Design-System: gemeinsame Tokens/Bausteine mit der Webseite, Widget-Layout-Format (Beispiel-Dateien wie im Webseiten-Repo)
require('./design94.test')(test);
// 9.4 Plugins 2.0: Manifest v2, Einstellungs-Schema, abgeschottetes Panel, Wächter, 🔞-Tor, Format-1-Kompatibilität (Mocks)
require('./plugins2.test')(test);
// 9.9 Plugins: Sicherung der Plugin-Daten, Marktplatz-Anzeige, SDK/Test-Modus (Mocks)
require('./plugins99.test')(test);
// 9.4 Familien-Profile (PIN, Kinder/Jugend, Rollen, Umstellung) + VR-Handmenü (feste Aktionsliste, Panik)
require('./family94.test')(test);
// 9.4 Arbeitsbereiche & Layouts teilen: Speichern, strenge Prüfung beim Import, Export ohne Kennungen/18+ (Mocks)
require('./layouts.test')(test);
// 9.4 Zeitleiste, smarte Vorschläge, lokaler Assistent (Fixtures, Schranken: nie 18+, Panik/Stopp immer)
require('./timeline.test')(test);
// 9.4 🔞 18+-Zentrale: Sperren, Einverständnis, gemeinsame Grenzen, Abgleich nur senken, Ein-Klick-Privat, Export/Löschen (Mocks)
require('./nsfw94.test')(test);
require('./nsfw99.test')(test);   // 9.9 🔞 Grenzen-Vergleich, Nachbesprechung, Szenen-Zeitleiste
// 9.5.1 Tanz-Studio (Oberfläche, Attrappe)
require('./dance-ui.test')(test);
// 9.5.1 Tanz-Studio: Musik-Modul (Attrappen) + Einstellungen dance.audio.*
require('./danceaudio.test')(test);
// 9.5.1 Tanz-Studio: VMD-Leser + Bézier-Sampler (erzeugte Dateien; echte Beispiel-Dateien nur wenn vorhanden)
require('./vmd.test')(test);
// 9.5.1 Tanz-Studio: Skelett, Bein-IK, OSC-Tracker, Taktgeber, Stopp/Panik (Attrappen; Tanz der Besitzerin nur wenn vorhanden)
require('./dance.test')(test);
// 9.5.1 Tanz-Studio: Modus Avatar-Tanz (NexusDance-Parameter, Stopp/Panik senden 0; Attrappen)
require('./dance-avatar.test')(test);
// 9.5.x Tanz-Studio: Unity-Werkzeuge (Avatar-Tanz, Tanz-Import, Station) – Text-Prüfungen der C#-Dateien
require('./unitydance.test')(test);
// 9.5.2 Tanz-Studio Weg 2: Austausch-Datei *.nexusdance.json, Morph-Zuordnung, Kamera/Requisite, Kamerafahrt fürs Foto-Studio
require('./dancebake.test')(test);
// 9.5.x Tanz-Studio: Unity-Werkzeuge (Avatar-Tanz, Tanz-Import, Station) – Text-Prüfungen der C#-Dateien
// 9.5.2 Chat-System neu: Reiter rechts + im Profilfenster, chat_state
require('./chat2.test')(test);
// Chat: Geräteprüfung, mehrere Sitzungen je Gerätepaar, Neuaufbau nach eingespielter Sicherung (Briefkasten gemockt)
require('./chattrust.test')(test);
require('./chatpair.test')(test);   // E5-B8: Browser koppeln, entferntes Gerät
// Selbst-Chat: kein Chat mit sich selbst (Fehler „An dich selbst geht nicht.“)
require('./chatgruppen.test')(test);   // Gruppen: alte Verwaltung, Wieder-Aufnahme, neue Geräte
require('./selfchat.test')(test);
// 9.5 Chaträume: 🔒 Kanäle (roomcrypt), rooms.js, Live-Raum-Kanal, openWith (Attrappen)
require('./rooms.test')(test);
require('./raeume.test')(test);   // Härtung 🔒-Kanäle und Foto-Alben
// 9.5.2 Eingebaute Dialoge statt prompt()/confirm(): Electron gibt für window.prompt() nichts zurück
require('./dialogs.test')(test);
// 9.5.3 Fenster zwischen den Seitenleisten, volle Höhe, Moderations-Auswahl
require('./modalfit.test')(test);
// 9.6 Eine signierte Prüfsummenliste je Release statt vieler .sig-Dateien
require('./siglist96.test')(test);
// 9.6 Linke Leiste: Fuß überlappt keine Menüeinträge
require('./sidefoot96.test')(test);
// 9.7.x DNS-Ausweichweg: Server per IP, Zertifikat bleibt auf dem Namen geprüft (lokale TLS-Server, DNS simuliert)
require('./dnsfallback.test')(test);
// 9.7.x GhostNode-Anmeldung bei DNS-Ausfall im gehärteten App-Fenster (Attrappen)
require('./loginwin.test')(test);
// 9.8 VR-Bewegung: neue Aktionen, echte SteamVR-Belegung anzeigen, Belegung in der App ändern (Attrappen)
require('./vrbind.test')(test);
// 9.9.4 P4: 403-Zuordnung, Abzeichen/Tag-Chips, Boop (nur Klick), Chatbox-Leaky-Bucket, Augenhöhe, Konto-Status, Impostor
require('./p4_994.test')(test);
// 🐾 Fluffogotchi auf der Uhr: Spielregeln + Abgleich in Java = Webseite (gleiche Testfälle, javac)
require('./watchpet.test')(test);
// 9.9 Paket G: Stream-Deck-Lautstärke, Offline am PC, Vorlagen
require('./v99g.test')(test);
require('./posterlink.test')(test);
// 9.9 📸 Foto-Alben (Ende-zu-Ende), Erinnerungen & Treffen (lokal)
require('./albums99.test')(test);
// 9.9 Nachrichten: Sprach-Nachrichten (E2E) und Nachrichten an Personen ohne Nexus (Briefkasten gemockt)
require('./chat99.test')(test);
// 9.9.4 Paket P3: Instanzen, Welten, Gruppen (Instanz-Optionen, Welt-Bewertung, Ankündigung, Galerien, Audit-Filter)
require('./p3-994.test')(test);
// 9.9.4 Gruppenkalender: Seiten, Entdecken, Bearbeiten, Serie, Event ↔ Instanz, Erinnerungen nur gefolgte (Attrappen)
require('./cal994.test')(test);
require('./pipeline994.test')(test);   // 9.9.4 Live-Verbindung zu VRChat (Mock-WebSocket)
require('./credits994.test')(test);   // 9.9.4 Herkunftsangaben (ⓘ je Seite, THIRD_PARTY_NOTICES)
// 9.9.4 P6 VRChat-Anmeldung: gespeicherte Konten, Kontowechsel, QR-Anmeldung, Passwort nur auf Wunsch (Attrappen)
require('./vrcaccounts994.test')(test);
// GhostCommunity E6-V: Testvektoren für 🔒-Kanäle und Foto-Alben im Browser
require('./gc-vectors.test')(test);
// GhostCommunity E5-B1: Testvektoren für den 1:1-Chat im Browser (nexus-v1)
require('./e2e-vectors.test')(test);
