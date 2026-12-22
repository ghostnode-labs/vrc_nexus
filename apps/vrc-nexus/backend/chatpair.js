// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
/*
 * Kopplung dieser App mit dem Browser-Chat („nexus-pair-v1“, GhostCommunity E5 5.2) – eigene Umsetzung. Die Webseite reicht nur versiegelte
 * Nachrichten weiter (pair_open/put/get/cancel). Die App zeigt den Code, der Browser gibt ihn ein, der Browser zeigt die Zahl und HIER wird
 * sie eingetippt: nur dann bekommt der Browser Zertifikat und Vertrauensliste. Gegenstück: assets/js/gchat-pair.js der Webseite,
 * gemeinsame Vektoren tests/fixtures/chat-e2e-pair.json (Erzeuger tests/tools/pair-vectors.js).
 *
 *   S = 20 Zeichen Crockford-Base32 (100 Bit)
 *   pid = hex(HKDF(S, 32×0, "nexus-pair-v1|pid", 16))          Km = HKDF(S, 32×0, "nexus-pair-v1|mac", 32)
 *   Nachricht i = { b: Base64(JSON), mac: Base64(HMAC(Km, "nexus-pair-v1|m<i>|" + pid + "|" + b)) }
 *   m1 (Browser) { v, uid, ik_dh, ik_sig, spk, name, cb = Base64(SHA-256("nexus-pair-v1|cb" ‖ eB ‖ nB)) }
 *   m2 (App)     { v, uid, ik_dh, ik_sig, spk, name, ea, na }        m3 (Browser) { v, eb, nb }
 *   th = SHA-256("nexus-pair-v1|t|" + b1 + "|" + b2 + "|" + b3)
 *   Kab ‖ Kba ‖ Ks = HKDF(X25519(eA, eB), Salz = Km, "nexus-pair-v1|key|" + hex(th), 96)       Zahl = uint40BE(Ks[0..5]) mod 10^6
 *   m4 (App)     { v, iv, ct }  AES-256-GCM(Kab, AAD "nexus-pair-v1|m4|" + pid) über { v, cert, own, pins, groups, history? }
 *   m5 (Browser) { v, iv, ct }  AES-256-GCM(Kba, AAD "nexus-pair-v1|m5|" + pid) über { ok: 1 }
 *
 * REGEL (strenge Form): m1, m2 und m3 dürfen kein einziges freies Byte haben. Ihr „b“ muss genau Base64(JSON.stringify) der oben genannten
 * Felder in dieser Reihenfolge sein, alle mit dem richtigen Typ, Schlüssel und Zufallswerte als kanonisches Base64 fester Länge. Die Zahl
 * hängt an b1–b3 und cb bindet nur die BYTES von eB und nB: jeder frei wählbare Rest in m3 ließe sich durchprobieren, bis die Zahl passt.
 *
 * Eine neue Kopplung hebt ein früheres „abgelehnt“ für diesen Browser bewusst auf (die Person hat eben selbst die Zahl eingetippt). Bricht
 * die Kopplung danach ab oder scheitert sie, gilt er wieder als abgelehnt; läuft nur die Frist ab, bleibt er bestätigt.
 */
const crypto = require('crypto');
const E = require('./e2ee');
const DevCert = require('./devcert');
const { str, int, cut, UserError } = require('./util');

const P = 'nexus-pair-v1';
const ALPHA = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const TTL_MS = 180000, TRIES = 3, HISTORY_MS = 30 * 86400000;
const PLAIN_MAX = 270000, PINS_MAX = 180000, MSG_MAX = 16384, M4_MAX = 524288;
const UID = /^(?:usr_[0-9a-f-]{36}|[0-9a-z]{10})$/i, DEV = /^[0-9a-f]{16}$/;
const ZERO = Buffer.alloc(32);

const b64 = b => Buffer.from(b).toString('base64');
const sha = b => crypto.createHash('sha256').update(b).digest();
const hmac = (k, s) => crypto.createHmac('sha256', k).update(s).digest();
const hkdf = (ikm, salt, info, len) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from(info), len));
/** streng: nur sauberes Base64 mit genau n Byte, sonst null */
const bytes = (s, n) => { if (typeof s !== 'string') return null; const b = Buffer.from(s, 'base64'); return b.length === n && b.toString('base64') === s ? b : null; };

/** Eingabe (auch mit Trennstrichen, klein, O/I/L) → 20 Zeichen oder '' */
function normalizeCode(text) {
    const s = String(text || '').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
    return /^[0-9A-HJKMNP-TV-Z]{20}$/.test(s) ? s : '';
}
const newCode = () => Array.from(crypto.randomBytes(20), x => ALPHA[x & 31]).join('');
function keys(code) {
    const s = Buffer.from(code, 'ascii');
    return { pid: hkdf(s, ZERO, P + '|pid', 16).toString('hex'), km: hkdf(s, ZERO, P + '|mac', 32) };
}
const macOf = (km, i, pid, b) => hmac(km, P + '|m' + i + '|' + pid + '|' + b);
function wrap(km, i, pid, obj) {
    const b = b64(Buffer.from(JSON.stringify(obj), 'utf8'));
    return JSON.stringify({ b, mac: b64(macOf(km, i, pid, b)) });
}
/** → { b, obj } oder Fehler */
function unwrap(km, i, pid, msg) {
    if (typeof msg !== 'string' || msg.length > (i === 4 ? M4_MAX : MSG_MAX)) throw new Error('mac');
    const m = JSON.parse(msg), mac = bytes(m && m.mac, 32);
    if (!mac || typeof m.b !== 'string' || !crypto.timingSafeEqual(mac, macOf(km, i, pid, m.b))) throw new Error('mac');
    const obj = JSON.parse(Buffer.from(m.b, 'base64').toString('utf8'));
    if (!obj || typeof obj !== 'object' || Array.isArray(obj) || obj.v !== 1) throw new Error('format');
    return { b: m.b, obj };
}
const text = (v, max) => typeof v === 'string' && v.length <= max;
/** die eine erlaubte Schreibweise einer Nachricht 1–3 (bekannte Felder, feste Reihenfolge, richtige Typen) – sonst null */
function canonical(step, x) {
    const key = v => !!bytes(v, 32);
    if (step === 3) return key(x.eb) && key(x.nb) ? { v: 1, eb: x.eb, nb: x.nb } : null;
    const s = x.spk;
    if (!text(x.uid, 64) || !key(x.ik_dh) || !key(x.ik_sig) || !s || !Number.isSafeInteger(s.id) || s.id < 0 || !key(s.pub) || !bytes(s.sig, 64) || !text(x.name, 120)) return null;
    const head = { v: 1, uid: x.uid, ik_dh: x.ik_dh, ik_sig: x.ik_sig, spk: { id: s.id, pub: s.pub, sig: s.sig }, name: x.name };
    if (step === 1) return key(x.cb) ? Object.assign(head, { cb: x.cb }) : null;
    return key(x.ea) && key(x.na) ? Object.assign(head, { ea: x.ea, na: x.na }) : null;
}
/** m = Ergebnis von unwrap(): genau diese Bytes und keine anderen, sonst Fehler */
function strict(step, m) {
    const o = canonical(step, m.obj);
    if (!o || m.b !== b64(Buffer.from(JSON.stringify(o), 'utf8'))) throw new Error('form');
    return o;
}
const commit = (eb, nb) => b64(sha(Buffer.concat([Buffer.from(P + '|cb'), eb, nb])));
function derive(shared, km, b1, b2, b3) {
    const th = sha(Buffer.from(P + '|t|' + b1 + '|' + b2 + '|' + b3));
    const o = hkdf(shared, km, P + '|key|' + th.toString('hex'), 96), ks = o.subarray(64, 96);
    let n = 0;
    for (let i = 0; i < 5; i++) n = n * 256 + ks[i];
    return { th, kab: o.subarray(0, 32), kba: o.subarray(32, 64), ks, number: String(n % 1000000).padStart(6, '0') };
}
function seal(key, step, pid, obj, iv) {
    iv = iv || crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', key, iv);
    c.setAAD(Buffer.from(P + '|m' + step + '|' + pid));
    const ct = Buffer.concat([c.update(Buffer.from(JSON.stringify(obj), 'utf8')), c.final(), c.getAuthTag()]);
    return { v: 1, iv: b64(iv), ct: b64(ct) };
}
function open(key, step, pid, body) {
    const iv = bytes(body && body.iv, 12), ct = Buffer.from(str(body && body.ct), 'base64');
    if (!iv || ct.length < 17) throw new Error('format');
    const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
    d.setAAD(Buffer.from(P + '|m' + step + '|' + pid));
    d.setAuthTag(ct.subarray(ct.length - 16));
    return JSON.parse(Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]).toString('utf8'));
}

/** Adresse des Browser-Chats: feste eigene Unteradresse, nie aus der (Ausweich-)Adresse des Servers abgeleitet. NEXUS_GCHAT_URL nur für
 *  Tests bzw. eigene Server – https, oder http nur auf diesem Rechner */
const CHAT_URL = 'https://dm.ghostnode-labs.dev/gchat.php';
function chatUrl() {
    try {
        const u = new URL(process.env.NEXUS_GCHAT_URL || CHAT_URL);
        if (!u.username && !u.password && !u.hash && (u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname)))) return u.href;
    } catch (e) { /* unbrauchbar */ }
    return CHAT_URL;
}

/** Vertrauensliste EINER Person im Format des Browsers (assets/js/gchat-trust.js) – ohne alles, was nur die App kennt */
function pinRecord(e) {
    const dev = {};
    for (const [id, p] of Object.entries(e.dev || {})) {
        if (!DEV.test(id) || !bytes(p.ik_sig, 32) || !['ok', 'new', 'no'].includes(p.st)) continue;
        const how = ['tofu', 'user', 'cert', 'pair', 'rev'].includes(p.how) ? p.how : 'user';
        dev[id] = Object.assign({ ik_sig: p.ik_sig, ik_dh: bytes(p.ik_dh, 32) ? p.ik_dh : '', st: p.st, how, at: int(p.at) }, how === 'cert' && DEV.test(str(p.by)) ? { by: p.by } : {});
    }
    return Object.assign({ v: 1, verified: !!e.verified, dev }, e.renew ? { renew: true } : {});
}
const size = o => Buffer.byteLength(JSON.stringify(o), 'utf8');

/** Verlauf der letzten 30 Tage, nur Text aus 1:1-Unterhaltungen: neueste zuerst, bis das Maß voll ist */
function historyOf(convs, self, budget, now) {
    const all = [];
    for (const [conv, l] of Object.entries(convs)) {
        if (!UID.test(conv) || conv === self) continue;
        for (const m of l) {
            if (m.sys || m.deleted || m.wait || !m.text || !(int(m.at) >= now - HISTORY_MS)) continue;
            all.push([conv, Object.assign({ id: str(m.id), me: !!m.me, text: str(m.text), at: m.at }, m.reply ? { reply: m.reply } : {}, m.edited ? { edited: m.edited } : {})]);
        }
    }
    all.sort((a, b) => b[1].at - a[1].at);
    const out = {};
    let used = 0;
    for (const [conv, m] of all) {
        used += size(m) + conv.length + 6;
        if (used > budget) break;
        (out[conv] = out[conv] || []).unshift(m);
    }
    return out;
}

class ChatPair {
    /** chat = Chat-Objekt (chat.js); now nur für Tests */
    constructor(chat, now) { this.chat = chat; this.now = now || (() => Date.now()); this.s = null; this.queue = Promise.resolve(); }
    run(fn) { const p = this.queue.then(fn, fn); this.queue = p.then(() => {}, () => {}); return p; }

    /** neuer Code; history = Verlauf mitgeben (Häkchen, Standard aus) */
    start(opts) {
        return this.run(async () => {
            const c = this.chat;
            await this.drop();
            const dev = await c.device(), code = newCode(), k = keys(code);
            try { await c.call('pair_open', { device: dev.id, pid: k.pid }); }
            catch (e) { throw new UserError(e.message || 'Die Kopplung lässt sich gerade nicht beginnen.'); }
            const url = chatUrl() + '#k=' + code;
            this.s = { step: 'code', code, pid: k.pid, km: k.km, url, rows: require('./vrcaccounts').qrMatrix(url), expires: this.now() + TTL_MS, me: c.me().account.vrc_id, dev: dev.id, history: !!(opts && opts.history), tries: 0, error: '' };
            return this.view();
        });
    }
    /** was die Oberfläche zeigt; fragt dabei beim Server nach dem nächsten Schritt */
    state() { return this.run(async () => { await this.tick(); return this.view(); }); }
    view() {
        const s = this.s;
        if (!s) return { step: 'none' };
        const live = ['code', 'connect', 'number', 'sending'].includes(s.step);
        return Object.assign({ step: s.step, expires_in: live ? Math.max(0, Math.ceil((s.expires - this.now()) / 1000)) : 0, history: s.history, error: s.error },
            s.step === 'code' ? { code: s.code.match(/.{5}/g).join('-'), url: s.url, rows: s.rows } : {},
            s.peer ? { name: s.peer.name, device: s.peer.id } : {},
            s.step === 'number' ? { tries_left: TRIES - s.tries } : {},
            s.step === 'done' ? { confirmed: !!s.confirmed, skipped: s.skipped } : {});
    }
    /** beenden: Zeile beim Server weg, Schlüssel dieser Kopplung aus dem Speicher */
    async end(step, error) {
        const s = this.s;
        if (!s || s.closed) return;
        Object.assign(s, { closed: true, step, error: error || '' });
        if (s.trusted && step !== 'done') this.revoke(s);   // abgebrochen oder gescheitert, nachdem die Zahl stimmte: doch nicht vertrauen
        delete s.code; delete s.url; delete s.rows; delete s.km; delete s.k; delete s.eph; delete s.m4;
        try { await this.chat.call('pair_cancel', { pid: s.pid }); } catch (e) { /* läuft von selbst ab */ }
    }
    async drop() { if (this.s && !this.s.closed) await this.end('cancelled'); this.s = null; }
    cancel() { return this.run(async () => { await this.drop(); return { step: 'none' }; }); }

    async tick() {
        const s = this.s;
        if (!s || s.closed) return;
        // nach m4 ist die Vertrauensliste übergeben: fehlt nur die Bestätigung, gilt der Browser trotzdem (Zertifikat)
        if (this.account() !== str(s.me)) return this.end('failed', 'Das Konto hat gewechselt – bitte neu beginnen.');
        if (this.now() >= s.expires) return this.done(false);
        let r;
        try { r = await this.chat.call('pair_get', { pid: s.pid, device: s.dev }); }
        catch (e) {
            // „gibt es nicht“ lange vor der Frist ist kein Fristablauf: dann nach m4 nicht vertrauen
            if (e.code === 'gone' && s.trusted && this.now() < s.expires - 10000) return this.end('failed', 'Die Kopplung wurde beendet, bevor der Browser fertig war – bitte neu koppeln.');
            if (e.code === 'gone' || e.code === 'expired') return this.done(false);
            return;   // Netz oder Anfrage-Grenze: beim nächsten Mal
        }
        const msgs = (r && r.msgs) || {};
        try {
            if (s.step === 'code' && msgs['1']) await this.hello(msgs['1']);
            else if (s.step === 'connect') {
                if (msgs['3']) this.agree(msgs['3']);
                else if (!msgs['2']) await this.put(2, s.m2);   // Antwort ging verloren
            } else if (s.step === 'sending') {
                if (msgs['5']) await this.confirmed(msgs['5']);
                else if (!msgs['4']) await this.put(4, s.m4);
            }
        } catch (e) {
            if (e.net && e.code !== 'used') return;
            await this.end('failed', e.code === 'used' ? 'Dieser Code wurde schon benutzt – bitte neu erzeugen.'
                : 'Die Antwort des Browsers passt nicht zu diesem Code. Zur Sicherheit wurde abgebrochen.');
        }
    }
    account() { try { return str(this.chat.me().account.vrc_id); } catch (e) { return ''; } }
    /** den gekoppelten Browser wieder ablehnen; anderes Konto oder abgemeldet → vormerken, gilt beim nächsten Öffnen dieses Kontos */
    revoke(s) {
        const c = this.chat, later = () => c.app.db.setSetting('chat_pair_revoke:' + s.me, s.peer.id + ' ' + s.peer.ik_sig);
        try {
            if (this.account() !== str(s.me)) return later();
            c.decide(s.me, s.peer.id, false);
            // der Browser hat vielleicht schon alles: beim Server entfernen und den anderen melden
            c.announceRemoval(s.peer.id, s.peer.ik_sig, true);
            c.revTick().catch(() => {});
        } catch (e) { later(); }
    }
    async put(step, msg) { await this.chat.call('pair_put', { pid: this.s.pid, device: this.s.dev, step, msg }); }
    /** ohne Zeile beim Server: nach m4 nur „nicht bestätigt“, sonst abgelaufen */
    async done(confirmed) {
        const s = this.s;
        if (s.step === 'sending' || confirmed) { s.confirmed = confirmed; return this.end('done'); }
        return this.end('expired', 'Der Code ist abgelaufen oder ungültig – bitte neu erzeugen.');
    }

    /** m1 prüfen und mit m2 antworten */
    async hello(msg) {
        const s = this.s, c = this.chat, m1 = unwrap(s.km, 1, s.pid, msg), x = strict(1, m1);
        const bad = () => { throw new Error('m1'); };
        if (x.uid.toLowerCase() !== str(s.me).toLowerCase() || !E.verifySpk(x)) bad();
        const dev = await c.device(), id = E.deviceId(x.ik_sig);
        // nie das eigene Gerät und nie eines, das zu jemand anderem gehört
        if (id === dev.id || Object.entries(c.known()).some(([u, e]) => u !== str(s.me).toLowerCase() && e.dev && e.dev[id] && e.dev[id].how !== 'rev')) bad();
        const ek = crypto.generateKeyPairSync('x25519');
        s.eph = ek.privateKey;
        const m2 = { v: 1, uid: s.me, ik_dh: dev.idDh.pub, ik_sig: dev.idSig.pub, spk: { id: dev.spk.id, pub: dev.spk.pub, sig: dev.spk.sig }, name: 'VRC Nexus',
            ea: b64(Buffer.from(ek.publicKey.export({ type: 'spki', format: 'der' })).subarray(12)), na: b64(crypto.randomBytes(32)) };
        s.peer = { id, ik_dh: x.ik_dh, ik_sig: x.ik_sig, name: cut(str(x.name), 60), cb: x.cb };
        s.b1 = m1.b;
        s.m2 = wrap(s.km, 2, s.pid, m2);
        s.b2 = JSON.parse(s.m2).b;
        s.step = 'connect';
        await this.put(2, s.m2);
    }
    /** m3: Verpflichtung aufdecken, Schlüssel und Zahl rechnen */
    agree(msg) {
        const s = this.s, m3 = unwrap(s.km, 3, s.pid, msg), x = strict(3, m3), eb = bytes(x.eb, 32), nb = bytes(x.nb, 32);
        if (commit(eb, nb) !== s.peer.cb) throw new Error('cb');
        const pub = crypto.createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b656e032100', 'hex'), eb]), format: 'der', type: 'spki' });
        const shared = Buffer.from(crypto.diffieHellman({ privateKey: s.eph, publicKey: pub }));
        if (shared.every(x => x === 0)) throw new Error('dh');
        s.k = derive(shared, s.km, s.b1, s.b2, m3.b);
        delete s.eph;
        s.step = 'number';
    }
    /** die im Browser gezeigte Zahl; erst danach gibt es Zertifikat und Vertrauensliste */
    number(input) {
        return this.run(async () => {
            const s = this.s;
            if (!s || s.step !== 'number') throw new UserError('Gerade wird keine Zahl erwartet – bitte neu beginnen.');
            const n = String(input || '').replace(/[\s-]/g, '');
            if (!/^[0-9]{6}$/.test(n)) throw new UserError('Bitte die sechs Ziffern eintippen.');
            if (this.now() >= s.expires) { await this.done(false); return this.view(); }
            if (n !== s.k.number) {
                if (++s.tries >= TRIES) await this.end('failed', 'Dreimal falsch – zur Sicherheit wurde abgebrochen.');
                else s.error = 'Die Zahl stimmt nicht. Vergleiche sie genau mit der im Browser.';
                return this.view();
            }
            s.error = '';
            const dev = await this.chat.device();
            // dieselbe Prüfung wie in tick(): nie die Liste eines inzwischen angemeldeten anderen Kontos übergeben
            if (this.account() !== str(s.me) || dev.id !== s.dev) { await this.end('failed', 'Das Konto hat gewechselt – bitte neu beginnen.'); return this.view(); }
            s.m4 = wrap(s.km, 4, s.pid, this.handover(dev, s));
            s.step = 'sending';
            this.trustBrowser(s);
            try { await this.put(4, s.m4); }
            catch (e) { if (!e.net || e.code === 'gone' || e.code === 'expired') await this.end('failed', 'Die Übergabe ist nicht angekommen – bitte neu koppeln.'); }
            return this.view();
        });
    }
    /** Inhalt von m4: Zertifikat für den Browser, Vertrauensliste, Gruppen, auf Wunsch der Verlauf – versiegelt */
    handover(dev, s) {
        const c = this.chat, mine = str(s.me).toLowerCase(), now = this.now(), known = c.known();
        const cert = DevCert.make(dev.idSig.priv, dev.id, mine, dev.idSig.pub, s.peer, now);
        const own = pinRecord(c.trust.entry(known, mine));
        delete own.dev[s.peer.id];
        own.dev[dev.id] = { ik_sig: dev.idSig.pub, ik_dh: dev.idDh.pub, st: 'ok', how: 'pair', at: now };
        const plain = { v: 1, cert, own, pins: {}, groups: Object.values(c.groups()).filter(g => !g.left).map(g => ({ id: g.id, name: g.name, admin: g.admin, members: g.members })) };
        if (size(plain) > PINS_MAX) plain.groups = [];
        // zuerst, was die Person selbst entschieden hat (verglichen, abgelehnt, angenommen) – das darf nie wegfallen
        const list = Object.keys(known).filter(u => u !== mine && UID.test(u)).map(u => [u, pinRecord(c.trust.entry(known, u))]).filter(([, r]) => r.verified || Object.keys(r.dev).length);
        const firm = r => (r.verified || Object.values(r.dev).some(p => p.st === 'no' || p.how === 'user') ? 1 : 0);
        list.sort((a, b) => firm(b[1]) - firm(a[1]));
        let used = size(plain);
        s.skipped = 0;
        for (const [u, r] of list) {
            const n = size(r) + u.length + 6;
            if (used + n > PINS_MAX && !(firm(r) && used + n <= PLAIN_MAX)) { s.skipped++; continue; }
            plain.pins[u] = r;
            used += n;
        }
        if (s.history) plain.history = historyOf(c.convs(), mine, PLAIN_MAX - used, now);
        return seal(s.k.kab, 4, s.pid, plain);
    }
    /** der Browser ist jetzt ein bestätigtes eigenes Gerät: Zurückgehaltenes anwenden, Gruppen und Kanäle mit neuen Schlüsseln */
    trustBrowser(s) {
        const c = this.chat, mine = c.me().account.vrc_id;
        c.trust.paired(mine, s.peer.id, s.peer.ik_sig, s.peer.ik_dh);
        c.forgetRemoval(s.peer.id, s.peer.ik_sig);   // eine frühere, noch offene Entfernung darf den eben gekoppelten Browser nicht treffen
        s.trusted = true;
        c.release(mine, s.peer.id, true);
        c.regroup(mine);
    }
    /** m5: der Browser hat alles übernommen */
    async confirmed(msg) {
        const s = this.s, m5 = unwrap(s.km, 5, s.pid, msg);
        const r = open(s.k.kba, 5, s.pid, m5.obj);
        if (!r || r.ok !== 1) throw new Error('m5');
        await this.done(true);
    }
}

module.exports = { ChatPair, normalizeCode, newCode, keys, wrap, unwrap, strict, commit, derive, seal, open, chatUrl, pinRecord, historyOf, TTL_MS };
