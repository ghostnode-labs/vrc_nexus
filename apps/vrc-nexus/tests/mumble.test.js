'use strict';
/* Voice 2.0 Etappe 1 – Tests für backend/mumble.js (Protobuf, Rahmen, Client gegen Mock-Server). Nur Mocks, nur 127.0.0.1.
 * Wird von tests/backend.test.js eingebunden: require('./mumble.test')(test) */
const assert = require('assert');
const M = require('../backend/mumble');
const { MockMumble } = require('./mumble-mock');

const hex = b => Buffer.from(b).toString('hex');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 3000) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('Zeitüberschreitung beim Warten'); await sleep(10); } };

module.exports = test => {
    test('Voice 2.0: Protobuf – Goldwerte, Rundlauf, unbekannte/gepackte Felder, Fehler', () => {
        // Version: version_v1 = 1.5.0 → 0x010500 = 66816 → Varint 80 8a 04; release "X"
        assert.strictEqual(hex(M.encode('Version', { version_v1: M.ver1({ major: 1, minor: 5, patch: 0 }), release: 'X' })), '08808a04' + '120158');
        assert.strictEqual(hex(M.encode('Authenticate', { username: 'a', opus: true })), '0a0161' + '2801');
        // negatives int32 → 10 Byte (64-Bit-Zweierkomplement)
        assert.strictEqual(hex(M.encode('Reject', { type: -1 })), '08' + 'ffffffffffffffffff01');
        assert.strictEqual(M.decode('Reject', Buffer.from('08ffffffffffffffffff01', 'hex')).type, -1);
        // u64: version_v2 1.5.735 als Number; > 2^53 als BigInt
        const v2 = M.ver2({ major: 1, minor: 5, patch: 735 });
        const d = M.decode('Version', M.encode('Version', { version_v2: v2 }));
        assert.strictEqual(typeof d.version_v2, 'number');
        assert.deepStrictEqual(M.verFrom(d), { major: 1, minor: 5, patch: 735 });
        assert.deepStrictEqual(M.verFrom(M.decode('Version', M.encode('Version', { version_v1: M.ver1({ major: 1, minor: 4, patch: 31 }) }))), { major: 1, minor: 4, patch: 31 });
        assert.strictEqual(M.decode('Ping', M.encode('Ping', { timestamp: 2n ** 63n })).timestamp, 2n ** 63n);
        // wiederholt: einzeln geschrieben, gepackt gelesen
        assert.strictEqual(hex(M.encode('TextMessage', { channel_id: [1, 2] })), '18011802');
        assert.deepStrictEqual(M.decode('TextMessage', Buffer.from('1a020102', 'hex')).channel_id, [1, 2]);
        assert.deepStrictEqual(M.decode('TextMessage', Buffer.from('18011802', 'hex')).channel_id, [1, 2]);
        // unbekanntes Feld 99 (Varint) und unbekanntes 64-Bit-Feld werden übersprungen
        assert.deepStrictEqual(M.decode('ChannelRemove', Buffer.from('98060509' + '0102030405060708' + '0805', 'hex')), { channel_id: 5 });
        // Float (fixed32, little endian)
        const pf = M.encode('Ping', { tcp_ping_avg: 1.5 });
        assert.strictEqual(hex(pf), '55' + '0000c03f');
        assert.strictEqual(M.decode('Ping', pf).tcp_ping_avg, 1.5);
        // Rundlauf mit Text (UTF-8), Bytes, Bool, eingebetteter Nachricht
        const us = { session: 9, name: 'Füchsin 🦊', channel_id: 3, self_mute: true, self_deaf: false, texture_hash: Buffer.from([1, 2, 3]) };
        assert.deepStrictEqual(M.decode('UserState', M.encode('UserState', us)), us);
        const vt = { id: 2, targets: [{ session: [1, 2], links: true }, { channel_id: 4, group: 'gn_user', children: true }] };
        assert.deepStrictEqual(M.decode('VoiceTarget', M.encode('VoiceTarget', vt)), vt);
        // kaputte Daten → ProtoError, nie ein anderer Fehler
        for (const bad of ['0a05616263', '08ff', '0f', '00', 'ffffffffffffffffffffff01']) assert.throws(() => M.decode('UserState', Buffer.from(bad, 'hex')), M.ProtoError, bad);
        assert.throws(() => M.encode('Gibtsnicht', {}), M.ProtoError);
    });

    test('Voice 2.0: TCP-Rahmen und Mumble-Varint', () => {
        assert.strictEqual(hex(M.frame('Ping', {})), '000300000000');
        assert.strictEqual(hex(M.frame('ChannelRemove', { channel_id: 1 })), '0006' + '00000002' + '0801');
        const all = Buffer.concat([M.frame('ChannelRemove', { channel_id: 1 }), M.frame('UDPTunnel', Buffer.from([0x80, 1, 2])), M.frame(99, Buffer.alloc(0))]);
        const r = new M.FrameReader(), got = [];
        for (let i = 0; i < all.length; i++) got.push(...r.push(all.subarray(i, i + 1)));   // Byte für Byte
        assert.deepStrictEqual(got.map(f => [f.type, f.name, hex(f.body)]), [[6, 'ChannelRemove', '0801'], [1, 'UDPTunnel', '800102'], [99, '', '']]);
        const big = Buffer.alloc(6); big.writeUInt16BE(9, 0); big.writeUInt32BE(3 * 1024 * 1024, 2);
        assert.throws(() => new M.FrameReader().push(big), /zu groß/);
        for (const [v, h] of [[0, '00'], [127, '7f'], [128, '8080'], [0x3fff, 'bfff'], [0x4000, 'c04000'], [0x10000000, 'f010000000'], [-1, 'fc'], [-4, 'ff'], [-5, 'f804']]) {
            assert.strictEqual(hex(M.mvarintEncode(v)), h, String(v));
            assert.deepStrictEqual(M.mvarintDecode(Buffer.from(h, 'hex')), { value: v, size: h.length / 2 });
        }
        assert.throws(() => M.mvarintDecode(Buffer.from('c040', 'hex')), M.ProtoError);
    });

    test('Voice 2.0: Client gegen Mock-Server – Anmeldung, Zustand, Kanalwechsel, Stumm/Taub, Text, Tunnel', async () => {
        const mock = await new MockMumble().listen();
        let n = 0;
        const c = new M.MumbleClient({ host: '127.0.0.1', port: mock.port, ca: mock.tlsCert.cert, servername: 'localhost', reconnect: false,
            getCredentials: async () => ({ username: 'Luna', password: 'gnv1.geheim-' + (++n) }) });
        const states = [];
        c.on('state', s => states.push(s));
        try {
            const st = await c.connect();
            assert.deepStrictEqual(states, ['connecting', 'authenticating', 'ready']);
            assert.strictEqual(st.session, 40);
            assert.strictEqual(mock.auths[0].username, 'Luna');
            assert.strictEqual(mock.auths[0].password, 'gnv1.geheim-1');
            assert.strictEqual(mock.auths[0].opus, true);
            const ver = (await mock.waitFor(r => r.name === 'Version')).msg;
            assert.deepStrictEqual(M.verFrom(ver), M.VERSION);
            assert.strictEqual(ver.release, 'VRC Nexus');
            await until(() => c.config);   // ServerConfig kommt nach ServerSync
            const s = c.status();
            assert.deepStrictEqual(s.server, { major: 1, minor: 5, patch: 735, release: 'Mock 1.5' });
            assert.strictEqual(s.opus, true); assert.strictEqual(s.crypt, true); assert.strictEqual(s.max_bandwidth, 72000);
            assert.deepStrictEqual(s.channels.map(x => [x.id, x.parent, x.name]), [[0, null, 'Root'], [1, 0, 'Lobby'], [2, 0, 'Clubs']]);
            assert.deepStrictEqual(s.users.map(u => [u.session, u.name, u.channel_id]).sort(), [[40, 'Luna', 1], [7, 'Fuchs', 1]].sort());
            assert.strictEqual(s.channel, 1);
            assert.strictEqual(s.welcome, '<b>Willkommen</b>');   // Roh-HTML: die Oberfläche zeigt es nur escaped an
            const js = JSON.stringify(s);
            assert.ok(!js.includes('geheim') && !js.includes('"key"'), 'kein Passwort/Schlüssel im Status');

            // Kanal wechseln
            assert.throws(() => c.join(99), /gibt es nicht/);
            c.join(2);
            await until(() => c.status().channel === 2);
            // taub → stumm+taub; Stumm aus → beides aus
            c.setSelf({ deaf: true });
            await until(() => c.status().self_deaf && c.status().self_mute);
            c.setSelf({ mute: false });
            await until(() => !c.status().self_deaf && !c.status().self_mute);

            // Text: eingehend als Ereignis, ausgehend escaped
            const texts = []; c.on('text', t => texts.push(t));
            mock.broadcast('TextMessage', { actor: 7, channel_id: [2], message: 'Hallo <i>du</i>' });
            await until(() => texts.length);
            assert.deepStrictEqual(texts[0], { actor: 7, sessions: [], channels: [2], trees: [], message: 'Hallo <i>du</i>' });
            c.sendText({ channels: [2], message: '<script>x</script> & hi' });
            const tm = await mock.waitFor(r => r.name === 'TextMessage');
            assert.strictEqual(tm.msg.message, '&lt;script&gt;x&lt;/script&gt; &amp; hi');
            assert.deepStrictEqual(tm.msg.channel_id, [2]);
            assert.throws(() => c.sendText({ channels: [2], message: '   ' }), /Leer/);

            // andere Person geht, Kanal verschwindet, Rechte verweigert
            const gone = []; c.on('userRemove', u => gone.push(u.session));
            const denied = []; c.on('denied', d => denied.push(d));
            mock.broadcast('UserRemove', { session: 7, reason: 'weg' });
            mock.broadcast('ChannelRemove', { channel_id: 2 });
            mock.broadcast('PermissionDenied', { permission: 4, channel_id: 1, reason: 'Nur für Mitglieder' });
            await until(() => gone.length && denied.length && c.channels.size === 2);
            assert.deepStrictEqual(gone, [7]); assert.strictEqual(denied[0].reason, 'Nur für Mitglieder');
            assert.strictEqual(c.state, 'ready', 'fremde Person entfernt → bleibt verbunden');

            // UDPTunnel roh in beide Richtungen
            const tun = []; c.on('tunnel', b => tun.push(hex(b)));
            mock.broadcast('UDPTunnel', Buffer.from([0x80, 0x28, 0x01]));
            await until(() => tun.length);
            assert.deepStrictEqual(tun, ['802801']);
            assert.ok(c.sendTunnel(Buffer.from([0x80, 0x00, 0x05])));
            assert.strictEqual(hex((await mock.waitFor(r => r.name === 'UDPTunnel')).msg.raw), '800005');

            // Ping mit Laufzeit
            c.ping();
            await until(() => c.rtt !== null);
            assert.ok(c.rtt >= 0);
            c.close();
            assert.strictEqual(c.state, 'closed');
            assert.throws(() => c.join(1), /Nicht mit dem Sprachserver verbunden/);
        } finally { c.close(); await mock.close(); }
    });

    test('Voice 2.0: Ablehnung und Kick → kein Neuversuch; Abbruch/Zeitüberschreitung → Neuverbindung mit frischem Token', async () => {
        // falsches Token → Reject WrongUserPW
        const mock = await new MockMumble({ auth: a => a.password === 'gnv1.gut' ? null : { reject: 3, reason: 'Token abgelaufen' } }).listen();
        const base = { host: '127.0.0.1', port: mock.port, ca: mock.tlsCert.cert, servername: 'localhost', backoffMin: 20, backoffMax: 40 };
        try {
            const rejects = [];
            const c1 = new M.MumbleClient({ ...base, username: 'Luna', password: 'gnv1.falsch' });
            c1.on('reject', r => rejects.push(r));
            await assert.rejects(c1.connect(), e => /Anmeldung abgelehnt/.test(e.message) && !/falsch/.test(e.message));
            await sleep(150);
            assert.strictEqual(mock.auths.length, 1, 'kein Neuversuch nach Ablehnung');
            assert.deepStrictEqual(rejects, [{ type: 'WrongUserPW', reason: 'Token abgelaufen' }]);
            assert.strictEqual(c1.state, 'closed');
            assert.ok(!JSON.stringify(c1.status()).includes('gnv1'));

            // Verbindung reißt ab → neu verbinden, jedes Mal frische Zugangsdaten
            const toks = [];
            const c2 = new M.MumbleClient({ ...base, getCredentials: async () => { toks.push('gnv1.gut'); return { username: 'Luna', password: 'gnv1.gut' }; } });
            const st = [];
            c2.on('state', s => st.push(s));
            await c2.connect();
            mock.dropAll();
            await until(() => st.filter(s => s === 'ready').length === 2);
            assert.ok(st.includes('reconnecting'));
            assert.strictEqual(toks.length, 2, 'Token je Verbindung neu geholt');

            // Kick der eigenen Sitzung → endgültig zu
            const before = mock.auths.length;
            mock.broadcast('UserRemove', { session: c2.session, actor: 7, reason: 'Regelverstoß', ban: false });
            await until(() => c2.state === 'closed');
            assert.ok(/entfernt: Regelverstoß/.test(c2.status().error));
            await sleep(120);
            assert.strictEqual(mock.auths.length, before, 'kein Neuversuch nach Kick');
            c2.close();
        } finally { await mock.close(); }

        // Server beantwortet keine Pings mehr → Zeitüberschreitung → Neuverbindung
        const mute = await new MockMumble({ pong: false }).listen();
        const c3 = new M.MumbleClient({ host: '127.0.0.1', port: mute.port, ca: mute.tlsCert.cert, servername: 'localhost', username: 'Luna', password: 'x', pingMs: 40, timeoutMs: 150, backoffMin: 20, backoffMax: 40 });
        try {
            await c3.connect();
            await until(() => mute.auths.length >= 2, 4000);
            assert.ok(/Zeitüberschreitung/.test(c3.lastError) || c3.state === 'ready');
        } finally { c3.close(); await mute.close(); }
    });

    test('Voice 2.0: Zertifikat – unbekannt abgelehnt, angehefteter Fingerabdruck erlaubt, falscher abgelehnt; übergroßer Rahmen', async () => {
        const mock = await new MockMumble().listen();
        const base = { host: '127.0.0.1', port: mock.port, servername: 'localhost', username: 'Luna', password: 'x', reconnect: false };
        try {
            await assert.rejects(new M.MumbleClient(base).connect(), /Zertifikat/);
            assert.strictEqual(mock.auths.length, 0, 'ohne gültiges Zertifikat wird nichts gesendet');
            const ok = new M.MumbleClient({ ...base, fingerprint: mock.tlsCert.fingerprint256 });
            await ok.connect(); ok.close();
            const wrong = new M.MumbleClient({ ...base, fingerprint: 'AB:'.repeat(31) + 'AB' });
            await assert.rejects(wrong.connect(), /Fingerabdruck/);
            assert.strictEqual(mock.auths.length, 1, 'bei falschem Fingerabdruck kein Passwort gesendet');
            // übergroßer Rahmen vom Server → trennen
            const c = new M.MumbleClient({ ...base, ca: mock.tlsCert.cert });
            await c.connect();
            const h = Buffer.alloc(6); h.writeUInt16BE(11, 0); h.writeUInt32BE(64 * 1024 * 1024, 2);
            mock.conns[0].sock.write(h);
            await until(() => c.state === 'closed');
            assert.ok(/zu groß/.test(c.status().error));
        } finally { await mock.close(); }
        assert.throws(() => new M.MumbleClient({ host: 'bad host!' }), /Server-Adresse/);
        assert.throws(() => new M.MumbleClient({ host: 'voice.example.org', port: 70000 }), /Port/);
    });
};
