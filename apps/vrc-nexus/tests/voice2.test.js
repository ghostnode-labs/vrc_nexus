'use strict';
/* Voice 2.0 Etappe 4 – Tests für backend/voice2.js (App-Einbindung) gegen Mock-Mumble + gemockte Webseite.
 * Nur Mocks, nur 127.0.0.1, keine echten Konten. Wird von tests/backend.test.js eingebunden: require('./voice2.test')(test) */
const assert = require('assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { MockMumble } = require('./mumble-mock');
const { Voice2, panicMode, scrub } = require('../backend/voice2');
const Bridge = require('../renderer/js/nexus-voice2-bridge');
const { Voice2Audio } = require('../renderer/js/nexus-voice2-audio');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 3000) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('Zeitüberschreitung beim Warten'); await sleep(10); } };
const SECRET = 'SeHrGeHeImeSpRaChE';
const CHANNELS = [{ channel_id: 0, name: 'Root' }, { channel_id: 1, parent: 0, name: 'Lobby' }, { channel_id: 2, parent: 0, name: 'Clubs' },
    { channel_id: 3, parent: 0, name: 'R-7' }, { channel_id: 4, parent: 3, name: 'R-7a' }, { channel_id: 5, parent: 0, name: 'Fremd' }];
// Webseite (voice/channels): 4 ist Unterkanal des 18+-Kanals 3 (ohne eigenes adult-Flag), 5 fehlt (fremder Kanal)
const META = [{ mumble_id: 1, name: 'GhostNode', kind: 'public' }, { mumble_id: 2, name: 'Club Mondschein', kind: 'club', position: 2 },
    { mumble_id: 3, name: 'Nachtclub', kind: 'adult', adult: 1 }, { mumble_id: 4, name: 'Séparée', kind: 'manual' }];

const mkDb = () => { const m = new Map(); return { m, setting: (k, d) => (m.has(k) ? m.get(k) : d), setSetting: (k, v) => m.set(k, v) }; };
class FakePort {
    constructor() { this.out = []; this.ls = {}; }
    postMessage(m) { this.out.push(m); if (this.peer) this.peer.deliver(m); }
    on(ev, f) { (this.ls[ev] = this.ls[ev] || []).push(f); }
    addEventListener(ev, f) { this.on(ev, f); }
    removeEventListener(ev, f) { this.ls[ev] = (this.ls[ev] || []).filter(x => x !== f); }
    start() { this.started = true; }
    close() { this.closed = true; for (const f of this.ls.close || []) f(); }
    deliver(data) { for (const f of this.ls.message || []) f({ data }); }
    of(t) { return this.out.filter(m => m.t === t); }
}
/** zwei synchron verbundene Ports (wie MessageChannel, aber sofort zugestellt) */
const pair = () => { const a = new FakePort(), b = new FakePort(); a.peer = b; b.peer = a; return [a, b]; };

function fakeGn(mock, o = {}) {
    let n = 0;
    return {
        calls: [], tok: o.tok === undefined ? 'gno_' + 'a'.repeat(40) : o.tok,
        token() { return this.tok; },
        async api(method, p, data, opts) {
            this.calls.push([method, p, !!(opts && opts.internal)]);
            if (!opts || opts.internal !== true) throw new Error('GhostNode-API: Pfad nicht erlaubt (' + p + ').');
            if (p === 'voice/channels') { if (o.channelsFail) throw new Error('GhostNode nicht erreichbar.'); return { channels: o.meta || META }; }
            if (p === 'voice/token') {
                n++;
                if (o.tokenFail) throw new Error('Rate-Limit ' + 'gnv1.' + SECRET + '.x');   // Fehlertext mit Token-Muster → muss geschwärzt werden
                return Object.assign({ host: '127.0.0.1', port: mock.port, username: 'Luna', password: 'gnv1.' + SECRET + n + '.' + 'm'.repeat(43), expires: Math.floor(Date.now() / 1000) + 120 }, o.extra || {});
            }
            throw new Error('unbekannt');
        },
    };
}
function fakeApp(st) {
    return { db: mkDb(), nsfw: { access: () => ({ unlocked: !!st.unlocked }), get private() { return !!st.private; }, get panicAt() { return st.panicAt; }, panicActive: () => !!st.panicActive } };
}
const mkVoice = (app, mock, gn, extra = {}) => new Voice2(app, Object.assign({
    gn: () => gn, clientOpts: { ca: mock.tlsCert.cert, servername: 'localhost', backoffMin: 20, backoffMax: 40 }, transportOpts: { udp: false }, watchMs: 25, leaveMs: 400,
}, extra));
/** alles, was nach außen gehen könnte, darf das Token nicht enthalten */
const noSecret = (what, x) => { const s = typeof x === 'string' ? x : JSON.stringify(x, (k, v) => (v instanceof Uint8Array ? '[bytes]' : typeof v === 'bigint' ? String(v) : v)); assert.ok(!s.includes(SECRET) && !/gnv1\./.test(s) && !s.includes('gno_'), what + ': Token sichtbar'); };
function captureConsole() {
    const lines = [], orig = {};
    for (const k of ['log', 'info', 'warn', 'error', 'debug']) { orig[k] = console[k]; console[k] = (...a) => { lines.push(a.map(String).join(' ')); }; }
    return { lines, restore: () => Object.assign(console, orig) };
}

module.exports = test => {
    test('Voice 2.0 Etappe 4: Panik-Einstellung – nur „disconnect“ trennt, alles andere gilt als „mute“; Schwärzen', () => {
        assert.strictEqual(panicMode('disconnect'), 'disconnect');
        for (const v of ['mute', '', undefined, null, 'DISCONNECT', 'b', 1, {}, 'disconnect ']) assert.strictEqual(panicMode(v), 'mute', String(v));
        assert.strictEqual(scrub('x gnv1.abc.def y gno_' + 'f'.repeat(40)), 'x *** y ***');
        const v = new Voice2(fakeApp({}), { gn: () => null });
        v.storeCfg({ panic_voice: 'kaputt', mode: 'laut', ptt_key: '<x>', vad_threshold: 'viel', volumes: { abc: { volume: 5 }, 12: { volume: 999, muted: 1 } } });
        assert.deepStrictEqual(v.cfg(), { panic_voice: 'mute', mode: 'ptt', ptt_key: 'KeyV', vad_threshold: 0.02, udp: true, volumes: { 12: { volume: 200, muted: true } } });
        v.app.db.setSetting('voice2_cfg', '{kaputt');
        assert.strictEqual(v.cfg().panic_voice, 'mute', 'kaputtes JSON → Standard');
    });

    test('Voice 2.0 Etappe 4: Gäste ohne GhostNode-Konto bekommen keinen Zugang; ungültige Token-Antworten', async () => {
        const mock = await new MockMumble({ channels: CHANNELS }).listen();
        try {
            const guest = fakeGn(mock, { tok: '' });
            const v = mkVoice(fakeApp({}), mock, guest);
            await assert.rejects(v.action('v2_connect'), /nur mit einem GhostNode-Konto/);
            assert.strictEqual(guest.calls.length, 0, 'ohne Konto wird die Webseite nicht einmal gefragt');
            assert.strictEqual(mock.auths.length, 0, 'keine Verbindung zum Sprachserver');
            assert.strictEqual(v.status().account, false);
            await assert.rejects(new Voice2(fakeApp({}), { gn: () => null }).action('v2_connect'), /Windows-App/);
            // kaputte/fremde Antworten der Webseite
            for (const extra of [{ password: 'klartext' }, { host: 'evil host' }, { port: 70000 }, { username: '' }]) {
                const w = mkVoice(fakeApp({}), mock, fakeGn(mock, { extra }));
                const e = await w.connect().then(() => null, x => x);
                assert.ok(e && /Ungültige Antwort der Webseite/.test(e.message), JSON.stringify(extra));
            }
            const f = mkVoice(fakeApp({}), mock, fakeGn(mock, { tokenFail: true }));
            const e = await f.connect().then(() => null, x => x);
            assert.ok(/Sprach-Zugang nicht erhältlich/.test(e.message)); noSecret('Fehler', e.message);
            await assert.rejects(mkVoice(fakeApp({}), mock, fakeGn(mock, { channelsFail: true })).connect(), /Kanalliste/);
            assert.strictEqual(mock.auths.length, 0);
            // Ablehnung durch den Server: Fehler ohne Token
            const mr = await new MockMumble({ channels: CHANNELS, auth: () => ({ reject: 4, reason: 'Token ' + 'gnv1.' + SECRET + '1.x ungültig' }) }).listen();
            try {
                const r = mkVoice(fakeApp({}), mr, fakeGn(mr));
                const er = await r.connect().then(() => null, x => x);
                assert.ok(er); noSecret('Ablehnung', er.message); noSecret('Status', r.status());
                assert.strictEqual(r.status().state, 'idle');
            } finally { await mr.close(); }
        } finally { await mock.close(); }
    });

    test('Voice 2.0 Etappe 4: verbinden mit Mock-Token, Kanäle, Kanalwechsel, Stumm/Taub, Lautstärke, neues Token je Verbindung, Audio-Brücke', async () => {
        const mock = await new MockMumble({ channels: CHANNELS }).listen();
        const st = { unlocked: false };
        const app = fakeApp(st), gn = fakeGn(mock);
        const v = mkVoice(app, mock, gn);
        const con = captureConsole();
        const port = new FakePort();
        try {
            v.attachPort(port);
            assert.ok(port.started && port.of('cfg').length && port.of('state').length);
            const s = await v.action('v2_connect');
            assert.strictEqual(s.connected, true);
            assert.strictEqual(mock.auths[0].username, 'Luna');
            assert.strictEqual(mock.auths[0].password, 'gnv1.' + SECRET + '1.' + 'm'.repeat(43), 'Token geht an den Server');
            assert.deepStrictEqual(gn.calls.slice(0, 2), [['GET', 'voice/channels', true], ['POST', 'voice/token', true]]);
            assert.strictEqual(s.e2e, false, 'ehrliche Anzeige: nicht Ende-zu-Ende');
            // nur Kanäle der Webseite, Anzeigenamen von dort, 18+ ohne NSFW-Modus ausgeblendet, fremder Kanal 5 nie
            assert.deepStrictEqual(s.channels.map(c => [c.id, c.name]), [[0, 'Root'], [1, 'GhostNode'], [2, 'Club Mondschein']]);
            assert.strictEqual(s.channel, 1);
            assert.ok(s.users.find(u => u.self && u.name === 'Luna'));
            await assert.rejects(v.action('v2_join', { channel: '5' }), /gibt es nicht/);
            await assert.rejects(v.action('v2_join', { channel: '3' }), /NSFW-Modus/);
            await v.action('v2_join', { channel: '2' });
            await until(() => v.status().channel === 2);
            // stumm / taub (Server bestätigt), Rahmen aus dem Renderer
            const tunnels = () => mock.received.filter(r => r.name === 'UDPTunnel').length;
            port.deliver({ t: 'audio', frame: 0, opus: new Uint8Array([1, 2, 3]), terminator: false });
            await until(() => tunnels() === 1);
            port.deliver({ t: 'audio', frame: 2, opus: new Uint8Array(1200) });   // zu groß → verworfen
            port.deliver({ t: 'audio', frame: 2, opus: 'kein Puffer' });
            await v.action('v2_mute', { on: '1' });
            assert.strictEqual(port.out[port.out.length - 1].t, 'mute', 'Mikro-Aus geht sofort an den Renderer');
            await until(() => v.status().self_mute);
            port.deliver({ t: 'audio', frame: 4, opus: new Uint8Array([9]) });
            await v.action('v2_mute', { on: '0' });
            await until(() => !v.status().self_mute);
            assert.ok(port.of('unmute').length);
            port.deliver({ t: 'audio', frame: 6, opus: new Uint8Array([7]) });
            await until(() => tunnels() === 2);
            await sleep(50); assert.strictEqual(tunnels(), 2, 'gestummt gesendete und ungültige Rahmen gingen nicht raus');
            await v.action('v2_deaf', { on: '1' });
            await until(() => v.status().self_deaf && v.status().self_mute);
            assert.deepStrictEqual(port.of('deaf').pop(), { t: 'deaf', on: true });
            const conn = mock.conns[0];
            mock.sendAudio(conn, { session: 7, frame: 1, opus: Buffer.from([5, 5]), terminator: false }, 'tcp');
            await sleep(60);
            assert.strictEqual(port.of('audio').length, 0, 'taub: nichts an den Renderer');
            await v.action('v2_deaf', { on: '0' }); await v.action('v2_mute', { on: '0' });
            await until(() => !v.status().self_deaf && !v.status().self_mute);
            mock.sendAudio(conn, { session: 7, frame: 3, opus: Buffer.from([6, 6, 6]), terminator: false }, 'tcp');
            await until(() => port.of('audio').length === 1);
            const a = port.of('audio')[0];
            assert.deepStrictEqual([a.session, a.frame, [...a.opus], a.terminator], [7, 3, [6, 6, 6], false]);
            // Lautstärke je Person: nach user_id gespeichert (nicht nach Session)
            const r = await v.action('v2_volume', { session: '7', volume: '150', muted: '0' });
            assert.deepStrictEqual(r, { ok: true, user_id: 1000007, volume: 150, muted: false });
            assert.deepStrictEqual(port.of('volume').pop(), { t: 'volume', session: 7, volume: 150, muted: false });
            assert.deepStrictEqual(v.cfg().volumes, { 1000007: { volume: 150, muted: false } });
            assert.strictEqual(v.status().users.find(u => u.session === 7).volume, 150);
            await assert.rejects(v.action('v2_volume', { session: 'x' }), /Ungültige Person/);
            // Fuchs kommt mit neuer Session wieder → gespeicherte Lautstärke wird angewandt
            mock.broadcast('UserState', { session: 8, name: 'Fuchs', channel_id: 2, user_id: 1000007 });
            await until(() => port.of('volume').some(m => m.session === 8));
            // Einstellungen
            const c = await v.action('v2_settings', { panic_voice: 'disconnect', mode: 'vad', ptt_key: 'KeyB', vad_threshold: '0.05' });
            assert.deepStrictEqual([c.panic_voice, c.mode, c.ptt_key, c.vad_threshold], ['disconnect', 'vad', 'KeyB', 0.05]);
            assert.deepStrictEqual(port.of('cfg').pop(), { t: 'cfg', mode: 'vad', ptt_key: 'KeyB', vad_threshold: 0.05 });
            await assert.rejects(v.action('v2_settings', { mode: 'immer' }), /Sprechmodus/);
            assert.strictEqual((await v.action('v2_settings', { panic_voice: 'quatsch' })).panic_voice, 'mute');
            await v.action('v2_ptt', { down: '1' }); assert.deepStrictEqual(port.of('ptt').pop(), { t: 'ptt', down: true });
            // Verbindung reißt ab → Neuverbindung mit NEUEM Token
            mock.dropAll();
            await until(() => mock.auths.length === 2 && v.status().connected, 4000);
            assert.strictEqual(mock.auths[1].password, 'gnv1.' + SECRET + '2.' + 'm'.repeat(43));
            assert.strictEqual(gn.calls.filter(x => x[1] === 'voice/token').length, 2);
            // nirgends ein Token: Status, Port-Nachrichten, Einstellungen, Konsole
            noSecret('Status', v.status()); noSecret('Port', port.out); noSecret('Einstellungen', [...app.db.m.values()]); noSecret('Konsole', con.lines.join('\n'));
            noSecret('Objekt', Object.keys(v).filter(k => !['app', 'o', 'client', 'transport', 'port', 'timers'].includes(k)).map(k => v[k] instanceof Map ? [...v[k]] : v[k]));
            v.action('v2_disconnect');
            assert.strictEqual(v.status().state, 'idle');
            assert.ok(port.of('stop').length);
            await sleep(100);
            assert.strictEqual(mock.auths.length, 2, 'nach Trennen kein Neuverbinden');
        } finally { con.restore(); v.disconnect(); await mock.close(); }
    });

    test('Voice 2.0 Etappe 4: 18+-Kanäle nur im NSFW-Modus – NSFW aus blendet aus und verlässt sofort; Verschieben in 18+ wird rückgängig gemacht', async () => {
        const mock = await new MockMumble({ channels: CHANNELS }).listen();
        const st = { unlocked: true };
        const v = mkVoice(fakeApp(st), mock, fakeGn(mock));
        const port = new FakePort();
        try {
            v.attachPort(port);
            const s = await v.connect();
            assert.deepStrictEqual(s.channels.map(c => c.id), [0, 1, 2, 3, 4]);
            assert.deepStrictEqual(s.channels.filter(c => c.adult).map(c => c.id), [3, 4], 'Unterkanal erbt 18+');
            await v.action('v2_join', { channel: '4' });
            await until(() => v.status().channel === 4);
            const conn = mock.conns[0];
            mock.sendAudio(conn, { session: 7, frame: 1, opus: Buffer.from([1]) }, 'tcp');
            await until(() => port.of('audio').length === 1);
            // NSFW aus (Haken aus account.notifyAccess) → sofort ausgeblendet, Wechsel in „GhostNode“
            st.unlocked = false;
            v.onNsfwChange();
            const s2 = v.status();
            assert.deepStrictEqual(s2.channels.map(c => c.id), [0, 1, 2]);
            assert.strictEqual(s2.channel, null, 'eigener 18+-Kanal wird nicht mehr angezeigt');
            assert.strictEqual(s2.adult_allowed, false);
            mock.sendAudio(conn, { session: 7, frame: 2, opus: Buffer.from([2]) }, 'tcp');
            const tn = mock.received.filter(r => r.name === 'UDPTunnel').length;
            port.deliver({ t: 'audio', frame: 0, opus: new Uint8Array([1]) });
            const mv = await mock.waitFor(r => r.name === 'UserState' && r.msg.channel_id === 1);
            assert.ok(mv);
            await until(() => v.status().channel === 1);
            assert.strictEqual(port.of('audio').length, 1, 'solange man im gesperrten 18+-Kanal ist, kommt kein Ton durch');
            assert.strictEqual(mock.received.filter(r => r.name === 'UDPTunnel').length, tn, 'und es geht keiner raus');
            await assert.rejects(v.action('v2_join', { channel: '3' }), /NSFW-Modus/);
            // jemand verschiebt uns in den 18+-Kanal → automatisch zurück
            mock.broadcast('UserState', { session: conn.session, actor: 7, channel_id: 3 });
            await until(() => mock.received.filter(r => r.name === 'UserState' && r.msg.channel_id === 1).length >= 2);
            await until(() => v.status().channel === 1);
            // unbekannter (nicht gelisteter) Kanal gilt im gesperrten Zustand ebenfalls als verdächtig
            mock.broadcast('UserState', { session: conn.session, actor: 7, channel_id: 5 });
            await until(() => mock.received.filter(r => r.name === 'UserState' && r.msg.channel_id === 1).length >= 3);
            // Taktprüfung: Freigabe kommt zurück → wieder sichtbar; Privat-Modus → wieder weg (ohne Haken-Aufruf)
            st.unlocked = true;
            await until(() => v.status().channels.some(c => c.id === 3));
            await v.action('v2_join', { channel: '3' });
            await until(() => v.status().channel === 3);
            st.private = true;
            await until(() => v.status().channel === 1, 2000);
            assert.ok(!v.status().channels.some(c => c.adult));
            assert.strictEqual(v.status().connected, true, 'normale Kanäle bleiben verbunden');
        } finally { v.disconnect(); await mock.close(); }
    });

    test('Voice 2.0 Etappe 4: Panik „stumm“ (Standard, auch bei ungültigem Wert) – sofort stumm, 18+ verlassen und gesperrt bis zur Entwarnung', async () => {
        const mock = await new MockMumble({ channels: CHANNELS }).listen();
        const st = { unlocked: true };
        const app = fakeApp(st);
        const v = mkVoice(app, mock, fakeGn(mock));
        // Renderer-Seite: echte Audio-Logik hinter der Brücke (synchron verbundene Ports)
        const [backPort, rendPort] = pair();
        let audio = null;
        const link = Bridge.attach(rendPort, () => audio);
        audio = new Voice2Audio({ mode: 'open' }, { send: f => link.send(f) });
        try {
            v.attachPort(backPort);
            for (const bad of [undefined, 'kaputt']) {
                if (bad) v.storeCfg({ panic_voice: bad });
                st.panicAt = undefined;
                await v.connect();
                v.setMute(false); audio.setMuted(false);
                await v.action('v2_join', { channel: '3' });
                await until(() => v.status().channel === 3);
                const tn = () => mock.received.filter(r => r.name === 'UDPTunnel').length, t0 = tn();
                link.send({ frame: 0, opus: new Uint8Array([4, 4]) });
                await until(() => tn() === t0 + 1);
                st.panicAt = Date.now();
                const msg = v.onPanic();
                // synchron, ohne Warten auf den Server:
                assert.strictEqual(v.micBlocked, true);
                assert.strictEqual(audio.muted, true, 'Renderer: muteNow() sofort');
                assert.ok(/Voice stumm/.test(msg) && /18\+-Sprachkanal verlassen/.test(msg) && !/getrennt/.test(msg), msg);
                assert.ok(!v.status().channels.some(c => c.adult), '18+ sofort aus der Liste');
                link.send({ frame: 2, opus: new Uint8Array([5]) });
                await mock.waitFor(r => r.name === 'UserState' && r.msg.self_mute === true);
                await until(() => v.status().channel === 1 && v.status().self_mute);
                await sleep(50);
                assert.strictEqual(tn(), t0 + 1, 'nach der Panik geht kein Rahmen mehr raus');
                assert.strictEqual(v.status().connected, true, 'Modus „stumm“ bleibt verbunden');
                // NSFW ist noch an, aber 18+ bleibt bis zur Entwarnung gesperrt
                await assert.rejects(v.action('v2_join', { channel: '3' }), /NSFW-Modus/);
                await sleep(60);
                assert.strictEqual(v.status().adult_allowed, false);
                st.panicAt = 0;   // nsfw.allClear()
                assert.strictEqual(v.status().adult_allowed, true);
                v.disconnect();
            }
            // Panik ohne Verbindung: keine Meldung, aber Mikro bleibt für die nächste Verbindung gesperrt
            st.panicAt = Date.now();
            assert.strictEqual(v.onPanic(), '');
            await v.connect();
            await mock.waitFor(r => r.name === 'UserState' && r.msg.self_mute === true && r.conn === mock.conns[mock.conns.length - 1]);
            assert.strictEqual(v.status().mic_blocked, true);
        } finally { v.disconnect(); link.detach(); await mock.close(); }
    });

    test('Voice 2.0 Etappe 4: Panik „trennen“ – erst stumm, dann getrennt, kein automatisches Neuverbinden', async () => {
        const mock = await new MockMumble({ channels: CHANNELS }).listen();
        const st = { unlocked: true };
        const v = mkVoice(fakeApp(st), mock, fakeGn(mock));
        const port = new FakePort();
        try {
            v.attachPort(port);
            await v.action('v2_settings', { panic_voice: 'disconnect' });
            await v.connect();
            await v.action('v2_join', { channel: '3' });
            await until(() => v.status().channel === 3);
            const n0 = port.out.length;
            st.panicAt = Date.now();
            const msg = v.onPanic();
            const after = port.out.slice(n0).map(m => m.t);
            assert.ok(after.indexOf('mute') >= 0 && after.indexOf('mute') < after.indexOf('stop'), 'erst stumm, dann trennen: ' + after.join(','));
            assert.ok(/Voice stumm/.test(msg) && /Voice getrennt/.test(msg), msg);
            const s = v.status();
            assert.deepStrictEqual([s.state, s.connected, s.panic_closed, s.mic_blocked], ['idle', false, true, true]);
            await until(() => mock.conns.length === 0);
            await sleep(150);
            assert.strictEqual(mock.auths.length, 1, 'kein Neuverbinden nach Panik');
            // Mock-Fehler an der Leitung: Panik wirft nie
            v.client = { state: 'ready', me: () => { throw new Error('kaputt'); }, setSelf: () => { throw new Error('kaputt'); }, close: () => { throw new Error('kaputt'); }, channels: new Map(), users: new Map() };
            assert.doesNotThrow(() => v.onPanic());
            assert.strictEqual(v.client, null);
        } finally { v.disconnect(); await mock.close(); }
    });

    test('Voice 2.0 Etappe 4: App-Einbindung – v2_*-Routing, nsfw.panic() und NSFW-aus über das Nexus-Konto, GhostNode-API nur intern', async () => {
        const { openDatabase } = require('../backend/db');
        const { NexusApp } = require('../backend/app');
        const { hashId } = require('../backend/nsfw');
        const { GnAccount } = require('../backend/gnaccount');
        // gnaccount: voice/* nur mit internal (Plugins geben das nie mit)
        const seen = [];
        const ga = new GnAccount({ get: k => (k === 'gn_account' ? 'x' : null), set: () => {}, crypt: { encrypt: s => s, decrypt: () => JSON.stringify({ token: 'gno_' + 'b'.repeat(40) }) }, openUrl: () => {},
            fetch: async (url, opt) => { seen.push([url, opt.headers.Authorization]); return { ok: true, status: 200, json: async () => ({ ok: 1 }) }; } });
        await assert.rejects(ga.api('POST', 'voice/token'), /nicht erlaubt/);
        await assert.rejects(ga.api('POST', 'voice/token', {}, { internal: 'ja' }), /nicht erlaubt/);
        await assert.rejects(ga.api('GET', 'voice/sync', {}, { internal: true }), /nicht erlaubt/);
        await ga.api('POST', 'voice/token', {}, { internal: true });
        assert.ok(/api\.php\?r=voice%2Ftoken$/.test(seen[0][0]) && seen[0][1] === 'Bearer gno_' + 'b'.repeat(40));

        const OWNER = 'usr_' + 'e'.repeat(8) + '-1111-2222-3333-444444444444';
        process.env.NEXUS_OWNER_HASH = hashId(OWNER);
        const db = await openDatabase(null);
        const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-v2-')) } });
        app.game.osc.stopListen(); app.game.osc.send = async () => {};
        app.vrc.account = () => ({ vrc_id: OWNER, me: {}, display_name: 'X' });
        app.account.store({ token: 'a'.repeat(64), at: Date.now(), account: { vrc_id: OWNER, name: 'Test', verified18: true, age_status: '18+', age_until: Math.floor(Date.now() / 1000) + 86400, nsfw_on: true } }); if (app.nsfwhub) app.nsfwhub.consent(Object.keys(require('../backend/nsfwhub').FEATS), true);   // 9.4: Einverständnis gegeben
        const mock = await new MockMumble({ channels: CHANNELS }).listen();
        const post = (act, d) => app.post(Object.assign({ act }, d || {}), {});
        try {
            assert.ok(app.voice2, 'Voice 2.0 in der PC-App');
            // ohne GhostNode-Konto (echtes gnaccount, kein Token gespeichert)
            await assert.rejects(post('v2_connect'), /nur mit einem GhostNode-Konto/);
            assert.strictEqual((await post('v2_status')).account, false);
            Object.assign(app.voice2.o, { gn: () => fakeGn(mock), clientOpts: { ca: mock.tlsCert.cert, servername: 'localhost' }, transportOpts: { udp: false }, watchMs: 25 });
            const port = new FakePort(); app.voice2.attachPort(port);
            await post('nsfw_cfg', { panic_avatar: '0', panic_chat: '0', panic_toys: '0', panic_private: '0' });
            let s = await post('v2_connect');
            assert.ok(s.connected && s.adult_allowed && s.channels.some(c => c.id === 3));
            await post('v2_join', { channel: '3' });
            await until(() => app.voice2.status().channel === 3);
            // Panik über den normalen Weg (App, Uhr, Stream Deck, LAN … laufen alle über nsfw.panic)
            const r = await post('nsfw_panic');
            assert.ok(/Voice stumm/.test(r.msg) && /18\+-Sprachkanal verlassen/.test(r.msg), r.msg);
            assert.ok(port.of('mute').length && app.voice2.micBlocked);
            await until(() => app.voice2.status().channel === 1);
            assert.ok(!app.voice2.status().channels.some(c => c.adult), 'Privat-Modus aus, NSFW an – trotzdem gesperrt bis zur Entwarnung');
            await post('nsfw_allclear');
            s = await post('v2_status');
            assert.ok(s.adult_allowed && s.channels.some(c => c.id === 3));
            await post('v2_join', { channel: '3' });
            await until(() => app.voice2.status().channel === 3);
            // NSFW am Nexus-Konto aus → account.notifyAccess → sofort raus
            const cur = app.account.current();
            app.account.save(Object.assign({}, cur.account, { nsfw_on: false }));
            assert.ok(!app.voice2.status().channels.some(c => c.adult));
            await until(() => app.voice2.status().channel === 1);
            noSecret('Status', await post('v2_status'));
            await assert.rejects(post('v2_gibtsnicht'), /Unbekannte Aktion/);
            // Handy-App: kein Voice 2.0
            const mob = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, mobile: true, host: { userData: os.tmpdir() } });
            assert.strictEqual(mob.voice2, null);
            await assert.rejects(mob.post({ act: 'v2_status' }, {}), /Windows-App/);
            mob.game.osc.stopListen(); if (mob.tools.stop) mob.tools.stop();
        } finally { app.voice2.disconnect(); app.tools.stop && app.tools.stop(); delete process.env.NEXUS_OWNER_HASH; await mock.close(); }
    });

    test('Voice 2.0 Etappe 4: Renderer-Brücke – Nachrichten an das Audio-Modul, Senden, Port-Anforderung', async () => {
        const calls = [];
        const fake = new Proxy({}, { get: (t, k) => (...a) => calls.push([k, ...a]) });
        const p = new FakePort();
        const link = Bridge.attach(p, () => fake, { onState: s => calls.push(['state', s.x]) });
        assert.deepStrictEqual(p.out[0], { t: 'hello' });
        for (const m of [{ t: 'mute' }, { t: 'unmute' }, { t: 'deaf', on: 1 }, { t: 'volume', session: 3, volume: 80, muted: 0 }, { t: 'remove', session: 3 }, { t: 'ptt', down: true },
            { t: 'cfg', mode: 'vad', ptt_key: 'KeyB', vad_threshold: 0.1 }, { t: 'audio', session: 7, frame: 2, opus: new Uint8Array([1]), terminator: 0 }, { t: 'state', status: { x: 1 } }, { t: 'stop' }, null, 'x', { t: 'böse' }]) p.deliver(m);
        assert.deepStrictEqual(calls.map(c => c[0]), ['muteNow', 'setMuted', 'setDeafened', 'setSpeakerVolume', 'setSpeakerMuted', 'removeSpeaker', 'setPtt', 'setMode', 'setPttKey', 'setVad', 'receive', 'state', 'stop']);
        assert.deepStrictEqual(calls[10][1], { session: 7, frame: 2, opus: new Uint8Array([1]), terminator: false });
        link.send({ frame: 4, opus: new Uint8Array([2]), terminator: true });
        assert.deepStrictEqual(p.out.pop(), { t: 'audio', frame: 4, opus: new Uint8Array([2]), terminator: true });
        // ohne Audio-Instanz: kein Absturz
        const p2 = new FakePort(); Bridge.attach(p2, () => null); assert.doesNotThrow(() => p2.deliver({ t: 'mute' }));
        link.detach(); assert.ok(p.closed);
        // Port-Anforderung: ohne Preload → null; mit Preload nur Nachrichten vom eigenen Fenster mit Port
        assert.strictEqual(await Bridge.requestPort({}), null);
        const ls = [];
        const win = { addEventListener: (e, f) => ls.push(f), removeEventListener: (e, f) => ls.splice(ls.indexOf(f), 1),
            NexusVoice2Host: { requestPort: () => setTimeout(() => { for (const f of ls.slice()) { f({ source: {}, data: { nexusVoice2Port: 1 }, ports: ['fremd'] }); f({ source: win, data: { nexusVoice2Port: 1 }, ports: ['echt'] }); } }, 5) } };
        assert.strictEqual(await Bridge.requestPort(win), 'echt');
        assert.strictEqual(ls.length, 0);
        assert.strictEqual(await Bridge.requestPort({ addEventListener() {}, removeEventListener() {}, NexusVoice2Host: { requestPort() {} } }, 30), null, 'Zeitüberschreitung → null');
    });
};
