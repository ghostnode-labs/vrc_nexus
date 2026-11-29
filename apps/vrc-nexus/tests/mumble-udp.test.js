'use strict';
/* Voice 2.0 Etappe 2 – Tests für backend/mumble-udp.js (OCB2, CryptState, Sprachpakete, UDP/Tunnel gegen Mock-Server).
 * Nur Mocks, nur 127.0.0.1. Eingebunden von tests/backend.test.js: require('./mumble-udp.test')(test) */
const assert = require('assert');
const M = require('../backend/mumble');
const U = require('../backend/mumble-udp');
const { MockMumble } = require('./mumble-mock');

const hex = b => Buffer.from(b).toString('hex');
const H = s => Buffer.from(s.replace(/\s+/g, ''), 'hex');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 3000) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('Zeitüberschreitung beim Warten'); await sleep(10); } };
const seqBytes = (n, start = 0) => Buffer.from(Array.from({ length: n }, (_, i) => (start + i) & 0xff));

module.exports = test => {
    test('Voice 2.0: OCB2-AES128 – öffentliche Testvektoren, Rundlauf, Manipulation, XEX*-Schutz', () => {
        const K = H('000102030405060708090a0b0c0d0e0f'), aes = new U.Aes128(K);
        // Testvektoren (Schlüssel = Nonce = 00…0f): leer und 40 Byte 00…27
        assert.strictEqual(hex(U.ocbEncrypt(aes, Buffer.alloc(0), K).tag), 'bf3108130773ad5ec70ec69e7875a7b0');
        const r = U.ocbEncrypt(aes, seqBytes(40), K);
        assert.strictEqual(hex(r.cipher), 'f75d6bc8b4dc8d66b836a2b08b32a6369f1cd3c5228d79fd6c267f5f6aa7b231c7dfb9d59951ae9c');
        assert.strictEqual(hex(r.tag), '9db0cdf880f73e3e10d4eb3217766688');
        const d = U.ocbDecrypt(aes, r.cipher, K);
        assert.ok(d.ok && d.plain.equals(seqBytes(40)) && d.tag.equals(r.tag));
        // Rundlauf 0…127 Byte, jedes veränderte Byte ändert den Tag
        const N = H('ffeeddccbbaa99887766554433221100');
        for (let n = 0; n < 128; n++) {
            const p = seqBytes(n, 1), e = U.ocbEncrypt(aes, p, N), x = U.ocbDecrypt(aes, e.cipher, N);
            assert.ok(x.plain.equals(p) && x.tag.equals(e.tag), 'Rundlauf ' + n);
            if (n) { const bad = Buffer.from(e.cipher); bad[n >> 1] ^= 0x10; assert.ok(!U.ocbDecrypt(aes, bad, N).tag.equals(e.tag), 'Manipulation ' + n); }
        }
        // XEX*-Angriff: M1 = len(128) = 0…0 80, M2 beliebig. Ohne Schutz lässt sich daraus ein gültiger 1-Block-Text fälschen
        const M1 = Buffer.alloc(16); M1[15] = 0x80; const M2 = Buffer.alloc(16, 0x2a);
        const forge = enc => {
            const c1 = enc.cipher.subarray(0, 16), c2 = enc.cipher.subarray(16, 32);
            const fc = Buffer.alloc(16), ft = Buffer.alloc(16);
            for (let i = 0; i < 16; i++) { fc[i] = c1[i] ^ M1[i]; ft[i] = c2[i] ^ M2[i]; }
            return U.ocbDecrypt(aes, fc, N).tag.equals(ft);
        };
        assert.ok(forge(U.ocbEncrypt(aes, Buffer.concat([M1, M2]), N, false)), 'Angriff greift ohne Schutz (prüft die OCB2-Mathematik)');
        const guarded = U.ocbEncrypt(aes, Buffer.concat([M1, M2]), N);
        assert.ok(!forge(guarded), 'mit Schutz keine Fälschung');
        const back = U.ocbDecrypt(aes, guarded.cipher, N);
        assert.strictEqual(back.plain[0], 1, 'verwundbarer Block wurde beim Verschlüsseln verändert');
        assert.ok(back.ok && back.tag.equals(guarded.tag));
        // Entschlüsseln lehnt einen vorletzten Block mit 15 Null-Bytes ab
        assert.strictEqual(U.ocbDecrypt(aes, U.ocbEncrypt(aes, Buffer.concat([M1, M2]), N, false).cipher, N).ok, false);
        assert.throws(() => new U.Aes128(Buffer.alloc(8)), /16 Byte/);
    });

    test('Voice 2.0: CryptState – Reihenfolge, Verlust, Verspätung, Wiederholung, Zählerüberlauf, Resync', () => {
        const key = Buffer.alloc(16, 9), cn = Buffer.alloc(16, 0), sn = Buffer.alloc(16, 0);
        cn[0] = 250;   // Überlauf des niedrigsten Bytes kommt schnell
        const cli = new U.CryptState(), srv = new U.CryptState({ server: true });
        cli.setKey(key, cn, sn); srv.setKey(key, cn, sn);
        assert.throws(() => cli.setKey(key, Buffer.alloc(3), sn), /16 Byte/);
        const pk = [];
        for (let i = 0; i < 300; i++) pk.push(cli.encrypt(Buffer.from('paket ' + i)));
        assert.strictEqual(pk[0].length, 4 + 7);
        assert.strictEqual(pk[0][0], 251, 'Kopf-Byte = niedrigstes Nonce-Byte');
        // in Reihenfolge, über den Überlauf 255 → 0 hinweg
        for (let i = 0; i < 10; i++) assert.strictEqual(String(srv.decrypt(pk[i])), 'paket ' + i);
        assert.strictEqual(srv.decrypt(pk[9]), null, 'Wiederholung abgelehnt');
        assert.strictEqual(srv.decrypt(pk[3]), null, 'alte Wiederholung abgelehnt');
        // Verlust: 10–14 fehlen, 15 kommt
        assert.strictEqual(String(srv.decrypt(pk[15])), 'paket 15');
        assert.strictEqual(srv.stats().lost, 5);
        // verspätet: 12 kommt nach 15 → angenommen, einmal
        assert.strictEqual(String(srv.decrypt(pk[12])), 'paket 12');
        assert.strictEqual(srv.decrypt(pk[12]), null);
        assert.deepStrictEqual(srv.stats(), { good: 12, late: 1, lost: 4, resync: 0 });
        // zu alt (mehr als 30 zurück) → abgelehnt
        for (let i = 16; i < 60; i++) srv.decrypt(pk[i]);
        assert.strictEqual(srv.decrypt(pk[13]), null);
        // weiter über eine zweite Byte-Runde (Zähler > 256 Pakete)
        for (let i = 60; i < 300; i++) assert.ok(srv.decrypt(pk[i]), 'Paket ' + i);
        // Manipulation (Tag oder Inhalt) → abgelehnt, Zustand unverändert
        const next = cli.encrypt(Buffer.from('echt'));
        const t1 = Buffer.from(next); t1[1] ^= 1; const t2 = Buffer.from(next); t2[5] ^= 1;
        assert.strictEqual(srv.decrypt(t1), null); assert.strictEqual(srv.decrypt(t2), null);
        assert.strictEqual(String(srv.decrypt(next)), 'echt');
        assert.strictEqual(srv.decrypt(Buffer.alloc(3)), null);
        // Gegenrichtung und Resync der Gegen-Nonce
        assert.strictEqual(String(cli.decrypt(srv.encrypt(Buffer.from('hallo')))), 'hallo');
        srv.tx += 5000n;   // Server springt (z. B. Neustart) → Client kann nicht mehr entschlüsseln …
        const lostPkt = srv.encrypt(Buffer.from('x'));
        assert.strictEqual(cli.decrypt(lostPkt), null);
        assert.ok(cli.setDecryptNonce(srv.encryptNonce()));   // … bis die neue Nonce per CryptSetup kommt
        assert.strictEqual(String(cli.decrypt(srv.encrypt(Buffer.from('wieder da')))), 'wieder da');
        assert.strictEqual(cli.stats().resync, 1);
        assert.strictEqual(new U.CryptState().decrypt(next), null, 'ohne Schlüssel nichts');
    });

    test('Voice 2.0: Sprachpakete – Altformat und Protobuf-UDP, Erkennung am ersten Byte', () => {
        const opus = Buffer.from([1, 2, 3]);
        // Altformat Client → Server: 0x80 | Ziel, Sequenz, Länge|Terminator, Daten
        assert.strictEqual(hex(U.encodeAudio('legacy', { opus, frame: 5, target: 0 })), '80' + '05' + '03' + '010203');
        assert.strictEqual(hex(U.encodeAudio('legacy', { opus, frame: 200, terminator: true })), '80' + '80c8' + 'a003' + '010203');
        // Altformat Server → Client mit Sitzung
        const fromSrv = U.encodeAudio('legacy', { opus, frame: 7, session: 42 });
        assert.strictEqual(hex(fromSrv), '80' + '2a' + '07' + '03' + '010203');
        assert.deepStrictEqual(U.decodeVoice(fromSrv), { kind: 'audio', fmt: 'legacy', session: 42, target: 0, frame: 7, opus, terminator: false, positional: null, volume: 0 });
        assert.deepStrictEqual(U.decodeVoice(U.encodeAudio('legacy', { opus, frame: 5, target: 31 }), false).target, 31);
        // Ping
        assert.strictEqual(hex(U.encodePing('legacy', 5)), '2005');
        assert.deepStrictEqual(U.decodeVoice(U.encodePing('legacy', 123456)), { kind: 'ping', fmt: 'legacy', timestamp: 123456 });
        assert.strictEqual(hex(U.encodePing('pb', 5)), '01' + '0805');
        assert.strictEqual(U.decodeVoice(U.encodePing('pb', 1700000000000)).timestamp, 1700000000000);
        // Protobuf-UDP: Typ-Byte 0, Felder target(1), frame_number(4), opus_data(5), is_terminator(16)
        assert.strictEqual(hex(U.encodeAudio('pb', { opus, frame: 9, target: 0, terminator: true })), '00' + '0800' + '2009' + '2a03010203' + '800101');
        const pb = U.decodeVoice(U.encodeAudio('pb', { opus, frame: 9, session: 7, context: 2 }));
        assert.deepStrictEqual([pb.fmt, pb.session, pb.target, pb.frame, hex(pb.opus), pb.terminator], ['pb', 7, 2, 9, '010203', false]);
        // ungültig/nicht unterstützt → null, nie ein Fehler
        for (const bad of ['', '40', '60', '8005', '802a07ff', '00ff', Buffer.alloc(2000).toString('hex')]) assert.strictEqual(U.decodeVoice(Buffer.from(bad, 'hex')), null, bad.slice(0, 10));
        assert.throws(() => U.encodeAudio('pb', { opus: Buffer.alloc(9000) }), /Opus/);
    });

    test('Voice 2.0: Transport gegen Mock – UDP mit Ping-Prüfung, Audio beide Richtungen, Rückfall auf Tunnel, Resync', async () => {
        const mock = await new MockMumble({ udp: true }).listen();
        const c = new M.MumbleClient({ host: '127.0.0.1', port: mock.port, ca: mock.tlsCert.cert, servername: 'localhost', username: 'Luna', password: 'x', reconnect: false, pingMs: 60 });
        const t = new U.VoiceTransport(c, { udpPort: mock.udpPort, pingMs: 30, udpTimeoutMs: 150, resyncMs: 60 });
        const audio = [], modes = [];
        t.on('audio', a => audio.push(a)); t.on('mode', m => modes.push(m));
        try {
            await c.connect();
            assert.strictEqual(t.fmt, 'pb');
            assert.strictEqual(t.mode, 'tunnel', 'vor der UDP-Bestätigung wird getunnelt');
            await until(() => t.mode === 'udp');
            assert.ok(t.udpRtt !== null);
            // eigenes Audio über UDP → Mock entschlüsselt es
            assert.strictEqual(t.sendAudio({ opus: Buffer.from('opus-1'), frame: 1 }), 'udp');
            assert.strictEqual(t.sendAudio({ opus: Buffer.from('opus-2'), frame: 2, terminator: true }), 'udp');
            await until(() => mock.udpIn.length === 2);
            assert.deepStrictEqual(mock.udpIn.map(x => [String(x.p.opus), x.p.frame, x.p.terminator, x.p.fmt]), [['opus-1', 1, false, 'pb'], ['opus-2', 2, true, 'pb']]);
            // Audio eines anderen Sprechers über UDP
            const conn = mock.conns[0];
            mock.sendAudio(conn, { session: 7, frame: 100, opus: Buffer.from('fuchs') });
            await until(() => audio.length === 1);
            assert.deepStrictEqual([audio[0].session, audio[0].frame, String(audio[0].opus), audio[0].via], [7, 100, 'fuchs', 'udp']);
            // TCP-Ping trägt die UDP-Statistik
            const pg = await mock.waitFor(r => r.name === 'Ping' && r.msg.good > 0);
            assert.ok(pg.msg.udp_packets > 0);
            // Server fragt nach unserer Nonce
            mock.send(conn, 'CryptSetup', {});
            const cs = await mock.waitFor(r => r.name === 'CryptSetup' && r.msg.client_nonce);
            assert.strictEqual(cs.msg.client_nonce.length, 16);
            await until(() => conn.crypt.stats().resync === 1);   // Mock übernimmt die Nonce
            // Server-Nonce springt → Client fordert nach resyncMs einen Resync an und versteht danach wieder
            conn.crypt.tx += 4000n;
            const req = []; t.on('resyncRequest', () => req.push(1));
            mock.sendAudio(conn, { session: 7, frame: 101, opus: Buffer.from('weg') });
            await sleep(20);
            mock.sendAudio(conn, { session: 7, frame: 102, opus: Buffer.from('weg') });
            await until(() => t.crypt.stats().resync === 1);
            assert.ok(req.length >= 1);
            mock.sendAudio(conn, { session: 7, frame: 103, opus: Buffer.from('wieder') });
            await until(() => audio.length === 2);
            assert.strictEqual(String(audio[1].opus), 'wieder');
            // UDP fällt aus (keine Pings mehr) → Tunnel; Audio geht dann über TLS
            mock.o.udpPong = false;
            await until(() => t.mode === 'tunnel');
            assert.deepStrictEqual(modes.slice(0, 2), ['udp', 'tunnel']);
            assert.strictEqual(t.sendAudio({ opus: Buffer.from('tcp-1'), frame: 3 }), 'tcp');
            const tun = await mock.waitFor(r => r.name === 'UDPTunnel');
            assert.strictEqual(String(U.decodeVoice(tun.msg.raw, false).opus), 'tcp-1');
            mock.sendAudio(conn, { session: 7, frame: 104, opus: Buffer.from('über tls') }, 'tcp');
            await until(() => audio.length === 3);
            assert.deepStrictEqual([String(audio[2].opus), audio[2].via], ['über tls', 'tcp']);
            // UDP kommt zurück → wieder UDP
            mock.o.udpPong = true;
            await until(() => t.mode === 'udp');
            assert.throws(() => t.sendAudio({ opus: Buffer.alloc(1200), frame: 4 }), /zu groß/);
            assert.throws(() => t.sendAudio({ opus: Buffer.from('a'), frame: 4, target: 40 }), /Sprachziel/);
            const st = t.status();
            assert.ok(st.good > 0 && st.udp_out > 0 && st.tcp_out === 1);
            assert.ok(!JSON.stringify(st).includes('key'));
        } finally { t.stop(); c.close(); await mock.close(); }
        assert.strictEqual(t.sendAudio({ opus: Buffer.from('a'), frame: 1 }), false, 'nach dem Trennen nichts senden');
    });

    test('Voice 2.0: Transport – UDP gesperrt bleibt beim Tunnel; 1.4-Server bekommt das Altformat', async () => {
        const mock = await new MockMumble({ version: { major: 1, minor: 4, patch: 287 } }).listen();   // kein UDP am Mock
        const c = new M.MumbleClient({ host: '127.0.0.1', port: mock.port, ca: mock.tlsCert.cert, servername: 'localhost', username: 'Luna', password: 'x', reconnect: false });
        const t = new U.VoiceTransport(c, { udpPort: 9, pingMs: 25 });
        const audio = []; t.on('audio', a => audio.push(a));
        try {
            await c.connect();
            assert.strictEqual(t.fmt, 'legacy');
            await sleep(120);
            assert.strictEqual(t.mode, 'tunnel');
            assert.strictEqual(t.sendAudio({ opus: Buffer.from('alt'), frame: 12 }), 'tcp');
            const tun = await mock.waitFor(r => r.name === 'UDPTunnel');
            assert.strictEqual(tun.msg.raw[0], 0x80, 'Altformat: Opus-Kopf 0x80');
            assert.deepStrictEqual([U.decodeVoice(tun.msg.raw, false).fmt, U.decodeVoice(tun.msg.raw, false).frame], ['legacy', 12]);
            mock.sendAudio(mock.conns[0], { session: 7, frame: 3, opus: Buffer.from('hi'), terminator: true }, 'tcp');
            await until(() => audio.length);
            assert.deepStrictEqual([audio[0].session, String(audio[0].opus), audio[0].terminator, audio[0].via], [7, 'hi', true, 'tcp']);
        } finally { t.stop(); c.close(); await mock.close(); }
        // ganz ohne UDP (Einstellung) → nie ein UDP-Socket
        const mock2 = await new MockMumble({ udp: true }).listen();
        const c2 = new M.MumbleClient({ host: '127.0.0.1', port: mock2.port, ca: mock2.tlsCert.cert, servername: 'localhost', username: 'Luna', password: 'x', reconnect: false });
        const t2 = new U.VoiceTransport(c2, { udp: false, udpPort: mock2.udpPort, pingMs: 25 });
        try {
            await c2.connect();
            await sleep(100);
            assert.strictEqual(t2.sock, null); assert.strictEqual(t2.mode, 'tunnel'); assert.strictEqual(mock2.udpIn.length + mock2.udpBad, 0);
        } finally { t2.stop(); c2.close(); await mock2.close(); }
    });
};
