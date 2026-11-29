'use strict';
/* Tests: Mock-Mumble-Server (nur 127.0.0.1, TLS mit zur Testzeit erzeugtem selbstsigniertem Zertifikat).
 * Spricht die TCP-Rahmen + Protobuf der Steuerverbindung, so wie der Client sie erwartet. Keine echten Server/Konten. */
const tls = require('tls');
const M = require('../backend/mumble');
const { selfSigned } = require('./selfcert');

class MockMumble {
    /**
     * @param {object} [o]
     * @param {(auth:object, conn:object) => (null|{reject:number, reason?:string})} [o.auth]  null = annehmen
     * @param {boolean} [o.pong=true]   Pings beantworten
     * @param {Array} [o.channels]      [{channel_id, parent, name}]
     * @param {Array} [o.users]         weitere Personen [{session, name, channel_id}]
     */
    constructor(o = {}) {
        this.o = { pong: true, channels: [{ channel_id: 0, name: 'Root' }, { channel_id: 1, parent: 0, name: 'Lobby' }, { channel_id: 2, parent: 0, name: 'Clubs' }], users: [{ session: 7, name: 'Fuchs', channel_id: 1, user_id: 1000007 }], ...o };
        this.tlsCert = selfSigned('localhost');
        this.conns = []; this.received = []; this.auths = []; this.nextSession = 40;
        this.server = tls.createServer({ key: this.tlsCert.key, cert: this.tlsCert.cert, minVersion: 'TLSv1.2' }, s => this.onConn(s));
    }
    listen() { return new Promise(res => this.server.listen(0, '127.0.0.1', () => { this.port = this.server.address().port; res(this); })); }
    close() { for (const c of this.conns) c.sock.destroy(); return new Promise(res => this.server.close(() => res())); }
    dropAll() { for (const c of this.conns) c.sock.destroy(); }
    send(conn, name, obj) { if (!conn.sock.destroyed) conn.sock.write(M.frame(name, obj)); }
    broadcast(name, obj) { for (const c of this.conns) if (c.ready) this.send(c, name, obj); }
    waitFor(pred, ms = 3000) {
        return new Promise((res, rej) => {
            const t0 = Date.now();
            const chk = () => { const r = this.received.find(pred); if (r) return res(r); if (Date.now() - t0 > ms) return rej(new Error('Mock: Nachricht nicht empfangen')); setTimeout(chk, 10); };
            chk();
        });
    }
    onConn(sock) {
        const conn = { sock, reader: new M.FrameReader(), ready: false, session: 0 };
        this.conns.push(conn);
        sock.on('error', () => {});
        sock.on('close', () => { this.conns = this.conns.filter(c => c !== conn); });
        sock.on('data', chunk => {
            let frames;
            try { frames = conn.reader.push(chunk); } catch (e) { sock.destroy(); return; }
            for (const f of frames) {
                const msg = f.name && M.SCHEMA[f.name] ? M.decode(f.name, f.body) : { raw: Buffer.from(f.body) };
                this.received.push({ name: f.name, msg, conn });
                this.handle(conn, f.name, msg);
            }
        });
    }
    handle(conn, name, msg) {
        if (name === 'Version') { conn.version = msg; return; }
        if (name === 'Ping') { if (this.o.pong) this.send(conn, 'Ping', { timestamp: msg.timestamp }); return; }
        if (name === 'Authenticate') {
            this.auths.push(msg);
            const verdict = this.o.auth ? this.o.auth(msg, conn) : null;
            this.send(conn, 'Version', { version_v1: M.ver1({ major: 1, minor: 5, patch: 735 }), version_v2: M.ver2({ major: 1, minor: 5, patch: 735 }), release: 'Mock 1.5', os: 'Test' });
            if (verdict && verdict.reject !== undefined) { this.send(conn, 'Reject', { type: verdict.reject, reason: verdict.reason || '' }); conn.sock.end(); return; }
            conn.session = this.nextSession++;
            this.send(conn, 'CryptSetup', { key: Buffer.alloc(16, 1), client_nonce: Buffer.alloc(16, 2), server_nonce: Buffer.alloc(16, 3) });
            this.send(conn, 'CodecVersion', { alpha: -2147483637, beta: 0, prefer_alpha: true, opus: true });
            for (const c of this.o.channels) this.send(conn, 'ChannelState', c);
            for (const u of this.o.users) this.send(conn, 'UserState', u);
            this.send(conn, 'UserState', { session: conn.session, name: msg.username, channel_id: 1, user_id: 1000000 + conn.session });
            this.send(conn, 'ServerSync', { session: conn.session, max_bandwidth: 72000, welcome_text: '<b>Willkommen</b>', permissions: 0x2000000000 });
            this.send(conn, 'ServerConfig', { max_bandwidth: 72000, allow_html: true, message_length: 5000, max_users: 100 });
            conn.ready = true;
            return;
        }
        if (name === 'UserState' && conn.ready) {   // Server bestätigt eigene Änderungen
            const out = { session: conn.session, actor: conn.session };
            for (const k of ['channel_id', 'self_mute', 'self_deaf']) if (msg[k] !== undefined) out[k] = msg[k];
            this.broadcast('UserState', out);
        }
    }
}

module.exports = { MockMumble };
