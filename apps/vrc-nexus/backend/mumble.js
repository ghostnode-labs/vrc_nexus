'use strict';
/*
 * Voice 2.0 – Etappe 1: Mumble-Protokoll-Kern (eigene Umsetzung, siehe docs/VOICE2-PLAN.md).
 *  • kleiner Protobuf-Encoder/-Decoder für die benötigten Steuer-Nachrichten (Schema-Tabelle unten)
 *  • TCP-Rahmen: u16 Typ · u32 Länge (Big Endian) · Protobuf
 *  • MumbleClient: TLS-Steuerverbindung, Version/Authenticate, Ping, Kanal-/Personen-Zustand, Neuverbindung mit Backoff
 * Kein Code aus anderen Mumble-Clients/-Bibliotheken; nur die öffentliche Protokoll-Beschreibung als Grundlage.
 * Das Passwort (kurzlebiges Sprach-Token) wird nie gespeichert, geloggt oder in status()/Fehlern ausgegeben.
 * Sprache (UDP/OCB2, Opus) folgt in Etappe 2/3 – hier werden UDPTunnel-Pakete nur roh durchgereicht.
 */
const tls = require('tls');
const { EventEmitter } = require('events');

const MAX_FRAME = 2 * 1024 * 1024;   // größere Rahmen → Verbindung trennen
const MAX_ITEMS = 5000;              // höchstens so viele Kanäle bzw. Personen
const NAME_MAX = 200, TEXT_MAX = 5000;

// ---------------------------------------------------------------- Protobuf (eigene Mini-Umsetzung)
// Feldtypen: u32, u64, i32, bool, str, bytes, float, oder { msg: 'Name' } für eingebettete Nachrichten. rep = wiederholt.
const F = (key, type, rep = false) => ({ key, type, rep });
const SCHEMA = {
    Version: { 1: F('version_v1', 'u32'), 2: F('release', 'str'), 3: F('os', 'str'), 4: F('os_version', 'str'), 5: F('version_v2', 'u64') },
    Authenticate: { 1: F('username', 'str'), 2: F('password', 'str'), 3: F('tokens', 'str', true), 4: F('celt_versions', 'i32', true), 5: F('opus', 'bool'), 6: F('client_type', 'i32') },
    Ping: { 1: F('timestamp', 'u64'), 2: F('good', 'u32'), 3: F('late', 'u32'), 4: F('lost', 'u32'), 5: F('resync', 'u32'), 6: F('udp_packets', 'u32'), 7: F('tcp_packets', 'u32'),
        8: F('udp_ping_avg', 'float'), 9: F('udp_ping_var', 'float'), 10: F('tcp_ping_avg', 'float'), 11: F('tcp_ping_var', 'float') },
    Reject: { 1: F('type', 'i32'), 2: F('reason', 'str') },
    ServerSync: { 1: F('session', 'u32'), 2: F('max_bandwidth', 'u32'), 3: F('welcome_text', 'str'), 4: F('permissions', 'u64') },
    ChannelRemove: { 1: F('channel_id', 'u32') },
    ChannelState: { 1: F('channel_id', 'u32'), 2: F('parent', 'u32'), 3: F('name', 'str'), 4: F('links', 'u32', true), 5: F('description', 'str'), 6: F('links_add', 'u32', true),
        7: F('links_remove', 'u32', true), 8: F('temporary', 'bool'), 9: F('position', 'i32'), 10: F('description_hash', 'bytes'), 11: F('max_users', 'u32'),
        12: F('is_enter_restricted', 'bool'), 13: F('can_enter', 'bool') },
    UserRemove: { 1: F('session', 'u32'), 2: F('actor', 'u32'), 3: F('reason', 'str'), 4: F('ban', 'bool'), 5: F('ban_certificate', 'bool'), 6: F('ban_ip', 'bool') },
    UserState: { 1: F('session', 'u32'), 2: F('actor', 'u32'), 3: F('name', 'str'), 4: F('user_id', 'u32'), 5: F('channel_id', 'u32'), 6: F('mute', 'bool'), 7: F('deaf', 'bool'),
        8: F('suppress', 'bool'), 9: F('self_mute', 'bool'), 10: F('self_deaf', 'bool'), 11: F('texture', 'bytes'), 12: F('plugin_context', 'bytes'), 13: F('plugin_identity', 'str'),
        14: F('comment', 'str'), 15: F('hash', 'str'), 16: F('comment_hash', 'bytes'), 17: F('texture_hash', 'bytes'), 18: F('priority_speaker', 'bool'), 19: F('recording', 'bool') },
    TextMessage: { 1: F('actor', 'u32'), 2: F('session', 'u32', true), 3: F('channel_id', 'u32', true), 4: F('tree_id', 'u32', true), 5: F('message', 'str') },
    PermissionDenied: { 1: F('permission', 'u32'), 2: F('channel_id', 'u32'), 3: F('session', 'u32'), 4: F('reason', 'str'), 5: F('type', 'i32'), 6: F('name', 'str') },
    CryptSetup: { 1: F('key', 'bytes'), 2: F('client_nonce', 'bytes'), 3: F('server_nonce', 'bytes') },
    VoiceTargetTarget: { 1: F('session', 'u32', true), 2: F('channel_id', 'u32'), 3: F('group', 'str'), 4: F('links', 'bool'), 5: F('children', 'bool') },
    VoiceTarget: { 1: F('id', 'u32'), 2: F('targets', { msg: 'VoiceTargetTarget' }, true) },
    PermissionQuery: { 1: F('channel_id', 'u32'), 2: F('permissions', 'u32'), 3: F('flush', 'bool') },
    CodecVersion: { 1: F('alpha', 'i32'), 2: F('beta', 'i32'), 3: F('prefer_alpha', 'bool'), 4: F('opus', 'bool') },
    ServerConfig: { 1: F('max_bandwidth', 'u32'), 2: F('welcome_text', 'str'), 3: F('allow_html', 'bool'), 4: F('message_length', 'u32'), 5: F('image_message_length', 'u32'), 6: F('max_users', 'u32'), 7: F('recording_allowed', 'bool') },
    SuggestConfig: { 1: F('version_v1', 'u32'), 2: F('positional', 'bool'), 3: F('push_to_talk', 'bool'), 4: F('version_v2', 'u64') },
    // Sprachpakete ab 1.5 (MumbleUDP, proto3) – über UDP bzw. UDPTunnel, mit vorangestelltem Typ-Byte (0 = Audio, 1 = Ping)
    UdpAudio: { 1: F('target', 'u32'), 2: F('context', 'u32'), 3: F('sender_session', 'u32'), 4: F('frame_number', 'u64'), 5: F('opus_data', 'bytes'),
        6: F('positional_data', 'float', true), 7: F('volume_adjustment', 'float'), 16: F('is_terminator', 'bool') },
    UdpPing: { 1: F('timestamp', 'u64'), 2: F('request_extended_information', 'bool'), 3: F('server_version_v2', 'u64'), 4: F('user_count', 'u32'), 5: F('max_user_count', 'u32'),
        6: F('max_bandwidth_per_user', 'u32') },
};
/** Nachrichtentypen der TCP-Rahmen (Nummer → Name); nicht aufgeführte Typen werden ignoriert */
const TYPES = { 0: 'Version', 1: 'UDPTunnel', 2: 'Authenticate', 3: 'Ping', 4: 'Reject', 5: 'ServerSync', 6: 'ChannelRemove', 7: 'ChannelState', 8: 'UserRemove',
    9: 'UserState', 10: 'BanList', 11: 'TextMessage', 12: 'PermissionDenied', 13: 'ACL', 14: 'QueryUsers', 15: 'CryptSetup', 16: 'ContextActionModify', 17: 'ContextAction',
    18: 'UserList', 19: 'VoiceTarget', 20: 'PermissionQuery', 21: 'CodecVersion', 22: 'UserStats', 23: 'RequestBlob', 24: 'ServerConfig', 25: 'SuggestConfig', 26: 'PluginDataTransmission' };
const TYPE_ID = Object.fromEntries(Object.entries(TYPES).map(([k, v]) => [v, Number(k)]));
const REJECT = { 0: 'None', 1: 'WrongVersion', 2: 'InvalidUsername', 3: 'WrongUserPW', 4: 'WrongServerPW', 5: 'UsernameInUse', 6: 'ServerFull', 7: 'NoCertificate', 8: 'AuthenticatorFail', 9: 'NoNewConnections' };
const REJECT_DE = { WrongVersion: 'Die Server-Version passt nicht.', InvalidUsername: 'Ungültiger Benutzername.', WrongUserPW: 'Anmeldung abgelehnt (Zugang ungültig oder abgelaufen).',
    WrongServerPW: 'Falsches Serverpasswort.', UsernameInUse: 'Der Name ist auf dem Server schon angemeldet.', ServerFull: 'Der Sprachserver ist voll.',
    NoCertificate: 'Der Server verlangt ein Zertifikat.', AuthenticatorFail: 'Die Anmeldung am Server ist gerade gestört.', NoNewConnections: 'Der Sprachserver nimmt gerade keine neuen Verbindungen an.' };

class ProtoError extends Error {}

function wireOf(type) { if (typeof type === 'object' || type === 'str' || type === 'bytes') return 2; if (type === 'float') return 5; return 0; }

function pushVarint(out, v) {   // v: Number (≥ 0, ≤ 2^53) oder BigInt (≥ 0, < 2^64)
    if (typeof v === 'bigint') {
        if (v < 0n) v = BigInt.asUintN(64, v);
        while (v > 0x7fn) { out.push(Number(v & 0x7fn) | 0x80); v >>= 7n; }
        out.push(Number(v)); return;
    }
    if (!Number.isSafeInteger(v) || v < 0) throw new ProtoError('Ungültige Zahl für Varint.');
    while (v > 0x7f) { out.push((v % 128) | 0x80); v = Math.floor(v / 128); }
    out.push(v);
}
function varintBytes(v) { const a = []; pushVarint(a, v); return Buffer.from(a); }

function encodeScalar(type, v) {
    switch (type) {
        case 'u32': return varintBytes(Number(v) >>> 0);
        case 'u64': return varintBytes(typeof v === 'bigint' ? BigInt.asUintN(64, v) : Math.max(0, Math.floor(Number(v) || 0)));
        case 'i32': { const n = Number(v) | 0; return varintBytes(n < 0 ? BigInt.asUintN(64, BigInt(n)) : n); }
        case 'bool': return Buffer.from([v ? 1 : 0]);
        case 'float': { const b = Buffer.alloc(4); b.writeFloatLE(Number(v) || 0); return b; }
        case 'str': { const b = Buffer.from(String(v), 'utf8'); return Buffer.concat([varintBytes(b.length), b]); }
        case 'bytes': { const b = Buffer.isBuffer(v) ? v : Buffer.from(v || []); return Buffer.concat([varintBytes(b.length), b]); }
        default: throw new ProtoError('Unbekannter Feldtyp.');
    }
}

/** Nachricht nach Schema kodieren; unbekannte/undefinierte Schlüssel werden ausgelassen */
function encode(name, obj) {
    const sch = SCHEMA[name];
    if (!sch) throw new ProtoError('Unbekannte Nachricht: ' + name);
    const parts = [];
    for (const [num, f] of Object.entries(sch)) {
        const v = obj ? obj[f.key] : undefined;
        if (v === undefined || v === null) continue;
        const vals = f.rep ? (Array.isArray(v) ? v : [v]) : [v];
        for (const x of vals) {
            parts.push(varintBytes(Number(num) * 8 + wireOf(f.type)));
            if (typeof f.type === 'object') { const inner = encode(f.type.msg, x); parts.push(varintBytes(inner.length), inner); }
            else parts.push(encodeScalar(f.type, x));
        }
    }
    return Buffer.concat(parts);
}

class Reader {
    constructor(buf) { this.b = buf; this.i = 0; }
    get done() { return this.i >= this.b.length; }
    varint() {   // als BigInt (bis 64 Bit)
        let v = 0n, shift = 0n;
        for (let n = 0; n < 10; n++) {
            if (this.i >= this.b.length) throw new ProtoError('Varint abgeschnitten.');
            const c = this.b[this.i++];
            v |= BigInt(c & 0x7f) << shift;
            if (!(c & 0x80)) return BigInt.asUintN(64, v);
            shift += 7n;
        }
        throw new ProtoError('Varint zu lang.');
    }
    bytes(n) {
        if (n < 0 || this.i + n > this.b.length) throw new ProtoError('Feld abgeschnitten.');
        const s = this.b.subarray(this.i, this.i + n); this.i += n; return s;
    }
    len() { const n = this.varint(); if (n > BigInt(this.b.length - this.i)) throw new ProtoError('Feld abgeschnitten.'); return Number(n); }
}

function scalarFromVarint(type, v) {
    switch (type) {
        case 'u32': return Number(BigInt.asUintN(32, v));
        case 'u64': return v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v;
        case 'i32': return Number(BigInt.asIntN(32, v));
        case 'bool': return v !== 0n;
        default: throw new ProtoError('Falscher Wire-Typ.');
    }
}

/** Nachricht nach Schema lesen; unbekannte Felder werden übersprungen; wiederholte Zahlen gepackt oder einzeln */
function decode(name, buf) {
    const sch = SCHEMA[name];
    if (!sch) throw new ProtoError('Unbekannte Nachricht: ' + name);
    const r = new Reader(buf), out = {};
    const put = (f, v) => { if (f.rep) (out[f.key] = out[f.key] || []).push(v); else out[f.key] = v; };
    while (!r.done) {
        const tag = r.varint(), num = Number(tag >> 3n), wt = Number(tag & 7n);
        if (num === 0) throw new ProtoError('Ungültiges Feld 0.');
        const f = sch[num];
        if (wt === 0) { const v = r.varint(); if (f && wireOf(f.type) === 0) put(f, scalarFromVarint(f.type, v)); }
        else if (wt === 1) r.bytes(8);
        else if (wt === 5) { const b = r.bytes(4); if (f && f.type === 'float') put(f, b.readFloatLE(0)); }
        else if (wt === 2) {
            const b = r.bytes(r.len());
            if (!f) continue;
            if (typeof f.type === 'object') put(f, decode(f.type.msg, b));
            else if (f.type === 'str') put(f, b.toString('utf8'));
            else if (f.type === 'bytes') put(f, Buffer.from(b));
            else if (f.rep && wireOf(f.type) === 0) { const p = new Reader(b); while (!p.done) put(f, scalarFromVarint(f.type, p.varint())); }
            else if (f.rep && f.type === 'float') { if (b.length % 4) throw new ProtoError('Gepackte Floats kaputt.'); for (let i = 0; i < b.length; i += 4) put(f, b.readFloatLE(i)); }
        } else throw new ProtoError('Unbekannter Wire-Typ ' + wt + '.');
    }
    return out;
}

// ---------------------------------------------------------------- TCP-Rahmen
function frame(type, payload) {
    const id = typeof type === 'number' ? type : TYPE_ID[type];
    if (id === undefined) throw new ProtoError('Unbekannter Nachrichtentyp.');
    const body = Buffer.isBuffer(payload) ? payload : encode(TYPES[id], payload || {});
    const h = Buffer.alloc(6); h.writeUInt16BE(id, 0); h.writeUInt32BE(body.length, 2);
    return Buffer.concat([h, body]);
}

/** sammelt Datenstücke und liefert vollständige Rahmen { type, name, body } */
class FrameReader {
    constructor(max = MAX_FRAME) { this.max = max; this.buf = Buffer.alloc(0); }
    push(chunk) {
        this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
        const out = [];
        while (this.buf.length >= 6) {
            const type = this.buf.readUInt16BE(0), len = this.buf.readUInt32BE(2);
            if (len > this.max) throw new ProtoError('Rahmen zu groß (' + len + ' Byte).');
            if (this.buf.length < 6 + len) break;
            out.push({ type, name: TYPES[type] || '', body: this.buf.subarray(6, 6 + len) });
            this.buf = this.buf.subarray(6 + len);
        }
        if (!this.buf.length) this.buf = Buffer.alloc(0);
        return out;
    }
}

// ---------------------------------------------------------------- Mumble-Varint (UDP-Sprachpakete, Etappe 2)
/** Mumble-eigene Varint-Kodierung (nicht Protobuf): Länge steckt in den oberen Bits des ersten Bytes */
function mvarintEncode(v) {
    if (!Number.isSafeInteger(v)) throw new ProtoError('Ungültige Zahl.');
    if (v < 0) {   // negativ: ~v (= -v-1); 0..3 passt in ein Byte (111111xx), sonst 111110__ + Varint
        const n = -v - 1;
        if (n <= 3) return Buffer.from([0xfc | n]);
        return Buffer.concat([Buffer.from([0xf8]), mvarintEncode(n)]);
    }
    if (v < 0x80) return Buffer.from([v]);
    if (v < 0x4000) return Buffer.from([0x80 | (v >> 8), v & 0xff]);
    if (v < 0x200000) return Buffer.from([0xc0 | (v >> 16), (v >> 8) & 0xff, v & 0xff]);
    if (v < 0x10000000) return Buffer.from([0xe0 | (v >>> 24), (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff]);
    if (v <= 0xffffffff) { const b = Buffer.alloc(5); b[0] = 0xf0; b.writeUInt32BE(v, 1); return b; }
    const b = Buffer.alloc(9); b[0] = 0xf4; b.writeBigUInt64BE(BigInt(v), 1); return b;
}
/** liefert { value, size } */
function mvarintDecode(buf, off = 0) {
    const need = n => { if (off + n > buf.length) throw new ProtoError('Varint abgeschnitten.'); };
    need(1);
    const c = buf[off];
    if (c < 0x80) return { value: c, size: 1 };
    if (c < 0xc0) { need(2); return { value: ((c & 0x3f) << 8) | buf[off + 1], size: 2 }; }
    if (c < 0xe0) { need(3); return { value: ((c & 0x1f) << 16) | (buf[off + 1] << 8) | buf[off + 2], size: 3 }; }
    if (c < 0xf0) { need(4); return { value: (((c & 0x0f) << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3]) >>> 0, size: 4 }; }
    const k = c & 0xfc;
    if (k === 0xf0) { need(5); return { value: buf.readUInt32BE(off + 1), size: 5 }; }
    if (k === 0xf4) { need(9); const v = buf.readBigUInt64BE(off + 1); if (v > BigInt(Number.MAX_SAFE_INTEGER)) throw new ProtoError('Zahl zu groß.'); return { value: Number(v), size: 9 }; }
    if (k === 0xf8) { const r = mvarintDecode(buf, off + 1); if (r.value < 0) throw new ProtoError('Varint verschachtelt.'); return { value: -r.value - 1, size: 1 + r.size }; }
    return { value: -(c & 0x03) - 1, size: 1 };   // 0xfc: ~xx
}

// ---------------------------------------------------------------- Client
const VERSION = { major: 1, minor: 5, patch: 0 };
const ver1 = v => ((v.major & 0xffff) << 16 | (v.minor & 0xff) << 8 | (v.patch & 0xff)) >>> 0;
const ver2 = v => BigInt(v.major & 0xffff) << 48n | BigInt(v.minor & 0xffff) << 32n | BigInt(v.patch & 0xffff) << 16n;
function verFrom(m) {
    if (m && m.version_v2 !== undefined) { const v = BigInt(m.version_v2); return { major: Number(v >> 48n & 0xffffn), minor: Number(v >> 32n & 0xffffn), patch: Number(v >> 16n & 0xffffn) }; }
    if (m && m.version_v1 !== undefined) return { major: m.version_v1 >>> 16, minor: (m.version_v1 >> 8) & 0xff, patch: m.version_v1 & 0xff };
    return null;
}
const cutS = (s, n) => { s = String(s === undefined || s === null ? '' : s); return s.length > n ? s.slice(0, n) : s; };
const normFp = s => String(s || '').replace(/[^0-9a-f]/gi, '').toLowerCase();

class MumbleClient extends EventEmitter {
    /**
     * @param {object} o
     * @param {string} o.host
     * @param {number} [o.port=64738]
     * @param {string} [o.username]
     * @param {() => Promise<{username?:string,password?:string,tokens?:string[]}>} [o.getCredentials]  vor JEDER Verbindung (frisches Token)
     * @param {string} [o.password]       nur für Tests/eigene Server ohne Token
     * @param {string|Buffer} [o.ca]      zusätzliche vertrauenswürdige CA (Tests)
     * @param {string} [o.fingerprint]    SHA-256 des Server-Zertifikats (angeheftet, für selbstsignierte eigene Server)
     * @param {string} [o.servername]
     * @param {boolean} [o.reconnect=true]
     * @param {number} [o.pingMs=15000] @param {number} [o.timeoutMs=30000]
     * @param {number} [o.backoffMin=1000] @param {number} [o.backoffMax=30000]
     * @param {{release?:string, os?:string, os_version?:string}} [o.info]
     * @param {Function} [o.connect]      Ersatz für tls.connect (Tests)
     */
    constructor(o) {
        super();
        if (!o || !o.host || !/^[a-z0-9.\-[\]:]{1,253}$/i.test(String(o.host))) throw new Error('Ungültige Server-Adresse.');
        const port = o.port === undefined ? 64738 : Number(o.port);
        if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Ungültiger Port.');
        this.o = { reconnect: true, pingMs: 15000, timeoutMs: 30000, backoffMin: 1000, backoffMax: 30000, ...o, port };
        this._password = o.password;   // nie ausgeben
        delete this.o.password;
        this.state = 'idle';
        this.sock = null; this.reader = null; this.timers = {}; this.attempts = 0; this.closing = false;
        this.reset();
    }
    reset() {
        this.session = null; this.channels = new Map(); this.users = new Map(); this.serverVersion = null; this.serverRelease = '';
        this.sync = null; this.config = null; this.codec = null; this.suggest = null; this.crypt = null; this.rtt = null; this.tcpPackets = 0;
    }
    setState(s, extra) { if (this.state === s) return; this.state = s; this.emit('state', s, extra || {}); }

    /** verbinden; löst bei „ready“ auf, schlägt fehl bei Ablehnung/Kick/close() (oder beim ersten Fehler ohne reconnect) */
    connect() {
        if (this.state !== 'idle' && this.state !== 'closed') return this._ready || Promise.resolve();
        this.closing = false; this.attempts = 0;
        this._ready = new Promise((res, rej) => { this._res = res; this._rej = rej; });
        this._ready.catch(() => {});   // nicht abgefangene Ablehnung vermeiden, wenn niemand wartet
        this.open();
        return this._ready;
    }

    async open() {
        this.clearTimers(); this.reset();
        this.setState('connecting');
        let cred = {};
        try { cred = this.o.getCredentials ? (await this.o.getCredentials()) || {} : {}; }
        catch (e) { return this.fail(new Error('Zugang für den Sprachserver nicht erhältlich: ' + cutS(e && e.message, 200)), false); }
        if (this.closing) return;
        const pin = normFp(this.o.fingerprint);
        const opt = { host: this.o.host, port: this.o.port, servername: this.o.servername || (/^[\d.:]+$/.test(this.o.host) ? undefined : this.o.host),
            minVersion: 'TLSv1.2', rejectUnauthorized: !pin,
            lookup: require('./dnsfallback').lookup };   // 9.7.x: DNS-Ausweichweg nur für GhostNode-Namen, Zertifikat/Fingerabdruck bleibt geprüft
        if (this.o.ca) opt.ca = this.o.ca;
        const sock = (this.o.connect || tls.connect)(opt);
        this.sock = sock; this.reader = new FrameReader();
        sock.setNoDelay && sock.setNoDelay(true);
        sock.on('secureConnect', () => {
            if (this.sock !== sock) return;
            if (pin) {
                const c = sock.getPeerCertificate && sock.getPeerCertificate();
                if (!c || normFp(c.fingerprint256) !== pin) { sock.destroy(); return this.fail(new Error('Das Zertifikat des Sprachservers passt nicht zum gespeicherten Fingerabdruck.'), true); }
            }
            this.setState('authenticating');
            this.lastRx = Date.now();
            const info = this.o.info || {};
            this.send('Version', { version_v1: ver1(VERSION), version_v2: ver2(VERSION), release: cutS(info.release || 'VRC Nexus', 50), os: cutS(info.os || process.platform, 50), os_version: cutS(info.os_version || '', 50) });
            const username = cutS(cred.username || this.o.username || '', 128);
            const password = cred.password !== undefined ? String(cred.password) : this._password;
            this.send('Authenticate', { username, password: password || undefined, tokens: Array.isArray(cred.tokens) ? cred.tokens.slice(0, 20).map(t => cutS(t, 200)) : undefined, opus: true, client_type: 0 });
            cred = null;
            this.startPing();
        });
        sock.on('data', chunk => {
            if (this.sock !== sock) return;
            this.lastRx = Date.now();
            let frames;
            try { frames = this.reader.push(chunk); }
            catch (e) { sock.destroy(); return this.fail(new Error('Sprachserver: ' + e.message), true); }
            for (const f of frames) {
                try { this.handle(f); }
                catch (e) { if (e instanceof ProtoError) { sock.destroy(); return this.fail(new Error('Sprachserver: ungültige Nachricht (' + (f.name || f.type) + ').'), true); } throw e; }
                if (this.sock !== sock) return;
            }
        });
        sock.on('error', e => { if (this.sock === sock) this.lastError = this.netMsg(e); });
        sock.on('close', () => {
            if (this.sock !== sock) return;
            this.sock = null; this.clearTimers();
            if (this.closing || this.state === 'closed') return;
            this.fail(new Error(this.lastError || 'Verbindung zum Sprachserver getrennt.'), true);
        });
    }
    netMsg(e) {
        const c = e && e.code;
        if (c === 'ECONNREFUSED') return 'Sprachserver nicht erreichbar (Verbindung abgelehnt).';
        if (c === 'ENOTFOUND' || c === 'EAI_AGAIN') return 'Sprachserver-Adresse nicht gefunden.';
        if (c === 'ETIMEDOUT') return 'Sprachserver antwortet nicht.';
        if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_TLS_CERT/i.test(String(c || '')) || /certificate/i.test(String(e && e.message))) return 'Das Zertifikat des Sprachservers ist nicht vertrauenswürdig.';
        return 'Verbindungsfehler: ' + cutS(c || (e && e.message) || 'unbekannt', 120);
    }

    /** Fehler: retry=true → (wenn erlaubt) neu verbinden, sonst endgültig schließen */
    fail(err, retry) {
        this.clearTimers();
        if (this.sock) { const s = this.sock; this.sock = null; try { s.destroy(); } catch (e) { /* egal */ } }
        this.lastError = err.message;
        this.emit('disconnect', { error: err.message, retry: !!(retry && this.o.reconnect && !this.closing) });
        if (retry && this.o.reconnect && !this.closing) {
            const base = Math.min(this.o.backoffMax, this.o.backoffMin * Math.pow(2, Math.min(this.attempts, 10)));
            const delay = Math.round(base * (0.75 + Math.random() * 0.25));
            this.attempts++;
            this.setState('reconnecting', { in: delay, error: err.message });
            this.timers.retry = setTimeout(() => { this.timers.retry = null; if (!this.closing) this.open(); }, delay);
            if (this.timers.retry.unref) this.timers.retry.unref();
            return;
        }
        this.setState('closed', { error: err.message });
        if (this._rej) { const r = this._rej; this._rej = this._res = null; r(err); }
    }

    close() {
        this.closing = true; this.clearTimers();
        if (this.sock) { const s = this.sock; this.sock = null; try { s.end(); s.destroy(); } catch (e) { /* egal */ } }
        this.setState('closed', {});
        if (this._rej) { const r = this._rej; this._rej = this._res = null; r(new Error('Verbindung beendet.')); }
    }

    clearTimers() { for (const k of Object.keys(this.timers)) { if (this.timers[k]) { clearTimeout(this.timers[k]); clearInterval(this.timers[k]); } this.timers[k] = null; } }
    startPing() {
        this.timers.ping = setInterval(() => {
            if (!this.sock) return;
            if (Date.now() - this.lastRx > this.o.timeoutMs) { this.lastError = 'Sprachserver antwortet nicht mehr (Zeitüberschreitung).'; this.sock.destroy(); return; }
            this.ping();
        }, Math.max(50, Math.min(this.o.pingMs, this.o.timeoutMs / 2)));
        if (this.timers.ping.unref) this.timers.ping.unref();
    }
    /** TCP-Ping; this.pingStats (von der Sprach-Verbindung, Etappe 2) ergänzt good/late/lost/resync/udp_* */
    ping() { this.send('Ping', { ...(this.pingStats ? this.pingStats() : {}), timestamp: Date.now(), tcp_packets: this.tcpPackets, tcp_ping_avg: this.rtt === null ? undefined : this.rtt }); }

    send(name, obj) {
        if (!this.sock || this.sock.destroyed) return false;
        this.sock.write(frame(name, Buffer.isBuffer(obj) ? obj : encode(name, obj || {})));
        return true;
    }

    handle(f) {
        if (f.name === 'UDPTunnel') { this.tcpPackets++; this.emit('tunnel', Buffer.from(f.body)); return; }   // Inhalt = rohes Sprachpaket, kein Protobuf
        if (!f.name || !SCHEMA[f.name]) return;   // nicht benötigte Nachrichten (BanList, ACL, …) ignorieren
        const m = decode(f.name, f.body);
        switch (f.name) {
            case 'Version': this.serverVersion = verFrom(m); this.serverRelease = cutS(m.release, 100); break;
            case 'Reject': {
                const type = REJECT[m.type] || 'None';
                this.emit('reject', { type, reason: cutS(m.reason, 300) });
                this.fail(new Error(REJECT_DE[type] || ('Anmeldung abgelehnt' + (m.reason ? ': ' + cutS(m.reason, 200) : '.'))), false);
                break;
            }
            case 'Ping':
                if (typeof m.timestamp === 'number' && m.timestamp > 0 && m.timestamp <= Date.now()) { this.rtt = Date.now() - m.timestamp; this.emit('ping', this.rtt); }
                break;
            case 'CryptSetup':
                if (m.key) this.crypt = { key: m.key, client_nonce: m.client_nonce || null, server_nonce: m.server_nonce || null };
                else if (this.crypt && m.server_nonce) this.crypt.server_nonce = m.server_nonce;
                this.emit('crypt', this.crypt ? { ...this.crypt } : null, m);
                break;
            case 'CodecVersion': this.codec = m; break;
            case 'ServerConfig': this.config = m; break;
            case 'SuggestConfig': this.suggest = m; this.emit('suggest', m); break;
            case 'ChannelState': this.onChannel(m); break;
            case 'ChannelRemove': if (this.channels.delete(m.channel_id)) this.emit('channelRemove', m.channel_id); break;
            case 'UserState': this.onUser(m); break;
            case 'UserRemove': {
                const u = this.users.get(m.session);
                this.users.delete(m.session);
                const info = { session: m.session, actor: m.actor, reason: cutS(m.reason, 300), ban: !!m.ban };
                this.emit('userRemove', info, u || null);
                if (this.session !== null && m.session === this.session) {
                    this.fail(new Error((m.ban ? 'Vom Sprachserver gebannt' : 'Vom Sprachserver entfernt') + (info.reason ? ': ' + info.reason : '.')), false);
                }
                break;
            }
            case 'ServerSync': {
                this.session = m.session === undefined ? null : m.session;
                this.sync = { max_bandwidth: m.max_bandwidth, welcome_text: cutS(m.welcome_text, TEXT_MAX), permissions: m.permissions };
                this.attempts = 0;
                this.setState('ready');
                this.emit('ready', this.status());
                if (this._res) { const r = this._res; this._res = this._rej = null; r(this.status()); }
                break;
            }
            case 'TextMessage':
                this.emit('text', { actor: m.actor, sessions: m.session || [], channels: m.channel_id || [], trees: m.tree_id || [], message: cutS(m.message, TEXT_MAX) });
                break;
            case 'PermissionDenied':
                this.emit('denied', { permission: m.permission, channel_id: m.channel_id, session: m.session, type: m.type, reason: cutS(m.reason, 300), name: cutS(m.name, NAME_MAX) });
                break;
            default: break;
        }
    }
    onChannel(m) {
        if (m.channel_id === undefined) return;
        let c = this.channels.get(m.channel_id);
        if (!c) {
            if (this.channels.size >= MAX_ITEMS) return;
            c = { id: m.channel_id, parent: null, name: '', description: '', position: 0, links: [], temporary: false, max_users: 0, enter_restricted: false, can_enter: true };
            this.channels.set(m.channel_id, c);
        }
        if (m.parent !== undefined && m.parent !== m.channel_id) c.parent = m.parent;
        if (m.name !== undefined) c.name = cutS(m.name, NAME_MAX);
        if (m.description !== undefined) c.description = cutS(m.description, TEXT_MAX);
        if (m.position !== undefined) c.position = m.position;
        if (m.temporary !== undefined) c.temporary = m.temporary;
        if (m.max_users !== undefined) c.max_users = m.max_users;
        if (m.is_enter_restricted !== undefined) c.enter_restricted = m.is_enter_restricted;
        if (m.can_enter !== undefined) c.can_enter = m.can_enter;
        if (m.links) c.links = m.links.slice(0, 100);
        if (m.links_add) for (const l of m.links_add) if (!c.links.includes(l) && c.links.length < 100) c.links.push(l);
        if (m.links_remove) c.links = c.links.filter(l => !m.links_remove.includes(l));
        this.emit('channel', { ...c });
    }
    onUser(m) {
        if (m.session === undefined) return;
        let u = this.users.get(m.session);
        if (!u) {
            if (this.users.size >= MAX_ITEMS) return;
            u = { session: m.session, name: '', user_id: null, channel_id: 0, mute: false, deaf: false, suppress: false, self_mute: false, self_deaf: false, priority_speaker: false, recording: false, comment: '' };
            this.users.set(m.session, u);
        }
        if (m.name !== undefined) u.name = cutS(m.name, NAME_MAX);
        if (m.user_id !== undefined) u.user_id = m.user_id;
        if (m.channel_id !== undefined) u.channel_id = m.channel_id;
        if (m.comment !== undefined) u.comment = cutS(m.comment, TEXT_MAX);
        for (const k of ['mute', 'deaf', 'suppress', 'self_mute', 'self_deaf', 'priority_speaker', 'recording']) if (m[k] !== undefined) u[k] = m[k];
        this.emit('user', { ...u }, m);
    }

    me() { return this.session === null ? null : this.users.get(this.session) || null; }
    requireReady() { if (this.state !== 'ready' || this.session === null) throw new Error('Nicht mit dem Sprachserver verbunden.'); }
    /** eigenen Kanal wechseln */
    join(channelId) {
        this.requireReady();
        const id = Number(channelId);
        if (!this.channels.has(id)) throw new Error('Diesen Kanal gibt es nicht.');
        return this.send('UserState', { session: this.session, channel_id: id });
    }
    /** eigenes Stummschalten/Taubschalten (taub schließt stumm ein) */
    setSelf({ mute, deaf } = {}) {
        this.requireReady();
        const msg = { session: this.session };
        if (deaf !== undefined) { msg.self_deaf = !!deaf; if (deaf) msg.self_mute = true; }
        if (mute !== undefined) { msg.self_mute = !!mute || !!msg.self_deaf; if (!mute && deaf === undefined) msg.self_deaf = false; }
        return this.send('UserState', msg);
    }
    /** Text an Kanäle und/oder Personen (Klartext; der Server darf HTML erwarten → hier escapen) */
    sendText({ channels, sessions, message }) {
        this.requireReady();
        const text = cutS(message, (this.config && this.config.message_length) || TEXT_MAX).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
        if (!text.trim()) throw new Error('Leere Nachricht.');
        return this.send('TextMessage', { channel_id: (channels || []).map(Number), session: (sessions || []).map(Number), message: text });
    }
    /** rohes Sprachpaket über die TLS-Verbindung (UDPTunnel) */
    sendTunnel(packet) { if (this.state !== 'ready') return false; return this.send('UDPTunnel', Buffer.from(packet)); }

    /** Zustand für Oberfläche/Logs – ohne Passwort und ohne Krypto-Schlüssel */
    status() {
        const me = this.me();
        return {
            state: this.state, host: this.o.host, port: this.o.port, session: this.session, channel: me ? me.channel_id : null,
            self_mute: me ? me.self_mute : false, self_deaf: me ? me.self_deaf : false,
            server: this.serverVersion ? { ...this.serverVersion, release: this.serverRelease } : null,
            welcome: this.sync ? this.sync.welcome_text : '', max_bandwidth: (this.sync && this.sync.max_bandwidth) || (this.config && this.config.max_bandwidth) || 0,
            opus: this.codec ? !!this.codec.opus : null, crypt: !!(this.crypt && this.crypt.key), rtt: this.rtt, error: this.lastError || '',
            channels: [...this.channels.values()].map(c => ({ ...c, links: [...c.links] })), users: [...this.users.values()].map(u => ({ ...u })),
        };
    }
}

module.exports = { SCHEMA, TYPES, TYPE_ID, REJECT, encode, decode, frame, FrameReader, ProtoError, mvarintEncode, mvarintDecode, MumbleClient, VERSION, ver1, ver2, verFrom };
