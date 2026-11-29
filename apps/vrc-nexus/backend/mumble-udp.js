'use strict';
/*
 * Voice 2.0 – Etappe 2: Sprach-Transport (eigene Umsetzung, siehe docs/VOICE2-PLAN.md).
 *  • OCB2-AES128 nach der veröffentlichten OCB2-Beschreibung (Rogaway); AES-128 aus Node-`crypto` nur als Blockchiffre.
 *    Schutz gegen den XEX*-Angriff auf OCB2 (IACR ePrint 2019/311): ein vorletzter Klartext-Block, dessen erste 15 Byte
 *    null sind, wird beim Verschlüsseln verändert (Bit 0 von Byte 0) und beim Entschlüsseln abgelehnt.
 *  • CryptState: 16-Byte-Nonce als Zähler (Little Endian), 4-Byte-Kopf (niedrigstes Nonce-Byte + 3 Byte Tag),
 *    Fenster für verspätete Pakete, Schutz gegen Wiederholung, Statistik good/late/lost/resync.
 *  • Sprachpakete: Altformat (bis 1.4: Kopf-Byte Typ<<5|Ziel, Mumble-Varints) und Protobuf-UDP (ab 1.5, Typ-Byte 0/1).
 *  • VoiceTransport: UDP (verschlüsselt) mit Ping-Prüfung; fällt UDP aus oder ist gesperrt → UDPTunnel über TLS.
 * Kein Code aus anderen Mumble-Clients/-Bibliotheken.
 */
const crypto = require('crypto');
const dgramMod = require('dgram');
const { EventEmitter } = require('events');
const M = require('./mumble');

const BLOCK = 16;
const LATE_WINDOW = 30;      // so viele Pakete zurück wird ein verspätetes Paket noch angenommen
const HISTORY = 256;         // so viele zuletzt angenommene Zähler werden für den Wiederholungsschutz gemerkt
const MAX_UDP = 1024;        // 1020 Byte Sprachpaket + 4 Byte Kopf
const MAX_OPUS = 0x1fff;
const MASK128 = (1n << 128n) - 1n;

// ---------------------------------------------------------------- AES-Blockchiffre
class Aes128 {
    constructor(key) {
        if (!Buffer.isBuffer(key) || key.length !== 16) throw new Error('Schlüssel muss 16 Byte haben.');
        this.e = crypto.createCipheriv('aes-128-ecb', key, null); this.e.setAutoPadding(false);
        this.d = crypto.createDecipheriv('aes-128-ecb', key, null); this.d.setAutoPadding(false);
    }
    enc(b) { return this.e.update(b); }
    dec(b) { return this.d.update(b); }
}
const xor = (a, b) => { const o = Buffer.allocUnsafe(BLOCK); for (let i = 0; i < BLOCK; i++) o[i] = a[i] ^ b[i]; return o; };
const xorInto = (a, b) => { for (let i = 0; i < BLOCK; i++) a[i] ^= b[i]; };
/** Multiplikation mit x in GF(2^128) (Big Endian, Polynom x^128 + x^7 + x^2 + x + 1) – in place */
function times2(b) {
    const carry = b[0] >> 7;
    for (let i = 0; i < BLOCK - 1; i++) b[i] = ((b[i] << 1) | (b[i + 1] >> 7)) & 0xff;
    b[BLOCK - 1] = ((b[BLOCK - 1] << 1) & 0xff) ^ (carry ? 0x87 : 0);
}
function times3(b) { const t = Buffer.from(b); times2(b); xorInto(b, t); }
const zero15 = b => { for (let i = 0; i < BLOCK - 1; i++) if (b[i]) return false; return true; };
const lenBlock = bytes => { const t = Buffer.alloc(BLOCK); t.writeUInt32BE(bytes * 8, 12); return t; };

/**
 * OCB2 verschlüsseln. @returns {{ cipher: Buffer, tag: Buffer }} (Tag 16 Byte)
 * @param {Aes128} aes @param {Buffer} plain @param {Buffer} nonce 16 Byte @param {boolean} [guard=true] XEX*-Schutz
 */
function ocbEncrypt(aes, plain, nonce, guard = true) {
    const delta = aes.enc(Buffer.from(nonce)), sum = Buffer.alloc(BLOCK), out = Buffer.alloc(plain.length);
    let off = 0;
    while (plain.length - off > BLOCK) {
        let blk = plain.subarray(off, off + BLOCK);
        if (guard && plain.length - off - BLOCK <= BLOCK && zero15(blk)) { blk = Buffer.from(blk); blk[0] ^= 1; }
        times2(delta);
        xor(aes.enc(xor(blk, delta)), delta).copy(out, off);
        xorInto(sum, blk);
        off += BLOCK;
    }
    times2(delta);
    const rem = plain.length - off;
    const pad = aes.enc(xor(lenBlock(rem), delta));
    const t = Buffer.from(pad); plain.copy(t, 0, off);   // letzter Klartext + Rest des Pads
    xorInto(sum, t);
    for (let i = 0; i < rem; i++) out[off + i] = plain[off + i] ^ pad[i];
    times3(delta);
    return { cipher: out, tag: aes.enc(xor(delta, sum)) };
}

/** OCB2 entschlüsseln. @returns {{ plain: Buffer, tag: Buffer, ok: boolean }} ok=false → XEX*-Muster (ablehnen) */
function ocbDecrypt(aes, cipher, nonce) {
    const delta = aes.enc(Buffer.from(nonce)), sum = Buffer.alloc(BLOCK), out = Buffer.alloc(cipher.length);
    let off = 0, ok = true;
    while (cipher.length - off > BLOCK) {
        times2(delta);
        const p = xor(aes.dec(xor(cipher.subarray(off, off + BLOCK), delta)), delta);
        if (cipher.length - off - BLOCK <= BLOCK && zero15(p)) ok = false;
        p.copy(out, off);
        xorInto(sum, p);
        off += BLOCK;
    }
    times2(delta);
    const rem = cipher.length - off;
    const pad = aes.enc(xor(lenBlock(rem), delta));
    for (let i = 0; i < rem; i++) out[off + i] = cipher[off + i] ^ pad[i];
    const t = Buffer.from(pad); out.copy(t, 0, off);
    xorInto(sum, t);
    times3(delta);
    return { plain: out, tag: aes.enc(xor(delta, sum)), ok };
}

// ---------------------------------------------------------------- CryptState
const toBig = b => { let v = 0n; for (let i = BLOCK - 1; i >= 0; i--) v = (v << 8n) | BigInt(b[i]); return v; };   // Little Endian
const fromBig = v => { const b = Buffer.alloc(BLOCK); v &= MASK128; for (let i = 0; i < BLOCK; i++) { b[i] = Number(v & 0xffn); v >>= 8n; } return b; };

class CryptState {
    /** @param {{server?: boolean}} [o] server=true: Rollen der Nonces getauscht (nur für den Test-Server) */
    constructor(o = {}) { this.server = !!o.server; this.aes = null; this.resetStats(); }
    resetStats() { this.good = 0; this.late = 0; this.lost = 0; this.resync = 0; this.lastGood = 0; }
    get ready() { return !!this.aes; }
    /** Schlüssel + Nonces aus CryptSetup (je 16 Byte) */
    setKey(key, clientNonce, serverNonce) {
        for (const b of [key, clientNonce, serverNonce]) if (!Buffer.isBuffer(b) || b.length !== BLOCK) throw new Error('CryptSetup: Schlüssel/Nonce muss 16 Byte haben.');
        this.aes = new Aes128(key);
        const [tx, rx] = this.server ? [serverNonce, clientNonce] : [clientNonce, serverNonce];
        this.tx = toBig(tx); this.rx = toBig(rx); this.seen = new Set();
        this.resetStats(); this.lastGood = Date.now();
    }
    /** neue Gegen-Nonce (Resync vom Server) */
    setDecryptNonce(n) { if (!this.aes || !Buffer.isBuffer(n) || n.length !== BLOCK) return false; this.rx = toBig(n); this.seen = new Set(); this.resync++; return true; }
    /** eigene Nonce (für die Antwort auf eine Resync-Anfrage des Servers) */
    encryptNonce() { return this.aes ? fromBig(this.tx) : null; }
    encrypt(plain) {
        if (!this.aes) throw new Error('Keine Verschlüsselung eingerichtet.');
        this.tx = (this.tx + 1n) & MASK128;
        const nonce = fromBig(this.tx), { cipher, tag } = ocbEncrypt(this.aes, plain, nonce);
        const out = Buffer.allocUnsafe(4 + cipher.length);
        out[0] = nonce[0]; tag.copy(out, 1, 0, 3); cipher.copy(out, 4);
        return out;
    }
    /** @returns {Buffer|null} null = abgelehnt (Tag falsch, Wiederholung, zu alt, XEX*-Muster) */
    decrypt(pkt) {
        if (!this.aes || !Buffer.isBuffer(pkt) || pkt.length < 4) return null;
        const low = Number(this.rx & 0xffn), diff = (pkt[0] - low + 256) % 256;
        let cand, forward;
        if (diff === 0) return null;                                   // gleicher Zähler wie zuletzt → Wiederholung
        if (diff < 128) { cand = this.rx + BigInt(diff); forward = true; }
        else if (256 - diff < LATE_WINDOW) { cand = this.rx - BigInt(256 - diff); forward = false; }
        else return null;
        cand &= MASK128;
        if (this.seen.has(cand)) return null;
        const { plain, tag, ok } = ocbDecrypt(this.aes, pkt.subarray(4), fromBig(cand));
        if (!ok || !crypto.timingSafeEqual(tag.subarray(0, 3), pkt.subarray(1, 4))) return null;
        this.seen.add(cand);
        if (forward) {
            this.lost += diff - 1; this.rx = cand;
            if (this.seen.size > HISTORY) for (const s of this.seen) if (this.rx - s >= BigInt(HISTORY) || s > this.rx) this.seen.delete(s);
        } else { this.late++; if (this.lost > 0) this.lost--; }
        this.good++; this.lastGood = Date.now();
        return plain;
    }
    stats() { return { good: this.good, late: this.late, lost: this.lost, resync: this.resync }; }
}

// ---------------------------------------------------------------- Sprachpakete
const TYPE_PING_LEGACY = 1, TYPE_OPUS_LEGACY = 4, PB_AUDIO = 0, PB_PING = 1;

/** Sprachpaket kodieren. fmt 'pb' (ab 1.5) oder 'legacy'. Vom Client zum Server ohne Sitzung; mit session = Server-Richtung (Tests). */
function encodeAudio(fmt, { target = 0, frame = 0, opus, terminator = false, session, context, positional }) {
    if (!Buffer.isBuffer(opus) || opus.length > MAX_OPUS) throw new Error('Ungültiges Opus-Paket.');
    if (fmt === 'pb') {
        const m = { frame_number: frame, opus_data: opus, is_terminator: terminator || undefined };
        if (session !== undefined) { m.sender_session = session; m.context = context || 0; } else m.target = target;
        if (positional) m.positional_data = positional.slice(0, 3);
        return Buffer.concat([Buffer.from([PB_AUDIO]), M.encode('UdpAudio', m)]);
    }
    const parts = [Buffer.from([(TYPE_OPUS_LEGACY << 5) | ((session !== undefined ? context || 0 : target) & 0x1f)])];
    if (session !== undefined) parts.push(M.mvarintEncode(session));
    parts.push(M.mvarintEncode(frame), M.mvarintEncode(opus.length | (terminator ? 0x2000 : 0)), opus);
    if (positional) { const p = Buffer.alloc(12); positional.slice(0, 3).forEach((v, i) => p.writeFloatLE(v, i * 4)); parts.push(p); }   // unsicher: Byte-Reihenfolge im Altformat
    return Buffer.concat(parts);
}
function encodePing(fmt, timestamp) {
    if (fmt === 'pb') return Buffer.concat([Buffer.from([PB_PING]), M.encode('UdpPing', { timestamp })]);
    return Buffer.concat([Buffer.from([TYPE_PING_LEGACY << 5]), M.mvarintEncode(timestamp)]);
}
/**
 * Sprachpaket lesen – Format wird am ersten Byte erkannt. fromServer: Pakete vom Server tragen die Sitzung des Sprechers.
 * @returns {null|{kind:'ping', fmt, timestamp}|{kind:'audio', fmt, session, target, frame, opus, terminator, positional}}
 */
function decodeVoice(buf, fromServer = true) {
    if (!Buffer.isBuffer(buf) || !buf.length || buf.length > MAX_UDP) return null;
    try {
        const h = buf[0];
        if (h === PB_AUDIO || h === PB_PING) {
            if (h === PB_PING) { const p = M.decode('UdpPing', buf.subarray(1)); return { kind: 'ping', fmt: 'pb', timestamp: p.timestamp || 0, info: p }; }
            const a = M.decode('UdpAudio', buf.subarray(1));
            if (!a.opus_data || a.opus_data.length > MAX_OPUS) return null;
            return { kind: 'audio', fmt: 'pb', session: fromServer ? a.sender_session : undefined, target: fromServer ? a.context || 0 : a.target || 0,
                frame: typeof a.frame_number === 'bigint' ? Number(a.frame_number & 0x1fffffffffffffn) : a.frame_number || 0, opus: a.opus_data, terminator: !!a.is_terminator,
                positional: a.positional_data && a.positional_data.length >= 3 ? a.positional_data.slice(0, 3) : null, volume: a.volume_adjustment || 0 };
        }
        const type = h >> 5;
        if (type === TYPE_PING_LEGACY) return { kind: 'ping', fmt: 'legacy', timestamp: M.mvarintDecode(buf, 1).value };
        if (type !== TYPE_OPUS_LEGACY) return null;   // CELT/Speex werden nicht unterstützt
        let off = 1, session;
        if (fromServer) { const s = M.mvarintDecode(buf, off); session = s.value; off += s.size; }
        const seq = M.mvarintDecode(buf, off); off += seq.size;
        const hd = M.mvarintDecode(buf, off); off += hd.size;
        if (hd.value < 0 || seq.value < 0 || (session !== undefined && session < 0)) return null;
        const len = hd.value & MAX_OPUS;
        if (off + len > buf.length) return null;
        const opus = Buffer.from(buf.subarray(off, off + len)); off += len;
        const positional = buf.length - off >= 12 ? [0, 4, 8].map(i => buf.readFloatLE(off + i)) : null;
        return { kind: 'audio', fmt: 'legacy', session, target: h & 0x1f, frame: seq.value, opus, terminator: !!(hd.value & 0x2000), positional, volume: 0 };
    } catch (e) { return null; }
}

// ---------------------------------------------------------------- Transport
class VoiceTransport extends EventEmitter {
    /**
     * @param {import('./mumble').MumbleClient} client
     * @param {object} [o]
     * @param {boolean} [o.udp=true]        UDP versuchen (aus = immer Tunnel)
     * @param {number} [o.udpPort]          Standard: Port der Steuerverbindung
     * @param {number} [o.pingMs=5000]      UDP-Ping-Abstand
     * @param {number} [o.udpTimeoutMs]     ohne UDP-Antwort so lange → Tunnel (Standard 3 × pingMs)
     * @param {number} [o.resyncMs=5000]    Pakete kommen an, aber nichts lässt sich entschlüsseln → Resync anfordern
     * @param {object} [o.dgram]            Ersatz für das dgram-Modul (Tests)
     */
    constructor(client, o = {}) {
        super();
        this.c = client;
        this.o = { udp: true, pingMs: 5000, resyncMs: 5000, dgram: dgramMod, ...o };
        if (!this.o.udpTimeoutMs) this.o.udpTimeoutMs = this.o.pingMs * 3;
        this.crypt = new CryptState();
        this.mode = 'tunnel'; this.sock = null; this.timer = null; this.lastUdpRx = 0; this.lastFailAt = 0; this.badSince = 0; this.lastResyncReq = 0;
        this.udpRtt = null; this.udpIn = 0; this.udpOut = 0; this.tcpIn = 0; this.tcpOut = 0;
        this.handlers = {
            crypt: (st, raw) => this.onCrypt(raw || {}),
            tunnel: b => this.onPacket(b, 'tcp'),
            state: s => { if (s === 'ready') this.open(); else this.closeUdp(); },
        };
        for (const [k, f] of Object.entries(this.handlers)) client.on(k, f);
        client.pingStats = () => this.pingStats();
        if (client.crypt && client.crypt.key) this.onCrypt(client.crypt);
        if (client.state === 'ready') this.open();
    }
    /** Format der Sprachpakete: ab Server 1.5 Protobuf, sonst Altformat */
    get fmt() {
        const v = this.c.serverVersion;
        return v && (v.major > 1 || (v.major === 1 && v.minor >= 5)) ? 'pb' : 'legacy';
    }
    onCrypt(raw) {
        const has = k => Buffer.isBuffer(raw[k]) && raw[k].length > 0;
        if (has('key')) {
            try { this.crypt.setKey(raw.key, raw.client_nonce, raw.server_nonce); this.emit('crypt', true); }
            catch (e) { this.crypt = new CryptState(); this.emit('warn', e.message); }
            return;
        }
        if (has('server_nonce')) { if (this.crypt.setDecryptNonce(raw.server_nonce)) { this.badSince = 0; this.emit('resync'); } return; }
        // leere Nachricht = Server bittet um unsere Nonce
        const n = this.crypt.encryptNonce();
        if (n) this.c.send('CryptSetup', { client_nonce: n });
    }
    open() {
        if (!this.o.udp || this.sock || !this.crypt.ready) { this.startTimer(); return; }
        const host = this.c.o.host, port = this.o.udpPort || this.c.o.port;
        const fam = host.includes(':') ? 'udp6' : 'udp4';
        let s;
        try { s = this.o.dgram.createSocket(fam); } catch (e) { this.emit('warn', 'UDP nicht verfügbar.'); return; }
        this.sock = s;
        s.on('error', () => { if (this.sock === s) { this.closeUdp(); this.setMode('tunnel'); } });
        s.on('message', (msg, rinfo) => { if (this.sock === s && rinfo && rinfo.port === port) this.onUdp(msg); });
        s.connect(port, host, err => { if (err || this.sock !== s) return; this.udpPing(); });
        this.startTimer();
    }
    startTimer() {
        if (this.timer) return;
        this.timer = setInterval(() => this.tick(), this.o.pingMs);
        if (this.timer.unref) this.timer.unref();
    }
    tick() {
        if (this.c.state !== 'ready') return;
        if (!this.sock && this.o.udp && this.crypt.ready) this.open();
        this.udpPing();
        if (this.mode === 'udp' && Date.now() - this.lastUdpRx > this.o.udpTimeoutMs) this.setMode('tunnel');
        // es kommt etwas an, aber nichts lässt sich entschlüsseln → Resync anfordern (höchstens alle resyncMs)
        if (this.badSince && Date.now() - this.badSince > this.o.resyncMs && Date.now() - this.lastResyncReq > this.o.resyncMs) {
            this.lastResyncReq = Date.now(); this.c.send('CryptSetup', {}); this.emit('resyncRequest');
        }
    }
    udpPing() {
        if (!this.sock || !this.crypt.ready) return;
        this.sendUdp(encodePing(this.fmt, Date.now()));
    }
    sendUdp(plain) {
        try { this.sock.send(this.crypt.encrypt(plain)); this.udpOut++; return true; } catch (e) { return false; }
    }
    setMode(m) { if (this.mode === m) return; this.mode = m; this.emit('mode', m); }
    onUdp(msg) {
        if (msg.length > MAX_UDP) return;
        const plain = this.crypt.decrypt(msg);
        if (!plain) { if (!this.badSince) this.badSince = Date.now(); return; }
        this.badSince = 0; this.udpIn++; this.lastUdpRx = Date.now();
        this.onPacket(plain, 'udp');
    }
    onPacket(buf, via) {
        const p = decodeVoice(buf, true);
        if (!p) return;
        if (via === 'tcp') this.tcpIn++;
        if (p.kind === 'ping') {
            if (via === 'udp') {
                const ts = Number(p.timestamp);
                if (ts > 0 && ts <= Date.now()) this.udpRtt = Date.now() - ts;
                if (this.o.udp) this.setMode('udp');
            }
            return;
        }
        if (p.session === undefined) return;
        this.emit('audio', { session: p.session, frame: p.frame, opus: p.opus, terminator: p.terminator, target: p.target, positional: p.positional, volume: p.volume, via });
    }
    /** eigenes Opus-Paket senden (UDP wenn bestätigt, sonst Tunnel). @returns {'udp'|'tcp'|false} */
    sendAudio({ opus, frame, terminator = false, target = 0, positional }) {
        if (this.c.state !== 'ready') return false;
        if (!Buffer.isBuffer(opus) || opus.length > 1000) throw new Error('Opus-Paket zu groß.');
        if (!Number.isInteger(target) || target < 0 || target > 31) throw new Error('Ungültiges Sprachziel.');
        const pkt = encodeAudio(this.fmt, { opus, frame: Math.max(0, Math.floor(frame) || 0), terminator, target, positional });
        if (this.mode === 'udp' && this.sock && this.sendUdp(pkt)) return 'udp';
        if (this.c.sendTunnel(pkt)) { this.tcpOut++; return 'tcp'; }
        return false;
    }
    pingStats() {
        const s = this.crypt.stats();
        return { ...s, udp_packets: this.udpIn, udp_ping_avg: this.udpRtt === null ? undefined : this.udpRtt };
    }
    status() { return { mode: this.mode, fmt: this.fmt, udp_rtt: this.udpRtt, udp_in: this.udpIn, udp_out: this.udpOut, tcp_in: this.tcpIn, tcp_out: this.tcpOut, ...this.crypt.stats() }; }
    closeUdp() { if (this.sock) { const s = this.sock; this.sock = null; try { s.close(); } catch (e) { /* egal */ } } this.setMode('tunnel'); }
    stop() {
        if (this.timer) { clearInterval(this.timer); this.timer = null; }
        this.closeUdp();
        for (const [k, f] of Object.entries(this.handlers)) this.c.removeListener(k, f);
        if (this.c.pingStats) this.c.pingStats = null;
    }
}

module.exports = { Aes128, ocbEncrypt, ocbDecrypt, times2, CryptState, encodeAudio, encodePing, decodeVoice, VoiceTransport };
