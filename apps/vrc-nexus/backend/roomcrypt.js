'use strict';
/*
 * 9.5 🔒 verschlüsselte Kanäle (Chaträume) – eigene Umsetzung auf den vorhandenen Bausteinen des Gruppen-Chats (chat.js, Megolm-Prinzip):
 *   - Jedes Gerät hat je Kanal eine Sender-Sitzung: Kettenschlüssel ck + Index + eigener Ed25519-Schlüssel der Sitzung.
 *     Nachrichtenschlüssel = HMAC(ck, 0x01), weiter mit ck = HMAC(ck, 0x02); AES-256-GCM (Schlüssel/IV per HKDF), AAD = Kanal|Sitzung|Index.
 *   - Sender-Schlüssel gehen NUR über die vorhandenen 1:1-Sitzungen (X3DH + Double Ratchet bzw. signal-v1) an die aktuellen Mitglieder
 *     (alle ihre Geräte) – als Chat-Steuernachricht {t:"rkey"}. Die Webseite sieht davon nichts.
 *   - Neue Sender-Sitzung bei jeder Änderung der Mitgliederliste (Epoche von der Webseite), nach 100 Nachrichten oder 7 Tagen:
 *     Entfernte bekommen die neue Kette nie → sie lesen nichts Neues mit. Wer neu dazukommt, bekommt nur Ketten ab jetzt
 *     (Verlauf ab Beitritt; zusätzlich liefert die Webseite älteren Chiffretext gar nicht aus).
 *   - Jede Nachricht trägt zusätzlich „rs“: Ed25519-Signatur des GERÄTS (Identitätsschlüssel aus dem Privat-Chat) über
 *     „nexus-room-v1\n<Kanal>\n<mid>\n<ts>\n<sha256(Text)>“. Damit kann ein Mitglied eine Nachricht nachprüfbar melden, ohne dass die
 *     Webseite je Schlüssel oder Klartext anderer Nachrichten sieht; Empfänger prüfen rs beim Entschlüsseln (Manipulation → Warnung).
 *   - Alles liegt verschlüsselt auf dem Gerät (chat.get/put, gleicher Schutz wie die Chat-Schlüssel). Für den Verlauf bleibt der
 *     Anfang jeder empfangenen Kette gespeichert (wie bei Megolm) – Grenze: wer ein entsperrtes Gerät in die Hand bekommt, liest den Verlauf.
 * Protokoll und Bedrohungsmodell: docs/chatrooms.md.
 */
const crypto = require('crypto');
const { gNewSession, ghmac, gKeys, gSign, gVerify } = require('./chat');
const { str, int, UserError } = require('./util');

const ROTATE_N = 100, ROTATE_MS = 7 * 86400000, MAX_STEPS = 2000, KEEP_CACHE = 2000;
const CTX = 'nexus-room-v1';
const RAW_E = Buffer.from('302a300506032b6570032100', 'hex');
const rid = () => crypto.randomBytes(8).toString('hex');
const sha = t => crypto.createHash('sha256').update(String(t), 'utf8').digest('hex');
const reportPayload = (room, mid, ts, text) => CTX + '\n' + room + '\n' + mid + '\n' + ts + '\n' + sha(text);
const aadOf = (room, sid, i) => Buffer.from('nexus-room|' + room + '|' + sid + '|' + i);
function devSign(privB64, data) { return crypto.sign(null, Buffer.from(data), crypto.createPrivateKey({ key: Buffer.from(privB64, 'base64'), format: 'der', type: 'pkcs8' })).toString('base64'); }
function devVerify(pubB64, data, sig) {
    try { const raw = Buffer.from(str(pubB64), 'base64'); if (raw.length !== 32) return false; return crypto.verify(null, Buffer.from(data), crypto.createPublicKey({ key: Buffer.concat([RAW_E, raw]), format: 'der', type: 'spki' }), Buffer.from(str(sig), 'base64')); }
    catch (e) { return false; }
}
/** Nachrichtenschlüssel an Index i aus dem gespeicherten Ketten-Anfang (ck0 bei idx0) */
function keyAt(peer, i) {
    if (i < peer.idx0 || i - peer.idx0 > MAX_STEPS) throw new Error('Schlüssel für diese Nachricht fehlt.');
    let ck = Buffer.from(peer.ck0, 'base64');
    for (let k = peer.idx0; k < i; k++) ck = ghmac(ck, 2);
    return ghmac(ck, 1);
}
function seal(mk, aad, obj) {
    const [key, iv] = gKeys(mk), c = crypto.createCipheriv('aes-256-gcm', key, iv); c.setAAD(aad);
    return Buffer.concat([c.update(Buffer.from(JSON.stringify(obj), 'utf8')), c.final(), c.getAuthTag()]);
}
function open(mk, aad, ct) {
    const [key, iv] = gKeys(mk), d = crypto.createDecipheriv('aes-256-gcm', key, iv);
    d.setAAD(aad); d.setAuthTag(ct.subarray(ct.length - 16));
    return JSON.parse(Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]).toString('utf8'));
}

class RoomCrypt {
    /** call(a, body) = Anfrage an nexuscomm.php; chat = Chat-Objekt (Gerät, 1:1-Versand, verschlüsselter Speicher) */
    constructor(chat, call) { this.chat = chat; this.call = call; }
    me() { return this.chat.me().account.vrc_id; }
    state() { return this.chat.get(this.chat.key('rc_state'), { rooms: {} }); }
    save(s) { this.chat.put(this.chat.key('rc_state'), s); }
    room(s, id) { s.rooms[id] = s.rooms[id] || { my: null, peers: {}, cache: {} }; return s.rooms[id]; }
    /** eingehender Sender-Schlüssel (nur über 1:1-E2E von „from“) */
    onKey(from, p) {
        const room = int(p.room), sid = str(p.sid);
        if (!(room > 0) || !/^[0-9a-f]{16}$/.test(sid) || Buffer.from(str(p.ck), 'base64').length !== 32 || Buffer.from(str(p.sigPub), 'base64').length !== 32) return false;
        const s = this.state(), r = this.room(s, room), k = str(from).toLowerCase() + '|' + sid;
        if (!r.peers[k]) r.peers[k] = { ck0: str(p.ck), idx0: Math.max(0, int(p.idx)), sigPub: str(p.sigPub), dev: str(p.dev), epoch: str(p.epoch), at: Date.now() };
        const ks = Object.keys(r.peers); if (ks.length > 500) for (const x of ks.sort((a, b) => r.peers[a].at - r.peers[b].at).slice(0, ks.length - 500)) delete r.peers[x];
        this.save(s);
        return true;
    }
    /** eigene Sender-Sitzung prüfen/erneuern und an die aktuellen Mitglieder verteilen. Rückgabe: { info, skipped } */
    async ensure(roomId, force) {
        const info = await this.call('enc_members', { room: roomId });
        const mine = this.me(), dev = await this.chat.device();
        let s = this.state(), r = this.room(s, roomId);
        const m = r.my;
        if (!force && m && m.epoch === info.epoch && m.count < ROTATE_N && Date.now() - m.created < ROTATE_MS) return { info, dev, skipped: [] };
        const n = gNewSession();
        r.my = { sid: n.sid, ck: n.ck, idx: 0, count: 0, created: Date.now(), epoch: info.epoch, sigPriv: n.sigPriv, sigPub: n.sigPub };
        r.peers[mine + '|' + n.sid] = { ck0: n.ck, idx0: 0, sigPub: n.sigPub, dev: dev.id, epoch: info.epoch, at: Date.now() };   // eigene Nachrichten später lesbar
        this.save(s);
        const skipped = [];
        const payload = { t: 'rkey', room: roomId, sid: n.sid, ck: n.ck, idx: 0, sigPub: n.sigPub, epoch: info.epoch, dev: dev.id };
        const others = info.members.map(x => x.vrc_id).filter(v => v !== mine);
        for (const u of others) {
            if (!(info.members.find(x => x.vrc_id === u) || {}).devices?.length) { skipped.push(u); continue; }
            try { await this.chat.sendPayload(u, Object.assign({ id: rid(), at: Date.now() }, payload)); } catch (e) { skipped.push(u); }
        }
        return { info, dev, skipped };
    }
    /** verschlüsselt senden: {t:"msg"|"edit"|"react", text, ref, emoji, reply} */
    async send(roomId, body, retry) {
        const { info, dev, skipped } = await this.ensure(roomId, !!retry);
        const s = this.state(), r = this.room(s, roomId), my = r.my;
        const mid = rid(), at = Date.now(), text = str(body.text).slice(0, 4000);
        const msg = { t: ['edit', 'react'].includes(body.t) ? body.t : 'msg', mid, at, text, dev: dev.id };
        if (body.ref) msg.ref = str(body.ref).slice(0, 16);
        if (body.reply) msg.reply = str(body.reply).slice(0, 16);
        if (body.emoji) msg.emoji = str(body.emoji).slice(0, 8);
        msg.rs = devSign(dev.idSig.priv, reportPayload(roomId, mid, at, text));
        const ck = Buffer.from(my.ck, 'base64'), aad = aadOf(roomId, my.sid, my.idx);
        const ct = seal(ghmac(ck, 1), aad, msg);
        const env = { v: 1, s: my.sid, i: my.idx, c: ct.toString('base64'), sig: gSign(my.sigPriv, Buffer.concat([aad, ct])) };
        my.ck = ghmac(ck, 2).toString('base64'); my.idx++; my.count++;
        this.save(s);
        if (this.chat.keep) await this.chat.keep();   // Kettenstand erst auf die Platte, dann senden (db.js keep)
        try {
            const d = await this.call('enc_post', { room: roomId, mid, dev: dev.id, env, epoch: info.epoch });
            const s2 = this.state(); this.room(s2, roomId).cache[d.id] = Object.assign({ id: d.id, author: this.me(), created: d.created, verified: true }, msg); this.save(s2);
            return { id: d.id, mid, skipped };
        } catch (e) {
            if (!retry && /epoch/.test(String(e.message))) return this.send(roomId, body, true);   // Mitglieder gerade geändert → neue Kette, nochmal
            throw e;
        }
    }
    /** eine Zeile vom Server entschlüsseln (mit Zwischenspeicher). devs = {vrc_id: [{device, ik_sig}]} für die Absender-Signatur */
    decryptRow(roomId, row, devs, st) {
        const r = this.room(st, roomId);
        if (row.deleted) { delete r.cache[row.id]; return { id: row.id, author: row.author, created: row.created, deleted: true }; }
        if (r.cache[row.id]) return r.cache[row.id];
        const env = row.env || {}, author = str(row.author).toLowerCase();
        const peer = r.peers[author + '|' + str(env.s)];
        if (!peer) return { id: row.id, author, created: row.created, pending: true };
        const i = int(env.i), ct = Buffer.from(str(env.c), 'base64'), aad = aadOf(roomId, str(env.s), i);
        if (ct.length < 17 || !gVerify(peer.sigPub, Buffer.concat([aad, ct]), env.sig)) return { id: row.id, author, created: row.created, broken: 'Signatur der Sitzung ungültig' };
        let p;
        try { p = open(keyAt(peer, i), aad, ct); } catch (e) { return { id: row.id, author, created: row.created, broken: e.message }; }
        if (str(p.mid) !== str(row.mid)) return { id: row.id, author, created: row.created, broken: 'Nachrichten-ID passt nicht' };
        const d = ((devs || {})[author] || []).find(x => x.device === row.device);
        const verified = !!d && devVerify(d.ik_sig, reportPayload(roomId, p.mid, int(p.at), str(p.text)), p.rs);
        const out = { id: row.id, author, created: row.created, t: p.t, mid: p.mid, at: int(p.at), text: str(p.text), ref: p.ref || '', reply: p.reply || '', emoji: p.emoji || '', rs: str(p.rs), verified };
        r.cache[row.id] = out;
        const ks = Object.keys(r.cache); if (ks.length > KEEP_CACHE) for (const k of ks.slice(0, ks.length - KEEP_CACHE)) delete r.cache[k];
        return out;
    }
    /** Verlauf holen + entschlüsseln; Bearbeitungen/Reaktionen werden auf die Nachricht angewendet */
    async history(roomId, opts = {}) {
        const [h, info] = await Promise.all([this.call('enc_history', { room: roomId, before: int(opts.before), quiet: opts.quiet ? 1 : 0 }), this.call('enc_members', { room: roomId })]);
        const devs = {}; for (const m of info.members) devs[m.vrc_id] = m.devices;
        const st = this.state();
        const rows = h.items.map(x => this.decryptRow(roomId, x, devs, st));
        this.save(st);
        return { items: RoomCrypt.fold(rows), members: info.members.map(m => ({ vrc_id: m.vrc_id, devices: m.devices.length })), epoch: info.epoch };
    }
    /** Steuernachrichten (edit/react) auf Nachrichten anwenden – Bearbeiten nur durch dieselbe Person */
    static fold(rows) {
        const byMid = {}, out = [];
        for (const m of rows) if (!m.t || m.t === 'msg') { const o = Object.assign({ reacts: {} }, m); if (m.mid) byMid[m.mid] = o; out.push(o); }
        for (const m of rows) {
            if (m.t === 'edit' && byMid[m.ref] && byMid[m.ref].author === m.author) { byMid[m.ref].text = m.text; byMid[m.ref].edited = m.at; }
            if (m.t === 'react' && byMid[m.ref] && m.emoji) { const r = byMid[m.ref].reacts; const who = r[m.emoji] = r[m.emoji] || []; const i = who.indexOf(m.author); if (i >= 0) who.splice(i, 1); else who.push(m.author); if (!who.length) delete r[m.emoji]; }
        }
        return out;
    }
    /** nachprüfbare Meldung: entschlüsselter Text + Signatur des Absenders gehen an die Webseite (nur diese eine Nachricht) */
    async report(roomId, id, reason) {
        const st = this.state(), m = this.room(st, roomId).cache[int(id)];
        if (!m || !m.rs) throw new UserError('Nachricht nicht entschlüsselt – Melden geht nur mit lesbaren Nachrichten.');
        return this.call('enc_report', { room: roomId, id: int(id), text: m.text, ts: m.at, rsig: m.rs, reason: str(reason).slice(0, 300) });
    }
    forget(roomId) { const s = this.state(); delete s.rooms[roomId]; this.save(s); }
}

module.exports = { RoomCrypt, reportPayload, devVerify, devSign, keyAt };
