'use strict';
/*
 * 9.9 📸 Geteilte Foto-Alben – Ende-zu-Ende verschlüsselt. Eigene Umsetzung auf den VORHANDENEN Bausteinen (keine neue Krypto):
 *   - Primitive nur aus Node-crypto (auf Android über den vorhandenen @noble-Shim): AES-256-GCM, HKDF-SHA256, Ed25519, SHA-256, Zufall.
 *   - Album-Schlüssel (32 Byte Zufall, Kennung „kid“) je Mitglieder-Epoche. Er geht NUR über die vorhandenen 1:1-Sitzungen des
 *     Privat-Chats (X3DH + Double Ratchet bzw. signal-v1, chat.sendPayload) an die aktuellen Mitglieder (alle ihre Geräte) – als
 *     Chat-Steuernachricht {t:"akey"}. Gleiches Muster wie die Sender-Schlüssel der 🔒-Kanäle (roomcrypt.js, 9.5.2).
 *   - Je Bild: pid = 16 Byte Zufall; Bild-Schlüssel + IV = HKDF(Album-Schlüssel, salt = pid, info = „nexus-album-photo-v1|<Album>“),
 *     Metadaten-Schlüssel + IV = HKDF(…, info = „nexus-album-meta-v1|<Album>“) → jedes (Schlüssel, IV)-Paar wird genau einmal benutzt.
 *     AAD = „nexus-album|<Album>|<kid>|<pid>|img|meta“: der Server kann Bilder nicht zwischen Alben oder Schlüsseln vertauschen.
 *   - Metadaten (verschlüsselt): Art, Größe, Zeit, Bildunterschrift, sha256(Bild) und „rs“ = Ed25519-Signatur des GERÄTS (Identitäts-
 *     schlüssel des Privat-Chats) über „nexus-album-v1\n<Album>\n<pid>\n<Zeit>\n<sha256>“ → Melden ohne Bruch der Verschlüsselung
 *     (das meldende Mitglied legt Bild + Signatur vor, die Webseite prüft gegen den öffentlichen Geräte-Schlüssel; wie bei den Kanälen).
 *   - EXIF/GPS/XMP/Text-Blöcke werden VOR dem Verschlüsseln entfernt (stripImage: eigene Leser für PNG, JPEG, WebP; nur Bilddaten bleiben).
 *   - Mitglied entfernt → Epoche ändert sich (Webseite) → das nächste hochladende Gerät erzeugt einen NEUEN Album-Schlüssel und schickt
 *     ihn nur an die verbliebenen Mitglieder: Entfernte lesen keine neuen Bilder. Wer neu dazukommt, bekommt beim nächsten Schlüsselwechsel
 *     (oder auf Anfrage {t:"akreq"}) auch die älteren Schlüssel – ein Album ist eine gemeinsame Sammlung, wie bei geteilten Alben üblich.
 *   - Schutz gegen untergeschobene Schlüssel: empfangene Schlüssel werden nur von eigenen Geräten oder von Personen gespeichert, die laut
 *     Webseite gerade Mitglied des Albums sind. Zum HOCHLADEN benutzt das Gerät einen Schlüssel zudem nur, wenn er zur aktuellen Epoche
 *     gehört und von einem aktuellen Mitglied (laut Webseite) oder einem eigenen Gerät kam – sonst erzeugt es einen eigenen. Zum Lesen werden
 *     bis zu 3 Kandidaten je kid probiert (GCM verwirft falsche).
 *   - Alles liegt verschlüsselt auf dem Gerät (chat.get/put, gleicher Schutz wie die Chat-Schlüssel).
 *   Grenzen (bewusst, wie bei den Kanälen): die Mitgliederliste kommt von der Webseite; wer ein entsperrtes Gerät in die Hand bekommt, sieht
 *   die Bilder. Nie 18+: Alben sind jugendfrei (18+-Bereich bleibt getrennt).
 */
const crypto = require('crypto');
const { str, int, UserError } = require('./util');
const { devSign, devVerify } = require('./roomcrypt');

const CTX = 'nexus-album-v1';
const MAX_CAND = 3, MAX_KEYS = 400, REQ_GAP = 10 * 60000;
const hex = n => crypto.randomBytes(n).toString('hex');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const reportPayload = (album, pid, ts, shaHex) => CTX + '\n' + album + '\n' + pid + '\n' + ts + '\n' + shaHex;
const aadOf = (album, kid, pid, part) => Buffer.from('nexus-album|' + album + '|' + kid + '|' + pid + '|' + part);
function keysFor(k, album, pid, part) {
    const o = Buffer.from(crypto.hkdfSync('sha256', Buffer.from(k, 'base64'), Buffer.from(pid, 'hex'), Buffer.from('nexus-album-' + part + '-v1|' + album), 44));
    return [o.subarray(0, 32), o.subarray(32)];
}
function seal(k, album, kid, pid, part, plain) {
    const [key, iv] = keysFor(k, album, pid, part), c = crypto.createCipheriv('aes-256-gcm', key, iv);
    c.setAAD(aadOf(album, kid, pid, part));
    return Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]);
}
function open(k, album, kid, pid, part, ct) {
    const [key, iv] = keysFor(k, album, pid, part), d = crypto.createDecipheriv('aes-256-gcm', key, iv);
    d.setAAD(aadOf(album, kid, pid, part)); d.setAuthTag(ct.subarray(ct.length - 16));
    return Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
}

// ================= Metadaten entfernen (vor dem Verschlüsseln) =================
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** nur Bild-relevante PNG-Blöcke (kein tEXt/iTXt/zTXt/eXIf/tIME – VRChat schreibt dort Welt und Spieler hinein) */
const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'pHYs', 'bKGD', 'acTL', 'fcTL', 'fdAT']);
function stripPng(b) {
    const out = [PNG_SIG];
    let p = 8, end = false;
    while (p + 12 <= b.length) {
        const len = b.readUInt32BE(p), type = b.toString('latin1', p + 4, p + 8);
        if (p + 12 + len > b.length) throw new UserError('Bild ist beschädigt (PNG).');
        if (PNG_KEEP.has(type)) out.push(b.subarray(p, p + 12 + len));
        p += 12 + len;
        if (type === 'IEND') { end = true; break; }   // alles danach (angehängte Daten) fällt weg
    }
    if (!end) throw new UserError('Bild ist beschädigt (PNG ohne Ende).');
    return Buffer.concat(out);
}
/** JPEG: APP0 (JFIF), APP2 nur ICC-Profil, APP14 (Adobe-Farbraum) und die Bild-Segmente bleiben; EXIF/XMP (APP1), Kommentare und alle
 *  übrigen APPn fallen weg, ebenso alles nach EOI. Entropie-kodierte Daten werden bis zum nächsten echten Marker kopiert. */
function stripJpeg(b) {
    if (b[0] !== 0xff || b[1] !== 0xd8) throw new UserError('Bild ist beschädigt (JPEG).');
    const out = [Buffer.from([0xff, 0xd8])];
    let p = 2;
    const keepApp = (m, seg) => m === 0xe0 || m === 0xee || (m === 0xe2 && seg.toString('latin1', 4, 16) === 'ICC_PROFILE\0');
    while (p + 4 <= b.length) {
        if (b[p] !== 0xff) throw new UserError('Bild ist beschädigt (JPEG).');
        const m = b[p + 1];
        if (m === 0xff) { p++; continue; }   // Füllbytes
        if (m === 0xd9) { out.push(Buffer.from([0xff, 0xd9])); return Buffer.concat(out); }
        if (m >= 0xd0 && m <= 0xd7) { out.push(b.subarray(p, p + 2)); p += 2; continue; }
        const len = b.readUInt16BE(p + 2);
        if (len < 2 || p + 2 + len > b.length) throw new UserError('Bild ist beschädigt (JPEG).');
        const seg = b.subarray(p, p + 2 + len);
        const app = (m >= 0xe0 && m <= 0xef) || m === 0xfe;
        if (!app || keepApp(m, seg)) out.push(seg);
        p += 2 + len;
        if (m === 0xda) {   // Scan: Daten bis zum nächsten Marker (nicht FF00, nicht RSTn)
            let q = p;
            while (q + 1 < b.length && !(b[q] === 0xff && b[q + 1] !== 0x00 && !(b[q + 1] >= 0xd0 && b[q + 1] <= 0xd7) && b[q + 1] !== 0xff)) q++;
            out.push(b.subarray(p, q)); p = q;
        }
    }
    throw new UserError('Bild ist beschädigt (JPEG ohne Ende).');
}
/** WebP: EXIF- und XMP-Blöcke weg, Kennzeichen im VP8X-Kopf löschen */
function stripWebp(b) {
    const out = [];
    let p = 12;
    while (p + 8 <= b.length) {
        const type = b.toString('latin1', p, p + 4), len = b.readUInt32LE(p + 4), full = 8 + len + (len & 1);
        if (p + 8 + len > b.length) throw new UserError('Bild ist beschädigt (WebP).');
        if (['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF', 'ICCP'].includes(type)) {
            const c = Buffer.from(b.subarray(p, Math.min(b.length, p + full)));
            if (type === 'VP8X') c[8] &= ~0x0c;   // EXIF (0x08) + XMP (0x04)
            out.push(c.length === full ? c : Buffer.concat([c, Buffer.alloc(full - c.length)]));
        }
        p += full;
    }
    const body = Buffer.concat(out), head = Buffer.alloc(12);
    head.write('RIFF', 0, 'latin1'); head.writeUInt32LE(4 + body.length, 4); head.write('WEBP', 8, 'latin1');
    return Buffer.concat([head, body]);
}
/** Art erkennen (erste Bytes, nie Dateiname) und Metadaten entfernen → { buf, mime } */
function stripImage(buf) {
    const b = Buffer.from(buf || []);
    if (b.length >= 8 && b.subarray(0, 8).equals(PNG_SIG)) return { buf: stripPng(b), mime: 'image/png' };
    if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { buf: stripJpeg(b), mime: 'image/jpeg' };
    if (b.length >= 16 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return { buf: stripWebp(b), mime: 'image/webp' };
    throw new UserError('Nur PNG, JPEG oder WebP.');
}

// ================= Schlüssel + Ver-/Entschlüsselung =================
class AlbumCrypt {
    /** chat = { me, key, get, put, device, sendPayload }; call(a, body) = JSON an nexusalbum.php; bin(a, body) = Chiffretext (Buffer) */
    constructor(chat, call, bin) { this.chat = chat; this.call = call; this.bin = bin; this.asked = new Map(); this.answered = new Map(); }
    me() { return str(this.chat.me().account.vrc_id).toLowerCase(); }
    state() { return this.chat.get(this.chat.key('al_state'), { albums: {} }); }
    save(s) { this.chat.put(this.chat.key('al_state'), s); }
    album(s, id) { s.albums[id] = s.albums[id] || { keys: {} }; return s.albums[id]; }
    /** Schlüssel merken: je kid bis zu 3 verschiedene Kandidaten (ein falscher kann einen echten nie verdrängen) */
    addKey(s, id, kid, k, from, epoch, mine) {
        if (!/^[0-9a-f]{16}$/.test(kid) || Buffer.from(str(k), 'base64').length !== 32) return false;
        const a = this.album(s, id), l = a.keys[kid] = a.keys[kid] || [];
        const have = l.find(x => x.k === k);
        if (have) { if (mine) have.mine = true; return false; }
        if (l.length >= MAX_CAND) return false;
        l.push({ k, from: str(from).toLowerCase(), epoch: str(epoch), at: Date.now(), mine: !!mine });
        const ks = Object.keys(a.keys); if (ks.length > MAX_KEYS) for (const x of ks.sort((p, q) => a.keys[p][0].at - a.keys[q][0].at).slice(0, ks.length - MAX_KEYS)) delete a.keys[x];
        return true;
    }
    /** eingehende Chat-Steuernachricht (nur über 1:1-E2E von „from“) → Promise (Anzahl übernommener/gesendeter Schlüssel) */
    onPayload(from, p) {
        const id = int(p.album);
        if (!(id > 0)) return Promise.resolve(0);
        if (p.t === 'akey') return this.takeKeys(from, id, Array.isArray(p.keys) ? p.keys.slice(0, MAX_KEYS) : []).catch(() => 0);
        if (p.t === 'akreq') return this.answer(from, id, Array.isArray(p.kids) ? p.kids.map(str).slice(0, MAX_KEYS) : []).catch(() => 0);
        return Promise.resolve(0);
    }
    /** empfangene Schlüssel speichern – von eigenen Geräten sofort, von anderen nur, wenn sie laut Webseite gerade Mitglied des Albums sind
     *  (so kann niemand von außen den Schlüsselspeicher mit falschen Schlüsseln füllen und echte verdrängen) */
    async takeKeys(from, id, keys) {
        from = str(from).toLowerCase();
        const mine = from === this.me();
        if (!keys.length) return 0;
        if (!mine) { const info = await this.call('members', { album: id }); if (!info.members.some(m => m.vrc_id === from)) return 0; }
        const s = this.state(); let n = 0;
        for (const x of keys) if (x && this.addKey(s, id, str(x.kid), str(x.k), from, str(x.epoch), mine)) n++;
        if (n) this.save(s);
        return n;
    }
    /** Schlüssel-Anfrage beantworten – nur wenn „from“ laut Webseite gerade Mitglied ist, nur die erfragten kids */
    async answer(from, id, kids) {
        from = str(from).toLowerCase();
        const k = from + '|' + id, last = this.answered.get(k) || 0;
        if (Date.now() - last < REQ_GAP || from === this.me()) return 0;
        this.answered.set(k, Date.now());
        const info = await this.call('members', { album: id });
        if (!info.members.some(m => m.vrc_id === from)) return 0;   // nicht (mehr) Mitglied → nichts
        const a = this.state().albums[id]; if (!a) return 0;
        const keys = [];
        for (const kid of kids) for (const c of a.keys[kid] || []) keys.push({ kid, k: c.k, epoch: c.epoch });
        if (!keys.length) return 0;
        await this.chat.sendPayload(from, { t: 'akey', id: hex(8), at: Date.now(), album: id, keys });
        return keys.length;
    }
    /** fehlende Schlüssel bei den Autor:innen der Bilder erfragen (je Person höchstens alle 10 Minuten) */
    async request(id, missing) {
        const out = [];
        for (const [author, kids] of Object.entries(missing)) {
            const k = author + '|' + id;
            if (author === this.me() || Date.now() - (this.asked.get(k) || 0) < REQ_GAP) continue;
            this.asked.set(k, Date.now());
            try { await this.chat.sendPayload(author, { t: 'akreq', id: hex(8), at: Date.now(), album: id, kids: [...kids].slice(0, MAX_KEYS) }); out.push(author); } catch (e) { /* ohne Chat */ }
        }
        return out;
    }
    /** Schlüssel zum Hochladen: einer zur aktuellen Epoche von mir oder einem aktuellen Mitglied – sonst neu erzeugen und verteilen */
    async ensure(id, force) {
        const info = await this.call('members', { album: id });
        const me = this.me(), members = new Set(info.members.map(m => m.vrc_id));
        let s = this.state(); const a = this.album(s, id);
        if (!force) {
            const ok = Object.entries(a.keys).map(([kid, l]) => [kid, l.find(c => c.epoch === info.epoch && (c.mine || c.from === me || members.has(c.from)))]).filter(x => x[1])
                .sort((x, y) => (y[1].mine - x[1].mine) || (y[1].at - x[1].at))[0];
            if (ok) return { info, kid: ok[0], k: ok[1].k, skipped: [] };
        }
        const kid = hex(8), k = crypto.randomBytes(32).toString('base64');
        this.addKey(s, id, kid, k, me, info.epoch, true);
        this.save(s);
        s = this.state();
        // an alle aktuellen Mitglieder: der neue Schlüssel + die älteren dieses Albums (Neue sehen die Sammlung, Entfernte nichts Neues)
        const keys = [{ kid, k, epoch: info.epoch }];
        for (const [x, l] of Object.entries(s.albums[id].keys)) if (x !== kid) for (const c of l) keys.push({ kid: x, k: c.k, epoch: c.epoch });
        const skipped = [];
        for (const m of info.members) {
            if (m.vrc_id === me) continue;
            if (!(m.devices || []).length) { skipped.push(m.vrc_id); continue; }
            try { await this.chat.sendPayload(m.vrc_id, { t: 'akey', id: hex(8), at: Date.now(), album: id, keys: keys.slice(0, MAX_KEYS) }); } catch (e) { skipped.push(m.vrc_id); }
        }
        return { info, kid, k, skipped };
    }
    /** Bild bereinigen, verschlüsseln, hochladen. Rückgabe { id, pid, skipped } */
    async upload(id, raw, caption, retry) {
        const clean = stripImage(raw);
        const { info, kid, k, skipped } = await this.ensure(id, !!retry);
        const dev = await this.chat.device();
        const pid = hex(16), at = Date.now(), h = sha(clean.buf);
        const meta = { v: 1, mime: clean.mime, size: clean.buf.length, at, cap: str(caption).slice(0, 500), sha: h, dev: dev.id, rs: devSign(dev.idSig.priv, reportPayload(id, pid, at, h)) };
        const ct = seal(k, id, kid, pid, 'photo', clean.buf);
        const mct = seal(k, id, kid, pid, 'meta', Buffer.from(JSON.stringify(meta), 'utf8'));
        try {
            const d = await this.call('put', { album: id, pid, kid, epoch: info.epoch, dev: dev.id, ct: ct.toString('base64'), meta: mct.toString('base64') });
            return { id: d.id, pid, skipped, bytes: clean.buf.length };
        } catch (e) {
            if (!retry && /epoch/.test(String(e.message))) return this.upload(id, raw, caption, true);   // Mitglieder gerade geändert → neuer Schlüssel
            throw e;
        }
    }
    /** mit allen Kandidaten eines kid probieren */
    tryOpen(s, id, row, part, ct) {
        for (const c of ((s.albums[id] || {}).keys || {})[row.kid] || []) { try { return open(c.k, id, row.kid, row.pid, part, ct); } catch (e) { /* nächster */ } }
        return null;
    }
    /** Bilderliste entschlüsseln (Metadaten + Signaturprüfung); fehlende Schlüssel werden bei den Autor:innen erfragt */
    async photos(id, opts = {}) {
        const [d, info] = await Promise.all([this.call('photos', { album: id, before: int(opts.before) }), this.call('members', { album: id })]);
        const devs = {}; for (const m of info.members) devs[m.vrc_id] = m.devices || [];
        const s = this.state(), missing = {};
        const items = d.items.map(row => {
            const base = { id: row.id, author: row.author, created: row.created, size: row.size };
            const plain = this.tryOpen(s, id, row, 'meta', Buffer.from(str(row.meta), 'base64'));
            if (!plain) { (missing[row.author] = missing[row.author] || new Set()).add(row.kid); return Object.assign(base, { pending: true }); }
            let m; try { m = JSON.parse(plain.toString('utf8')); } catch (e) { return Object.assign(base, { broken: 'Metadaten unlesbar' }); }
            const dv = (devs[row.author] || []).find(x => x.device === row.device);
            const verified = !!dv && devVerify(dv.ik_sig, reportPayload(id, row.pid, int(m.at), str(m.sha)), m.rs);
            return Object.assign(base, { mime: str(m.mime), at: int(m.at), cap: str(m.cap), verified });
        });
        const asked = opts.noRequest ? [] : await this.request(id, missing);
        return { album: d.album, items, members: info.members.map(m => ({ vrc_id: m.vrc_id, name: m.name || '', devices: (m.devices || []).length })), epoch: info.epoch, asked, me: this.me() };
    }
    /** ein Bild laden + entschlüsseln + Hash prüfen → { mime, body, meta } */
    async image(id, photo) {
        const d = await this.call('photos', { album: id });
        const row = d.items.find(x => x.id === int(photo));
        if (!row) throw new UserError('Bild nicht gefunden.');
        const s = this.state();
        const mp = this.tryOpen(s, id, row, 'meta', Buffer.from(str(row.meta), 'base64'));
        if (!mp) throw new UserError('Schlüssel für dieses Bild fehlt noch.');
        const meta = JSON.parse(mp.toString('utf8'));
        const body = this.tryOpen(s, id, row, 'photo', await this.bin('get', { album: id, photo: row.id }));
        if (!body) throw new UserError('Bild lässt sich nicht entschlüsseln.');
        if (sha(body) !== str(meta.sha)) throw new UserError('Bild wurde verändert (Prüfsumme passt nicht).');
        return { mime: ['image/png', 'image/jpeg', 'image/webp'].includes(meta.mime) ? meta.mime : 'application/octet-stream', body, meta, row };
    }
    /** nachprüfbare Meldung: NUR dieses eine entschlüsselte Bild + Signatur der Autorin/des Autors gehen an die Webseite */
    async report(id, photo, reason) {
        const r = await this.image(id, photo);
        if (r.row.author === this.me()) throw new UserError('Eigene Bilder kannst du nicht melden – lösche sie einfach.');
        return this.call('report', { album: id, photo: r.row.id, plain: r.body.toString('base64'), ts: int(r.meta.at), rsig: str(r.meta.rs), reason: str(reason).slice(0, 300) });
    }
    forget(id) { const s = this.state(); delete s.albums[id]; this.save(s); }
}

// ================= Anbindung an die App (nexusalbum.php) =================
const BASE = () => (process.env.NEXUS_ALBUM_BASE || process.env.NEXUS_COMM_BASE || process.env.NEXUS_ACCT_BASE || process.env.NEXUS_RELAY_BASE || require('./servers').nexus()).replace(/\/+$/, '');
const KINDS = ['friends', 'club', 'event'];

class Albums {
    constructor(app) {
        this.app = app; this.cache = new Map();
        const c = () => app.chat;
        this.crypt = new AlbumCrypt({ me: () => c().me(), key: k => c().key(k), get: (k, d) => c().get(k, d), put: (k, v) => c().put(k, v), device: () => c().device(), sendPayload: (u, p) => c().sendPayload(u, p) },
            (a, b) => this.call(a, b), (a, b) => this.bin(a, b));
    }
    auth() { return this.app.comm.auth(); }
    async raw(a, body) {
        let r;
        try { r = await fetch(BASE() + '/nexusalbum.php?a=' + a, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({}, body || {}, this.auth())), signal: AbortSignal.timeout(60000) }); }
        catch (e) { if (e instanceof UserError) throw e; throw new UserError('GhostNode-Webseite nicht erreichbar.'); }
        if (r.status === 401 && this.app.account) { if (this.app.account.expired) this.app.account.expired(); else this.app.account.refresh(true).catch(() => {}); }
        return r;
    }
    async call(a, body) {
        const r = await this.raw(a, body);
        const d = await require('./servers').readJson(r, 'nexusalbum.php');
        if (!r.ok || d.error) throw new UserError(str(d.error) || 'Fehler ' + r.status + '.');
        return d;
    }
    async bin(a, body) {
        const r = await this.raw(a, body);
        if (!r.ok || !/octet-stream/.test(r.headers.get('content-type') || '')) { let m = ''; try { m = str((await r.json()).error); } catch (e) { /* binär */ } throw new UserError(m || 'Bild nicht gefunden.'); }
        return Buffer.from(await r.arrayBuffer());
    }
    /** Bild für die Oberfläche: nexus.php?alimg=<album>:<bild> – entschlüsselt, kurz im Arbeitsspeicher */
    async image(ref) {
        const m = /^(\d{1,9}):(\d{1,12})$/.exec(str(ref));
        if (!m) return { status: 404, headers: {}, body: '' };
        const k = m[1] + ':' + m[2];
        let c = this.cache.get(k);
        if (!c) {
            try { const r = await this.crypt.image(int(m[1]), int(m[2])); c = { mime: r.mime, body: r.body }; } catch (e) { return { status: 404, headers: {}, body: '' }; }
            this.cache.set(k, c);
            if (this.cache.size > 40) this.cache.delete(this.cache.keys().next().value);
        }
        return { status: 200, headers: { 'Content-Type': c.mime, 'Cache-Control': 'no-store' }, body: c.body };
    }
    async action(act, input, files) {
        const i = input || {}, album = int(i.album);
        switch (act) {
            case 'al_list': return this.call('list', {});
            case 'al_targets': return this.call('targets', {});
            case 'al_create': {
                const kind = KINDS.includes(str(i.kind)) ? str(i.kind) : 'friends';
                const members = str(i.members).split(/[\s,;]+/).map(x => x.trim().toLowerCase()).filter(x => /^(?:usr_[0-9a-f-]{36}|[0-9a-z]{10})$/.test(x)).slice(0, 100);
                return this.call('create', { name: str(i.name).slice(0, 80), kind, club: int(i.club), event: int(i.event), members });
            }
            case 'al_photos': return this.crypt.photos(album, { before: int(i.before) });
            case 'al_upload': {
                const f = files && files.file;
                if (!f || !f.buffer || !f.buffer.length) throw new UserError('Kein Bild gewählt.');
                if (f.buffer.length > 25 * 1048576) throw new UserError('Bild zu groß.');
                const r = await this.crypt.upload(album, Buffer.from(f.buffer), str(i.caption));
                return Object.assign(r, { msg: '🔒 Bild verschlüsselt hochgeladen (Metadaten wie Ort/EXIF entfernt).' + (r.skipped.length ? ' ' + r.skipped.length + ' Mitglied(er) ohne eingerichteten Privat-Chat sehen es erst später.' : '') });
            }
            case 'al_invite': return this.call('invite', { album, vrc_id: str(i.vrc_id).trim().toLowerCase() });
            case 'al_remove': return this.call('remove', { album, vrc_id: str(i.vrc_id).trim().toLowerCase() });
            case 'al_leave': { const r = await this.call('leave', { album }); this.crypt.forget(album); return r; }
            case 'al_delete': { const r = await this.call('delete', { album }); this.crypt.forget(album); return r; }
            case 'al_photo_delete': { this.cache.delete(album + ':' + int(i.photo)); return this.call('photo_delete', { album, photo: int(i.photo) }); }
            case 'al_report': return this.crypt.report(album, int(i.photo), str(i.reason));
            case 'al_reports': return this.call('reports', { album });
            case 'al_report_resolve': return this.call('report_resolve', { id: int(i.id), do: str(i.do) === 'delete' ? 'delete' : 'keep' });
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { Albums, AlbumCrypt, stripImage, reportPayload };
