'use strict';
/*
 * 9.9 📸 Geteilte Foto-Alben – Ende-zu-Ende verschlüsselt (Format 2, nach der unabhängigen Krypto-Prüfung). Eigene Umsetzung auf den
 * VORHANDENEN Bausteinen (keine neue Krypto): AES-256-GCM, HKDF-SHA256, HMAC-SHA256, Ed25519, SHA-256 aus Node-crypto (Android: @noble-Shim).
 *   - Sender-Schlüssel (Muster der Sender Keys / 🔒-Kanäle aus 9.5.2): JEDES Mitglied verschlüsselt seine Bilder nur mit einem EIGENEN Schlüssel
 *     (32 Byte Zufall). Er gilt für genau eine Generation „gen“ + Mitgliederliste; ändert sich eins davon, erzeugt das Gerät einen neuen.
 *     Fremde oder weitergereichte Schlüssel dienen nur zum LESEN – zum Hochladen werden sie nie benutzt (Prüfbefund H2).
 *   - kid = HMAC-SHA256(Schlüssel, „nexus-album-kid“)[0..16 Hex]: die Kennung ist kryptografisch an den Schlüssel gebunden. Ein Schlüssel,
 *     dessen kid nicht passt, wird sofort verworfen; je kid gibt es genau einen Schlüssel (Prüfbefund M1, auch gegen „unsichtbare Salamander“
 *     bei AES-GCM, das selbst nicht an den Schlüssel bindet).
 *   - Verteilung NUR über die vorhandenen 1:1-Sitzungen des Privat-Chats (X3DH + Double Ratchet bzw. signal-v1, chat.sendPayload) an die aktuellen
 *     Mitglieder: {t:"akey"} mit dem neuen eigenen Schlüssel und – nur zum Lesen – den älteren Schlüsseln dieses Albums (eine gemeinsame Sammlung:
 *     Neue sehen auch ältere Bilder). Angenommen werden Schlüssel nur von eigenen Geräten oder von Personen, die laut Webseite gerade Mitglied sind.
 *     Fehlende Schlüssel erfragt das Gerät bei der Autorin/dem Autor ({t:"akreq"}); geantwortet wird nur aktuellen Mitgliedern.
 *   - Generation (Prüfbefund H1): die Webseite erhöht gen bei JEDER Änderung der Mitgliederliste. Die App rechnet die Epoche aus gen + Liste
 *     nach, merkt sich das höchste gen je Album und lehnt eine kleinere ab; zusätzlich vergleicht sie die Liste selbst mit der ihres Schlüssels.
 *   - Je Bild: pid = 16 Byte Zufall; Bild- und Metadaten-Schlüssel + IV = HKDF(Sender-Schlüssel, salt = pid, info = „nexus-album2-<teil>|<Album>“),
 *     jedes (Schlüssel, IV)-Paar genau einmal. AAD = „nexus-album2|<Album>|<kid>|<pid>|<teil>“ (keine Vertauschung zwischen Alben/Schlüsseln).
 *   - Metadaten (verschlüsselt): Art, Größe, Zeit, Bildunterschrift, sha256(Bild), Gerät und „rs“ = Ed25519-Signatur des Geräts (Identitäts-
 *     schlüssel des Privat-Chats) über „nexus-album-v1\n<Album>\n<pid>\n<Zeit>\n<sha256>“ → Melden ohne Bruch der Verschlüsselung.
 *   - EXIF/GPS/XMP/ICC/Text/Vorschaubilder entfernt die App VOR dem Verschlüsseln (Positivliste je Format, siehe stripImage).
 *   - Freundes-Alben: Eingeladene bekommen Schlüssel erst, wenn sie in der App annehmen (Webseite). Die App merkt sich die bekannte Mitgliederliste
 *     und meldet Neue sichtbar („Neu im Album: …“).
 *   Grenzen (bewusst, wie bei den Kanälen): die Mitgliederliste kommt von der Webseite (neue Mitglieder werden aber angezeigt); wer ein entsperrtes
 *   Gerät in die Hand bekommt, sieht die Bilder. Nie 18+: Alben sind jugendfrei (18+-Bereich bleibt getrennt).
 */
const crypto = require('crypto');
const { str, int, clip, UserError } = require('./util');
const { devSign, devVerify, trustedDevices, noteMembers, noteUnlisted, sendUnverified, memberHints, shownText, deviceKey, reportBody, NOPROOF } = require('./roomcrypt');
const { ChatTrust } = require('./chattrust');

const CTX = 'nexus-album-v1';   // Text der Melde-Signatur (gleich auf der Webseite, inc/modules/albums.php)
const FMT = 2;
const MAX_KEYS = 2000, REQ_GAP = 10 * 60000, REPORT_MS = 86400000;
const UNUSED_FROM = 600;              // nie benutzte Schlüssel je Absender-Person und Album
const CHUNK = 200, BATCH = 20, PAUSE = 20000, IDLE = 5, NET_STOP = 3;   // Schlüssel je Nachricht (Briefkasten: 30 000 Zeichen) · Nachrichten je Schub · Pause dazwischen
const chunks = l => Array.from({ length: Math.ceil(l.length / CHUNK) }, (_, i) => l.slice(i * CHUNK, (i + 1) * CHUNK));
const KID_RE = /^[0-9a-f]{16}$/, PID_RE = /^[0-9a-f]{32}$/, UID_RE = /^(?:usr_[0-9a-f-]{36}|[0-9a-z]{10})$/;
const hex = n => crypto.randomBytes(n).toString('hex');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const kidOf = k => crypto.createHmac('sha256', Buffer.from(str(k), 'base64')).update('nexus-album-kid').digest('hex').slice(0, 16);
const listHash = ids => sha(Buffer.from(ids.join(','), 'utf8')).slice(0, 32);
const epochOf = (album, gen, ids) => sha(Buffer.from('nexus-album-epoch|' + album + '|' + gen + '|' + ids.join(','), 'utf8')).slice(0, 32);   // wie al_epoch (PHP)
const reportPayload = (album, pid, ts, shaHex) => CTX + '\n' + album + '\n' + pid + '\n' + ts + '\n' + shaHex;
const aadOf = (album, kid, pid, part) => Buffer.from('nexus-album2|' + album + '|' + kid + '|' + pid + '|' + part);
function keysFor(k, album, pid, part) {
    const raw = Buffer.from(str(k), 'base64');
    if (raw.length !== 32) throw new Error('Schlüssel für dieses Bild fehlt.');   // nie mit einem leeren Schlüssel rechnen
    const o = Buffer.from(crypto.hkdfSync('sha256', raw, Buffer.from(pid, 'hex'), Buffer.from('nexus-album2-' + part + '|' + album), 44));
    return [o.subarray(0, 32), o.subarray(32)];
}
function seal(k, album, kid, pid, part, plain) {
    const [key, iv] = keysFor(k, album, pid, part), c = crypto.createCipheriv('aes-256-gcm', key, iv);
    c.setAAD(aadOf(album, kid, pid, part));
    return Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]);
}
function open(k, album, kid, pid, part, ct) {
    if (ct.length < 17) throw new Error('kurz');
    const [key, iv] = keysFor(k, album, pid, part), d = crypto.createDecipheriv('aes-256-gcm', key, iv);
    d.setAAD(aadOf(album, kid, pid, part)); d.setAuthTag(ct.subarray(ct.length - 16));
    return Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
}

// ================= Metadaten entfernen (vor dem Verschlüsseln) – je Format eine Positivliste =================
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** nur Bild-relevante PNG-Blöcke (kein tEXt/iTXt/zTXt/eXIf/tIME/iCCP – VRChat schreibt dort Welt und Spieler hinein, ICC kann Geräte nennen) */
const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'sBIT', 'pHYs', 'bKGD', 'acTL', 'fcTL', 'fdAT']);
function stripPng(b) {
    const out = [PNG_SIG];
    let p = 8, end = false;
    while (p + 12 <= b.length) {
        const len = b.readUInt32BE(p), type = b.toString('latin1', p + 4, p + 8);
        if (len > b.length || p + 12 + len > b.length) throw new UserError('Bild ist beschädigt (PNG).');
        if (PNG_KEEP.has(type)) out.push(b.subarray(p, p + 12 + len));
        p += 12 + len;
        if (type === 'IEND') { end = true; break; }   // alles danach (angehängte Daten) fällt weg
    }
    if (!end) throw new UserError('Bild ist beschädigt (PNG ohne Ende).');
    return Buffer.concat(out);
}
/** JPEG-Marker, die bleiben dürfen: SOFn (C0–C3, C5–C7, C9–CB, CD–CF), DHT C4, DAC CC, DQT DB, DNL DC, DRI DD, SOS DA (RSTn/EOI gesondert) */
const JPEG_KEEP = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf, 0xc4, 0xcc, 0xdb, 0xdc, 0xdd, 0xda]);
/** JPEG: nur die Positivliste oben; APP0 nur als „JFIF\0“ ohne Vorschaubild (auf 14 Byte gekürzt). Alle anderen APPn (EXIF/XMP/ICC/Adobe …),
 *  Kommentare, JPGn und alles nach EOI fallen weg. Entropie-kodierte Daten werden bis zum nächsten echten Marker kopiert. */
function stripJpeg(b) {
    if (b[0] !== 0xff || b[1] !== 0xd8) throw new UserError('Bild ist beschädigt (JPEG).');
    const out = [Buffer.from([0xff, 0xd8])];
    let p = 2;
    while (p + 2 <= b.length) {
        if (b[p] !== 0xff) throw new UserError('Bild ist beschädigt (JPEG).');
        const m = b[p + 1];
        if (m === 0xff) { p++; continue; }   // Füllbytes
        if (m === 0xd9) { out.push(Buffer.from([0xff, 0xd9])); return Buffer.concat(out); }
        if (m >= 0xd0 && m <= 0xd7) { out.push(b.subarray(p, p + 2)); p += 2; continue; }
        if (p + 4 > b.length) break;
        const len = b.readUInt16BE(p + 2);
        if (len < 2 || p + 2 + len > b.length) throw new UserError('Bild ist beschädigt (JPEG).');
        const seg = b.subarray(p, p + 2 + len), data = seg.subarray(4);
        if (JPEG_KEEP.has(m)) out.push(seg);
        else if (m === 0xe0 && data.length >= 14 && data.toString('latin1', 0, 5) === 'JFIF\0' && data[12] === 0 && data[13] === 0) {
            const h = Buffer.from([0xff, 0xe0, 0x00, 0x10]); out.push(Buffer.concat([h, data.subarray(0, 14)]));   // nur der JFIF-Kopf
        }
        p += 2 + len;
        if (m === 0xda) {   // Scan: Daten bis zum nächsten Marker (nicht FF00, nicht RSTn, nicht Füll-FF)
            let q = p;
            while (q + 1 < b.length && !(b[q] === 0xff && b[q + 1] !== 0x00 && !(b[q + 1] >= 0xd0 && b[q + 1] <= 0xd7) && b[q + 1] !== 0xff)) q++;
            if (q + 1 >= b.length) break;
            out.push(b.subarray(p, q)); p = q;
        }
    }
    throw new UserError('Bild ist beschädigt (JPEG ohne Ende).');
}
/** WebP-Block mit Nullbyte als Auffüllung */
function webpChunk(type, data) {
    const out = Buffer.alloc(8 + data.length + (data.length & 1));
    out.write(type, 0, 'latin1'); out.writeUInt32LE(data.length, 4); data.copy(out, 8);
    return out;
}
/** Blöcke zwischen from und end; jeder muss ganz hineinpassen */
function webpChunks(b, from, end) {
    const list = [];
    for (let p = from; p + 8 <= end;) {
        const type = b.toString('latin1', p, p + 4), len = b.readUInt32LE(p + 4);
        if (len > end - p - 8) throw new UserError('Bild ist beschädigt (WebP).');
        list.push({ type, data: b.subarray(p + 8, p + 8 + len) });
        p += 8 + len + (len & 1);
    }
    return list;
}
/** Einzelbild einer Animation: 16 Byte Kopf, dahinter nur ALPH/VP8 /VP8L (alles andere darin fällt weg) */
function webpFrame(data) {
    if (data.length < 16) throw new UserError('Bild ist beschädigt (WebP).');
    const inner = webpChunks(data, 16, data.length).filter(c => ['ALPH', 'VP8 ', 'VP8L'].includes(c.type));
    if (!inner.some(c => c.type !== 'ALPH')) throw new UserError('Bild ist beschädigt (WebP).');
    return Buffer.concat([data.subarray(0, 16)].concat(inner.map(c => webpChunk(c.type, c.data))));
}
/** WebP: nur Bild-Blöcke (kein EXIF/XMP/ICCP), Kennzeichen im VP8X-Kopf löschen; hinter der RIFF-Länge Angehängtes fällt weg */
function stripWebp(b) {
    const size = b.readUInt32LE(4), out = [];
    if (size < 4 || size > b.length - 8) throw new UserError('Bild ist beschädigt (WebP).');
    for (const c of webpChunks(b, 12, 8 + size)) {
        if (!['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF'].includes(c.type)) continue;
        const x = webpChunk(c.type, c.type === 'ANMF' ? webpFrame(c.data) : c.data);
        if (c.type === 'VP8X' && c.data.length) x[8] &= ~0x2c;   // ICC (0x20), EXIF (0x08), XMP (0x04)
        out.push(x);
    }
    if (!out.length) throw new UserError('Bild ist beschädigt (WebP).');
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
    constructor(chat, call, bin) { this.chat = chat; this.call = call; this.bin = bin; this.asked = new Map(); this.answered = new Map(); this.learned = new Map(); this.busy = new Map(); this.flushing = new Map(); this.seenPid = new Map(); this.pauseMs = PAUSE; this.own = null; }
    get trust() { return this.chat.trust || (this.own = this.own || new ChatTrust(this.chat)); }
    async keep() { if (this.chat.keep) await this.chat.keep(); }
    /** neue Mitglieder/Geräte vormerken (auch wenn sie nur beim Hochladen auftauchen) → { m, d } */
    note(a, info) { return noteMembers(a, Object.fromEntries(info.members.map(m => [str(m.vrc_id).toLowerCase(), (m.devices || []).map(d => d.device).sort()])), this.me()); }
    me() { return str(this.chat.me().account.vrc_id).toLowerCase(); }
    state() { const s = this.chat.get(this.chat.key('al_state2'), null); return s && s.albums ? s : { v: FMT, albums: {} }; }
    save(s) { this.chat.put(this.chat.key('al_state2'), s); }
    album(s, id) { s.albums[id] = s.albums[id] || { keys: {}, maxGen: 0, mine: null, known: null }; return s.albums[id]; }
    /** Schlüssel merken – nur wenn die kid kryptografisch zum Schlüssel passt; je kid genau einer */
    addKey(s, id, kid, k, from, mine, noTrim) {
        if (!KID_RE.test(str(kid)) || Buffer.from(str(k), 'base64').length !== 32 || kidOf(k) !== kid) return false;
        const a = this.album(s, id);
        if (a.keys[kid]) return false;
        a.keys[kid] = { k: str(k), from: str(from).toLowerCase(), at: Date.now(), mine: !!mine };
        if (!noTrim) this.trimKeys(a);
        return a.keys[kid] ? true : false;
    }
    /** 9.9 Prüfbefund N1: Speicher voll → zuerst nie benutzte Schlüssel, dann die von eigenen Geräten zuletzt; innerhalb davon zuerst beim
     *  Absender mit den meisten Schlüsseln, dann die ältesten. Eigene Sender-Schlüssel (mine) nie. Einmal je Stapel (sonst O(n log n) je Schlüssel). */
    trimKeys(a) {
        const me = this.me(), unused = {};
        for (const [x, c] of Object.entries(a.keys)) if (!c.mine && !c.used && c.from !== me) (unused[c.from] = unused[c.from] || []).push(x);
        for (const l of Object.values(unused)) if (l.length > UNUSED_FROM) for (const x of l.sort((p, q) => a.keys[p].at - a.keys[q].at).slice(0, l.length - UNUSED_FROM)) delete a.keys[x];
        const ks = Object.keys(a.keys), over = ks.length - MAX_KEYS;
        if (over <= 0) return;
        const cnt = {};
        for (const x of ks) { const c = a.keys[x]; if (!c.mine) cnt[c.from] = (cnt[c.from] || 0) + 1; }
        const rank = c => (c.used ? 2 : 0) + (c.from === me ? 1 : 0);
        const drop = ks.filter(x => !a.keys[x].mine).sort((p, q) => { const P = a.keys[p], Q = a.keys[q]; return (rank(P) - rank(Q)) || (cnt[Q.from] - cnt[P.from]) || (P.at - Q.at); });
        for (const x of drop.slice(0, over)) delete a.keys[x];
    }
    /** Antwort von „members“ prüfen: Epoche nachrechnen, Generation darf nie sinken. → { ids, lh } */
    checkInfo(id, info, s) {
        const gen = Number(info.gen), ids = (info.members || []).map(m => str(m.vrc_id).toLowerCase());
        if (!Number.isInteger(gen) || gen < 0 || !ids.every(x => UID_RE.test(x)) || ids.join(',') !== [...ids].sort().join(',')) throw new UserError('Album-Server: ungültige Mitgliederliste.');
        if (epochOf(id, gen, ids) !== str(info.epoch)) throw new UserError('Album-Server: Epoche passt nicht zur Mitgliederliste – zur Sicherheit wird nichts hochgeladen.');
        const st = s || this.state(), a = this.album(st, id);
        if (gen < int(a.maxGen)) throw new UserError('Album-Server meldet eine ältere Mitgliederliste als bekannt – zur Sicherheit wird nichts hochgeladen.');
        if (gen > int(a.maxGen)) { a.maxGen = gen; if (!s) this.save(st); }
        return { ids, lh: listHash(ids), gen };
    }
    /** eingehende Chat-Steuernachricht (nur über 1:1-E2E von „from“) → Promise (Anzahl übernommener/gesendeter Schlüssel) */
    onPayload(from, p, dev) {
        const id = int(p.album);
        if (!(id > 0)) return Promise.resolve(0);
        if (p.t === 'akey') return this.takeKeys(from, id, Array.isArray(p.keys) ? p.keys.slice(0, MAX_KEYS) : []).catch(() => 0);
        if (p.t === 'akreq') return this.answer(from, id, Array.isArray(p.kids) ? p.kids.map(str).filter(x => KID_RE.test(x)).slice(0, MAX_KEYS) : [], str(dev)).catch(() => 0);
        return Promise.resolve(0);
    }
    /** empfangene Schlüssel speichern (nur zum Lesen) – von eigenen Geräten sofort, von anderen nur, wenn sie laut Webseite gerade Mitglied sind */
    async takeKeys(from, id, keys) {
        from = str(from).toLowerCase();
        if (!keys.length) return 0;
        if (from !== this.me()) { const info = await this.call('members', { album: id }); this.checkInfo(id, info); if (!info.members.some(m => str(m.vrc_id).toLowerCase() === from)) return 0; }
        const s = this.state(); let n = 0;
        for (const x of keys) if (x && this.addKey(s, id, str(x.kid), str(x.k), from, false, true)) n++;
        if (n) { this.trimKeys(this.album(s, id)); this.save(s); await this.keep(); }
        return n;
    }
    /** Schlüssel-Anfrage beantworten – nur wenn „from“ laut Webseite gerade Mitglied ist, nur die erfragten kids. Fragt ein anderes EIGENES Gerät (dev),
     *  geht die Antwort nur an dieses Gerät und nur, wenn es bestätigt ist (von anderen kommt hier nichts an, chat.sendPayload prüft es noch einmal). */
    async answer(from, id, kids, dev) {
        from = str(from).toLowerCase();
        const own = from === this.me(), k = from + '|' + id + (own ? '|' + dev : ''), last = this.answered.get(k) || 0;
        if (Date.now() - last < REQ_GAP || !kids.length || (own && ((this.trust.pin(from, dev) || {}).st !== 'ok' || dev === (await this.chat.device()).id))) return 0;
        this.answered.set(k, Date.now());
        const info = await this.call('members', { album: id });
        this.checkInfo(id, info);
        if (!info.members.some(m => str(m.vrc_id).toLowerCase() === from)) return 0;   // nicht (mehr) Mitglied → nichts
        const a = this.state().albums[id]; if (!a) return 0;
        const keys = kids.filter(kid => a.keys[kid]).map(kid => ({ kid, k: a.keys[kid].k }));
        if (!keys.length) return 0;
        await this.keep();
        for (const part of chunks(keys)) await this.chat.sendPayload(from, { t: 'akey', id: hex(8), at: Date.now(), album: id, keys: part }, own ? { own: true, only: dev } : undefined);
        return keys.length;
    }
    /** fehlende Schlüssel bei den Autor:innen der Bilder erfragen (je Person höchstens alle 10 Minuten); eigene Bilder bei den eigenen anderen Geräten */
    async request(id, missing) {
        const out = [];
        for (const [author, kids] of Object.entries(missing)) {
            const k = author + '|' + id;
            const own = author === this.me();
            if (!UID_RE.test(author) || Date.now() - (this.asked.get(k) || 0) < REQ_GAP) continue;
            this.asked.set(k, Date.now());
            try { await this.chat.sendPayload(author, { t: 'akreq', id: hex(8), at: Date.now(), album: id, kids: [...kids].slice(0, CHUNK) }, own ? { own: true } : undefined); if (!own) out.push(author); } catch (e) { /* ohne Chat */ }
        }
        return out;
    }
    /** EIGENER Sender-Schlüssel für die aktuelle Generation + Mitglieder + Geräte – sonst neu erzeugen und an die aktuellen Mitglieder verteilen */
    ensure(id, force) {
        return this.lock(id, () => this.ensureNow(id, force));
    }
    /** Schlüsselwechsel und Verteilen je Album nacheinander */
    lock(id, fn) { const p = (this.busy.get(id) || Promise.resolve()).then(fn); this.busy.set(id, p.then(() => {}, () => {})); return p; }
    async ensureNow(id, force) {
        await this.chat.device();   // zuerst: nach einer eingespielten Sicherung werden hier alte Sender-Schlüssel verworfen
        const info = await this.call('members', { album: id });
        const me = this.me();
        const s = this.state();
        const { lh, gen } = this.checkInfo(id, info, s);
        const a = this.album(s, id);
        this.note(a, info);
        const dh = sha(Buffer.from(info.members.map(m => str(m.vrc_id).toLowerCase() + ':' + (m.devices || []).map(d => d.device).sort().join('+')).join(','), 'utf8')).slice(0, 32);
        if (!force && a.mine && a.keys[a.mine.kid] && a.mine.gen === gen && a.mine.lh === lh && a.mine.dh === dh && a.mine.epoch === info.epoch) {
            const out = { info, kid: a.mine.kid, k: a.keys[a.mine.kid].k, skipped: [], held: [] };
            this.save(s);
            if ((a.mine.todo || []).length) Object.assign(out, await this.deliver(id, out.kid));   // beim letzten Mal nicht erreicht
            return out;
        }
        const k = crypto.randomBytes(32).toString('base64'), kid = kidOf(k);
        this.addKey(s, id, kid, k, me, true);
        const skipped = [], todo = [];
        for (const m of info.members) {
            const v = str(m.vrc_id).toLowerCase();
            if (v !== me) ((m.devices || []).length ? todo : skipped).push(v);
        }
        a.mine = { kid, gen, lh, dh, epoch: info.epoch, at: Date.now(), todo };
        this.save(s);
        await this.keep();   // Schlüssel auf der Platte, bevor er das Gerät verlässt
        const out = await this.deliver(id, kid);
        return { info, kid, k, skipped: skipped.concat(out.skipped), held: out.held };
    }
    /** ein Schub der Verteilung: neuer Schlüssel zuerst, dazu (nur zum Lesen) die älteren, in Stücken.
     *  → { skipped: nicht erreicht, held: davon wartet eine Entscheidung über das Gerät, done: erledigte Personen } */
    async sendBatch(id, kid) {
        const a = this.state().albums[id], skipped = [], held = [], done = [];
        if (!a || !a.mine || a.mine.kid !== kid || !a.keys[kid]) return { skipped, held, done: 0 };
        const parts = chunks([{ kid, k: a.keys[kid].k }].concat(Object.entries(a.keys).filter(([x]) => x !== kid).map(([x, c]) => ({ kid: x, k: c.k }))));
        const later = [];
        let net = 0;
        for (const v of (a.mine.todo || []).slice(0, Math.max(1, Math.floor(BATCH / parts.length)))) {
            try { for (const keys of parts) await this.chat.sendPayload(v, { t: 'akey', id: hex(8), at: Date.now(), album: id, keys }); done.push(v); net = 0; }
            catch (e) {
                if (e.net) { later.push(v); if (++net >= NET_STOP) break; continue; }   // Netz/Server gerade nicht → später noch einmal
                done.push(v); skipped.push(v); if (e.code === 'TRUST') held.push(v); net = 0;
            }
        }
        const s = this.state(), x = s.albums[id] || {}, m = x.mine;
        if (m && m.kid === kid) { m.todo = (m.todo || []).filter(v => !done.includes(v) && !later.includes(v)).concat(later); noteUnlisted(x, this.trust, done.filter(v => !skipped.includes(v))); this.save(s); }
        return { skipped, held, done: done.length };
    }
    /** wartet noch jemand auf den aktuellen Schlüssel? */
    left(id) { const m = (this.state().albums[id] || {}).mine; return m && (m.todo || []).length ? m : null; }
    /** ersten Schub sofort, den Rest nach und nach im Hintergrund – nur solange Schlüssel und Mitgliederliste noch gelten */
    async deliver(id, kid) {
        const first = await this.sendBatch(id, kid);
        if (this.left(id) && !this.flushing.has(id)) this.flushing.set(id, this.flush(id));
        return first;
    }
    async flush(id) {
        try {
            for (let idle = 0; idle < IDLE;) {
                await new Promise(r => { const t = setTimeout(r, this.pauseMs); if (t.unref) t.unref(); });
                const n = await this.lock(id, async () => {
                    const m = this.left(id); if (!m) return -1;   // immer der aktuelle Schlüssel – er kann inzwischen gewechselt haben
                    const info = await this.call('members', { album: id }).catch(() => null);
                    if (!info) return 0;
                    return info.epoch === m.epoch ? (await this.sendBatch(id, m.kid)).done : -1;
                });
                if (n < 0) return;
                idle = n ? 0 : idle + 1;
            }
        } catch (e) { /* Rest beim nächsten Hochladen */ } finally { this.flushing.delete(id); }
    }
    /** Bild bereinigen, mit dem eigenen Sender-Schlüssel verschlüsseln, hochladen. Rückgabe { id, pid, skipped } */
    async upload(id, raw, caption, retry) {
        const clean = stripImage(raw);
        const { info, kid, k, skipped, held } = await this.ensure(id, !!retry);
        const dev = await this.chat.device();
        const pid = hex(16), at = Date.now(), h = sha(clean.buf);
        const meta = { v: FMT, mime: clean.mime, size: clean.buf.length, at, cap: clip(caption, 500), sha: h, dev: dev.id, rs: devSign(dev.idSig.priv, reportPayload(id, pid, at, h)) };
        const ct = seal(k, id, kid, pid, 'photo', clean.buf);
        const mct = seal(k, id, kid, pid, 'meta', Buffer.from(JSON.stringify(meta), 'utf8'));
        await this.keep();
        try {
            const d = await this.call('put', { album: id, pid, kid, epoch: info.epoch, dev: dev.id, ct: ct.toString('base64'), meta: mct.toString('base64') });
            return { id: d.id, pid, skipped, held, bytes: clean.buf.length };
        } catch (e) {
            if (!retry && /epoch/.test(String(e.message))) return this.upload(id, raw, caption, true);   // Mitglieder gerade geändert → neuer Schlüssel
            throw e;
        }
    }
    /** Metadaten eines Bildes öffnen (kid/pid geprüft, Gerät muss zur Zeile passen) → { meta } | { pending } | { broken } */
    openMeta(s, id, row) {
        if (!KID_RE.test(str(row.kid)) || !PID_RE.test(str(row.pid))) return { broken: 'Ungültige Bild-Kennung' };
        const key = ((s.albums[id] || {}).keys || {})[row.kid];
        if (!key) return { pending: true };
        let m;
        try { m = JSON.parse(open(key.k, id, row.kid, row.pid, 'meta', Buffer.from(str(row.meta), 'base64')).toString('utf8')); } catch (e) { return { broken: 'Metadaten lassen sich nicht entschlüsseln' }; }
        if (!m || m.v !== FMT) return { broken: 'Unbekanntes Format' };
        if (str(m.dev) !== str(row.device)) return { broken: 'Gerät passt nicht zum Bild' };
        return { meta: m, key };
    }
    /** Bilderliste entschlüsseln (Metadaten + Signaturprüfung); fehlende Schlüssel werden bei den Autor:innen erfragt; neue Mitglieder gemeldet */
    async photos(id, opts = {}) {
        const [d, info] = await Promise.all([this.call('photos', { album: id, before: int(opts.before) }), this.call('members', { album: id })]);
        const names = {}, listed = {}; for (const m of info.members) { const v = str(m.vrc_id).toLowerCase(); names[v] = str(m.name); listed[v] = m.devices || []; }
        this.checkInfo(id, info);
        const devs = await trustedDevices(this.chat, this.trust, d.items.map(x => [str(x.author).toLowerCase(), str(x.device)]), listed, this.learned);
        const s = this.state();
        this.checkInfo(id, info, s);
        const a = this.album(s, id);
        const news = this.note(a, info);
        a.news = { m: [], d: [] };
        this.save(s);
        const missing = Object.create(null); let used = false;
        // Doppelte Zeilen und dasselbe Bild (pid) unter zweiter Nummer verwerfen; bei Doppelten zählt die ältere
        const pids = this.seenPid.get(id) || new Map(); this.seenPid.set(id, pids);
        const ids = new Set(), keep = new Set();
        for (const row of [...d.items].sort((x, y) => x.id - y.id)) {
            const pid = str(row.pid);
            if (ids.has(int(row.id)) || (pids.has(pid) && pids.get(pid) !== int(row.id))) continue;
            ids.add(int(row.id)); pids.set(pid, int(row.id)); keep.add(row);
        }
        const items = d.items.filter(row => keep.has(row)).map(row => {
            const base = { id: int(row.id), author: str(row.author).toLowerCase(), created: int(row.created), size: int(row.size) };
            const o = this.openMeta(s, id, row);
            if (o.pending) { (missing[base.author] = missing[base.author] || new Set()).add(row.kid); return Object.assign(base, { pending: true }); }
            if (o.broken) return Object.assign(base, { broken: o.broken });
            if (!o.key.used) { o.key.used = 1; used = true; }   // passt zu einem echten Bild → wird beim Kürzen zuletzt verdrängt
            const m = o.meta, dv = (devs[base.author] || []).find(x => x.device === row.device);
            const verified = !!dv && Math.abs(int(m.at) - base.created * 1000) <= REPORT_MS && devVerify(dv.ik_sig, reportPayload(id, row.pid, int(m.at), str(m.sha)), m.rs);
            return Object.assign(base, { mime: str(m.mime), at: int(m.at), cap: shownText(m.cap, 500), verified });
        });
        if (used) this.save(s);
        const asked = opts.noRequest ? [] : await this.request(id, missing);
        return { album: d.album, items, more: !!d.more, next: int(d.next), members: info.members.map(m => ({ vrc_id: str(m.vrc_id).toLowerCase(), name: str(m.name), devices: (m.devices || []).length })),
            pending: (info.pending || []).map(str), new_members: news.m.map(v => names[v] || v), new_devices: news.d.map(v => names[v] || v), epoch: info.epoch, asked, me: this.me() };
    }
    /** ein Bild laden + entschlüsseln + Hash prüfen → { mime, body, meta, row } */
    async image(id, photo) {
        const row = (await this.call('photo', { album: id, photo: int(photo) })).item;
        if (!row) throw new UserError('Bild nicht gefunden.');
        const o = this.openMeta(this.state(), id, row);
        if (o.pending) throw new UserError('Schlüssel für dieses Bild fehlt noch.');
        if (o.broken) throw new UserError(o.broken);
        let body;
        try { body = open(o.key.k, id, row.kid, row.pid, 'photo', await this.bin('get', { album: id, photo: int(row.id) })); } catch (e) { if (e instanceof UserError) throw e; throw new UserError('Bild lässt sich nicht entschlüsseln.'); }
        if (sha(body) !== str(o.meta.sha)) throw new UserError('Bild wurde verändert (Prüfsumme passt nicht).');
        return { mime: ['image/png', 'image/jpeg', 'image/webp'].includes(o.meta.mime) ? o.meta.mime : 'application/octet-stream', body, meta: o.meta, row };
    }
    /** nachprüfbare Meldung: NUR dieses eine entschlüsselte Bild + Signatur der Autorin/des Autors gehen an die Webseite */
    async report(id, photo, reason, category) {
        const r = await this.image(id, photo);
        if (str(r.row.author).toLowerCase() === this.me()) throw new UserError('Eigene Bilder kannst du nicht melden – lösche sie einfach.');
        const who = str(r.row.author).toLowerCase(), rs = str(r.meta.rs), at = int(r.meta.at);
        let list = [];
        try { list = ((await this.call('members', { album: id })).members.find(m => str(m.vrc_id).toLowerCase() === who) || {}).devices || []; } catch (e) { /* ohne Liste */ }
        const key = deviceKey(this.trust, who, str(r.row.device), list);
        const body = extra => reportBody(Object.assign({ album: id, photo: int(r.row.id), ts: at, rsig: rs, reason: clip(reason, 300) }, extra), key, category);
        if (rs && (!key || devVerify(key, reportPayload(id, r.row.pid, at, sha(r.body)), rs))) {
            try { return await this.call('report', body({ plain: r.body.toString('base64') })); } catch (e) { if (!NOPROOF.test(String(e.message))) throw e; }
        }
        // nicht nachprüfbar: nur der Verweis auf das Bild und die Begründung, nie das Bild selbst
        return sendUnverified(() => this.call('report', body({ unverified: 1 })), 'Nicht bestätigt: Die Webseite kann Signatur oder Zeit dieses Bildes nicht prüfen und nimmt die Meldung noch nicht an. Bitte wende dich direkt an die Leitung des Albums.');
    }
    forget(id) { const s = this.state(); delete s.albums[id]; this.seenPid.delete(id); this.save(s); }
}

// ================= Anbindung an die App (nexusalbum.php) =================
const BASE = () => (process.env.NEXUS_ALBUM_BASE || process.env.NEXUS_COMM_BASE || process.env.NEXUS_ACCT_BASE || process.env.NEXUS_RELAY_BASE || require('./servers').nexus()).replace(/\/+$/, '');
const KINDS = ['friends', 'club', 'event'];

class Albums {
    constructor(app) {
        this.app = app; this.cache = new Map();
        const c = () => app.chat;
        this.crypt = new AlbumCrypt({ me: () => c().me(), key: k => c().key(k), get: (k, d) => c().get(k, d), put: (k, v) => c().put(k, v), device: () => c().device(), sendPayload: (u, p, o) => c().sendPayload(u, p, o), keep: () => c().keep(), learn: u => c().learn(u), get trust() { return c().trust; } },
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
        // Chiffretext kommt als octet-stream, das geprüfte Bild einer Meldung mit seinem Bildtyp
        if (!r.ok || !(a === 'report_image' ? /^(?:image\/(?:png|jpeg|webp)|application\/octet-stream)\b/ : /octet-stream/).test(r.headers.get('content-type') || '')) { let m = ''; try { m = str((await r.json()).error); } catch (e) { /* binär */ } throw new UserError(m || 'Bild nicht gefunden.'); }
        return Buffer.from(await r.arrayBuffer());
    }
    /** Panik/Privat-Modus aktiv? Dann keine entschlüsselten Bilder im Arbeitsspeicher und keine Auslieferung */
    quiet() { const n = this.app.nsfw; try { return !!(n && (typeof n.panicActive === 'function' && n.panicActive())); } catch (e) { return false; } }
    acct() { try { const o = this.app.account && this.app.account.current(); return o ? str(o.account.vrc_id).toLowerCase() : ''; } catch (e) { return ''; } }
    /** Zwischenspeicher leeren: ganz (Kontowechsel, Panik) oder nur ein Album (Austritt, Löschen) */
    drop(album) { if (!album) { this.cache.clear(); return; } for (const k of [...this.cache.keys()]) if (k.split(':')[1] === String(album)) this.cache.delete(k); }
    /** Bild für die Oberfläche: nexus.php?alimg=<album>:<bild> – entschlüsselt, kurz im Arbeitsspeicher (je Konto) */
    async image(ref) {
        const m = /^(\d{1,9}):(\d{1,12})$/.exec(str(ref));
        if (!m) return { status: 404, headers: {}, body: '' };
        if (this.quiet()) { this.drop(); return { status: 404, headers: {}, body: '' }; }
        const k = this.acct() + ':' + m[1] + ':' + m[2];
        if (this.cacheAcct !== this.acct()) { this.drop(); this.cacheAcct = this.acct(); }
        let c = this.cache.get(k);
        if (!c) {
            try { const r = await this.crypt.image(int(m[1]), int(m[2])); c = { mime: r.mime, body: r.body }; } catch (e) { return { status: 404, headers: {}, body: '' }; }
            this.cache.set(k, c);
            if (this.cache.size > 40) this.cache.delete(this.cache.keys().next().value);
        }
        return { status: 200, headers: { 'Content-Type': c.mime, 'Cache-Control': 'no-store' }, body: c.body };
    }
    /** gemeldetes Bild (nur geprüfte Meldungen) – nie zwischengespeichert; Fehlertext der Webseite geht als JSON an die Oberfläche */
    async reportImage(ref) {
        const no = (status, error) => ({ status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, body: JSON.stringify({ error }) });
        if (!/^\d{1,12}$/.test(str(ref)) || this.quiet()) return no(404, 'Bild nicht gefunden.');
        try {
            const body = await this.bin('report_image', { id: int(ref) }), mime = stripImage(body).mime;   // nur PNG, JPEG oder WebP anzeigen
            return this.quiet() ? no(404, 'Bild nicht gefunden.') : { status: 200, headers: { 'Content-Type': mime, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }, body };
        } catch (e) { return no(403, str(e && e.message) || 'Bild nicht gefunden.'); }
    }
    async action(act, input, files) {
        const i = input || {}, album = int(i.album);
        switch (act) {
            case 'al_list': return this.call('list', {});
            case 'al_targets': return this.call('targets', {});
            case 'al_create': {
                const kind = KINDS.includes(str(i.kind)) ? str(i.kind) : 'friends';
                const members = str(i.members).split(/[\s,;]+/).map(x => x.trim().toLowerCase()).filter(x => /^(?:usr_[0-9a-f-]{36}|[0-9a-z]{10})$/.test(x)).slice(0, 100);
                return this.call('create', { name: clip(i.name, 80), kind, club: int(i.club), event: int(i.event), members });
            }
            case 'al_photos': return this.crypt.photos(album, { before: int(i.before) });
            case 'al_accept': return this.call('accept', { album });
            case 'al_decline': return this.call('decline', { album });
            case 'al_upload': {
                const f = files && files.file;
                if (!f || !f.buffer || !f.buffer.length) throw new UserError('Kein Bild gewählt.');
                if (f.buffer.length > 25 * 1048576) throw new UserError('Bild zu groß.');
                const r = await this.crypt.upload(album, Buffer.from(f.buffer), str(i.caption));
                return Object.assign(r, { msg: '\uE026 Bild verschlüsselt hochgeladen (Metadaten wie Ort/EXIF entfernt).', hints: memberHints(r, 'sehen es erst später') });
            }
            case 'al_invite': return this.call('invite', { album, vrc_id: str(i.vrc_id).trim().toLowerCase() });
            case 'al_remove': return this.call('remove', { album, vrc_id: str(i.vrc_id).trim().toLowerCase() });
            case 'al_leave': { const r = await this.call('leave', { album }); this.crypt.forget(album); this.drop(album); return r; }
            case 'al_delete': { const r = await this.call('delete', { album }); this.crypt.forget(album); this.drop(album); return r; }
            case 'al_photo_delete': { this.cache.delete(this.acct() + ':' + album + ':' + int(i.photo)); return this.call('photo_delete', { album, photo: int(i.photo) }); }
            case 'al_report': return this.crypt.report(album, int(i.photo), str(i.reason), str(i.category));
            case 'al_reports': return this.call('reports', { album });
            case 'al_report_resolve': return this.call('report_resolve', { id: int(i.id), do: str(i.do) === 'delete' ? 'delete' : 'keep' });
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { Albums, AlbumCrypt, stripImage, reportPayload, kidOf, epochOf };
