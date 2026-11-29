'use strict';
/*
 * GhostNode Live – Echtzeit-Dienst für VRC Nexus (Node.js ≥ 22, ohne Pakete).
 * Läuft auf dem Root-Server hinter nginx unter https://<domain>/live/ (WebSocket /live/ws).
 *
 * Ersetzt das sekündliche Abfragen des Briefkastens (toyrelay.php) für die Spielzeug-Fernsteuerung:
 *   1. App verbindet sich, schickt {"t":"hello","token":<Nexus-Konto-Token>}
 *   2. Der Dienst fragt die Webseite (toyrelay.php?a=who, nur mit LIVE_SECRET), ob das Konto Verified 18+ mit NSFW an ist,
 *      und bekommt den eigenen Briefkasten (Hash der VRChat-ID). Die ID selbst sieht der Dienst nie.
 *   3. {"t":"send","to":<64 hex>,"msg":<Text>} wird sofort an alle Verbindungen dieses Briefkastens geschickt
 *      ({"t":"msg","msg":…,"from":…}); ist niemand verbunden, wartet die Nachricht höchstens 90 s (wie beim Briefkasten).
 *   9.4: Der Dienst ist maßgeblich für den Absender: die Webseite nennt zum Konto-Token die VRChat-ID (Antwort „vrc_id“),
 *      der Dienst setzt „from“ in jeder Nachricht selbst (ein mitgeschicktes „from“ wird verworfen). Ohne bekannte ID
 *      (Webseite noch nicht aktualisiert) darf die Verbindung nur empfangen („ready“ mit send:false).
 *      Grenzen: je Verbindung 20 Nachrichten/s, je Konto 40/s und höchstens 8 Verbindungen, Anmelden höchstens 6×/min je Verbindung.
 * Alle 10 min wird die Freigabe neu geprüft (Freigabe entzogen → Verbindung zu).
 * Intern (nur 127.0.0.1 + LIVE_SECRET): POST /notify {"box","kind"} → {"t":"notify","kind"} an den Briefkasten
 * (z. B. „neue Chat-Nachricht“ – die App holt dann sofort ab statt beim nächsten Abfragen).
 * 9.2 Push ohne Google: {"t":"hello","token":…,"scope":"push"} meldet eine reine Empfangs-Verbindung an (Handy-App).
 *   Prüfung über einen eigenen Weg der Webseite (SITE_PUSH_WHO, nur gültiges Nexus-Konto – kein 18+ nötig).
 *   Push-Verbindungen bekommen nur {"t":"notify","kind"} (nie Fernsteuerungs-Nachrichten, nie Arten, die nach 18+ aussehen)
 *   und dürfen nichts senden. Inhalte überträgt der Dienst nie – nur die Art.
 *
 * 9.5 Chaträume: {"t":"hello","token":…,"scope":"rooms"} meldet eine Raum-Verbindung an. Die Webseite (nexuscomm.php?a=live_rooms, nur mit
 *   LIVE_SECRET) nennt den Briefkasten und die Räume, die das Konto lesen darf. {"t":"sub","room":<ID>} / {"t":"unsub","room":<ID>}
 *   abonnieren (nur erlaubte Räume, höchstens 50 je Verbindung). Die Webseite meldet Änderungen über POST /room {"room","ev","id"}
 *   (nur 127.0.0.1 + LIVE_SECRET) → {"t":"room","room","ev","id"} an genau die Abonnenten DIESES Raums. Inhalte gehen nie durch den
 *   Dienst – die App holt sie mit ihrem eigenen Konto bei der Webseite (die prüft Rechte, zurückgehaltene Nachrichten usw.).
 *   {"revoke":<Briefkasten>} (z. B. Ausschluss aus dem Raum) entfernt das Abo dieses Kontos sofort ({"ev":"revoked"}).
 *   Raum-Verbindungen dürfen nichts senden.
 * Umgebung: PORT (18093), HOST (127.0.0.1), LIVE_SECRET (gemeinsam mit der Webseite), SITE_BACKEND (http://127.0.0.1:18080),
 *           SITE_HOST (Domain der Webseite, für den Host-Kopf), SITE_PUSH_WHO (Prüfweg für Push, /nexusacct.php?a=live_who)
 */
const http = require('http');
const crypto = require('crypto');

const TTL = 90 * 1000, MAX_QUEUE = 50, MAX_LEN = 6000, MAX_FRAME = 64 * 1024, REAUTH = 10 * 60 * 1000, PING = 30 * 1000;
const ADULT = /nsfw|toy|adult|lewd|18/;   // solche Arten gehen nie an Push-Verbindungen (Benachrichtigungen am Handy)
const RATE = 20;   // Nachrichten pro Sekunde und Verbindung (Regler schickt höchstens ein paar pro Sekunde)
const BOX_RATE = 40, BOX_CONNS = 8, HELLO_RATE = 6;   // 9.4: je Konto (Briefkasten) und Anmeldeversuche je Verbindung und Minute
const ROOM_SUBS = 50, ROOM_REFRESH = 30 * 1000;   // 9.5: Räume je Verbindung, frühestens alle 30 s die erlaubten Räume neu fragen
const EVRE = /^[a-z]{2,10}$/;
const UIDRE = /^(?:usr_[0-9a-f-]{36}|[0-9a-z]{10})$/i;
const boxOf = uid => crypto.createHash('sha256').update('vrcnx-toy|' + String(uid).toLowerCase()).digest('hex');
/** Antwort der Webseite → { box, uid } (uid nur, wenn sie zum Briefkasten passt) */
function identity(d) {
    if (typeof d === 'string') return { box: d, uid: '' };
    const box = String((d && d.box) || ''), uid = String((d && (d.vrc_id || d.uid)) || '').toLowerCase();
    return { box, uid: UIDRE.test(uid) && boxOf(uid) === box ? uid : '' };
}

function createLive(opts = {}) {
    const secret = String(opts.secret ?? process.env.LIVE_SECRET ?? '');
    const backend = String(opts.backend ?? process.env.SITE_BACKEND ?? 'http://127.0.0.1:18080').replace(/\/+$/, '');
    const siteHost = String(opts.siteHost ?? process.env.SITE_HOST ?? '');
    const authFn = opts.auth || (async token => {
        const r = await fetch(backend + '/toyrelay.php?a=who', { method: 'POST', signal: AbortSignal.timeout(8000),
            headers: Object.assign({ 'Content-Type': 'application/json', 'X-GhostNode-Live': secret }, siteHost ? { Host: siteHost } : {}),
            body: JSON.stringify({ token, to: '0'.repeat(64) }) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || !/^[0-9a-f]{64}$/.test(String(d.box || ''))) throw new Error(d.error || 'Anmeldung abgelehnt (' + r.status + ')');
        return { box: d.box, vrc_id: d.vrc_id };
    });
    const pushWho = String(opts.pushWho ?? process.env.SITE_PUSH_WHO ?? '/nexusacct.php?a=live_who');
    const who = async (pathQ, token) => {
        const r = await fetch(backend + pathQ, { method: 'POST', signal: AbortSignal.timeout(8000),
            headers: Object.assign({ 'Content-Type': 'application/json', 'X-GhostNode-Live': secret }, siteHost ? { Host: siteHost } : {}),
            body: JSON.stringify({ token, scope: 'push' }) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || !/^[0-9a-f]{64}$/.test(String(d.box || ''))) throw new Error(d.error || 'Anmeldung abgelehnt (' + r.status + ')');
        return d.box;
    };
    const pushAuthFn = opts.pushAuth || (token => who(pushWho, token));
    // 9.5: Prüfweg für Raum-Verbindungen → { box, rooms:[IDs] }
    const roomsAuthFn = opts.roomsAuth || (async token => {
        const r = await fetch(backend + '/nexuscomm.php?a=live_rooms', { method: 'POST', signal: AbortSignal.timeout(8000),
            headers: Object.assign({ 'Content-Type': 'application/json', 'X-GhostNode-Live': secret }, siteHost ? { Host: siteHost } : {}),
            body: JSON.stringify({ token }) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || !/^[0-9a-f]{64}$/.test(String(d.box || ''))) throw new Error(d.error || 'Anmeldung abgelehnt (' + r.status + ')');
        return { box: d.box, rooms: Array.isArray(d.rooms) ? d.rooms : [] };
    });
    const roomBoxes = new Map(); // 9.5: box → Set(conn) – Raum-Verbindungen (für die Grenze je Konto)
    const roomSubs = new Map();  // 9.5: Raum-ID → Set(conn)
    const roomIds = list => new Set((list || []).map(Number).filter(n => Number.isInteger(n) && n > 0));
    const unsubAll = c => { for (const r of c.subs || []) { const set = roomSubs.get(r); if (set) { set.delete(c); if (!set.size) roomSubs.delete(r); } } if (c.subs) c.subs.clear(); };
    const unsub = (c, r) => { c.subs.delete(r); const set = roomSubs.get(r); if (set) { set.delete(c); if (!set.size) roomSubs.delete(r); } };
    const boxes = new Map();     // box → Set(conn)
    const pushBoxes = new Map(); // 9.2: box → Set(conn) – reine Empfangs-Verbindungen (Push), getrennt von der Fernsteuerung
    const queue = new Map();     // box → [{msg, exp}]
    const boxRate = new Map();   // 9.4: box → {s, n} Nachrichten je Sekunde und Konto
    const stats = { started: Date.now(), conns: 0, sent: 0, queued: 0, pushed: 0, room: 0 };

    // ---------- WebSocket (RFC 6455, nur was wir brauchen) ----------
    function frame(op, payload) {
        const p = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
        let h;
        if (p.length < 126) { h = Buffer.alloc(2); h[1] = p.length; }
        else if (p.length < 65536) { h = Buffer.alloc(4); h[1] = 126; h.writeUInt16BE(p.length, 2); }
        else { h = Buffer.alloc(10); h[1] = 127; h.writeBigUInt64BE(BigInt(p.length), 2); }
        h[0] = 0x80 | op;
        return Buffer.concat([h, p]);
    }
    function attach(sock) {
        const c = { sock, box: '', uid: '', buf: Buffer.alloc(0), frag: null, alive: true, authed: false, token: '', authAt: 0, rate: { s: 0, n: 0 }, hello: { m: 0, n: 0 } };
        c.send = o => { if (!sock.destroyed) sock.write(frame(1, JSON.stringify(o))); };
        c.close = (code = 1000, why = '') => { if (sock.destroyed) return; const b = Buffer.alloc(2 + Buffer.byteLength(why)); b.writeUInt16BE(code, 0); b.write(why, 2); sock.write(frame(8, b)); sock.end(); };
        stats.conns++;
        sock.on('data', d => {
            c.buf = Buffer.concat([c.buf, d]);
            if (c.buf.length > MAX_FRAME * 2) return c.close(1009, 'zu groß');
            for (;;) {
                if (c.buf.length < 2) return;
                const b0 = c.buf[0], b1 = c.buf[1], op = b0 & 15, fin = !!(b0 & 0x80), masked = !!(b1 & 0x80);
                let len = b1 & 127, off = 2;
                if (len === 126) { if (c.buf.length < 4) return; len = c.buf.readUInt16BE(2); off = 4; }
                else if (len === 127) { if (c.buf.length < 10) return; const big = c.buf.readBigUInt64BE(2); if (big > BigInt(MAX_FRAME)) return c.close(1009, 'zu groß'); len = Number(big); off = 10; }
                if (!masked) return c.close(1002, 'unmaskiert');
                if (len > MAX_FRAME) return c.close(1009, 'zu groß');
                if (c.buf.length < off + 4 + len) return;
                const mask = c.buf.subarray(off, off + 4), p = Buffer.from(c.buf.subarray(off + 4, off + 4 + len));
                for (let i = 0; i < p.length; i++) p[i] ^= mask[i & 3];
                c.buf = c.buf.subarray(off + 4 + len);
                if (op === 8) { c.close(1000); return; }
                if (op === 9) { sock.write(frame(10, p)); continue; }
                if (op === 10) { c.alive = true; continue; }
                if (op === 0 && c.frag) { c.frag.push(p); if (fin) { const all = Buffer.concat(c.frag); c.frag = null; onText(c, all.toString('utf8')); } continue; }
                if (op === 1) { if (fin) onText(c, p.toString('utf8')); else c.frag = [p]; continue; }
                return c.close(1003, 'nur Text');
            }
        });
        const gone = () => { if (c.roomsScope) unsubAll(c); const m = c.roomsScope ? roomBoxes : c.push ? pushBoxes : boxes; if (c.box && m.has(c.box)) { m.get(c.box).delete(c); if (!m.get(c.box).size) m.delete(c.box); } stats.conns--; c.box = ''; c.gone = true; };
        sock.on('close', gone); sock.on('error', () => sock.destroy());
        const hello = setTimeout(() => { if (!c.authed) c.close(4001, 'Anmeldung fehlt'); }, 15000); hello.unref?.();
        return c;
    }
    function deliver(box, msg, from) {
        const set = boxes.get(box);
        if (set && set.size) { for (const c of set) c.send(from ? { t: 'msg', msg, from } : { t: 'msg', msg }); stats.sent++; return true; }
        const q = (queue.get(box) || []).filter(x => x.exp > Date.now());
        q.push({ msg, from, exp: Date.now() + TTL }); while (q.length > MAX_QUEUE) q.shift();
        queue.set(box, q); stats.queued++;
        return false;
    }
    async function onText(c, txt) {
        let m; try { m = JSON.parse(txt); } catch (e) { return c.send({ t: 'error', error: 'JSON erwartet' }); }
        const sec = Math.floor(Date.now() / 1000);
        if (c.rate.s !== sec) c.rate = { s: sec, n: 0 };
        if (++c.rate.n > RATE) return c.send({ t: 'error', error: 'Zu viele Nachrichten' });
        if (m.t === 'ping') return c.send({ t: 'pong', id: m.id });
        if (m.t === 'hello') {
            const token = String(m.token || ''), push = m.scope === 'push', rooms = m.scope === 'rooms', min = Math.floor(Date.now() / 60000);
            if (c.hello.m !== min) c.hello = { m: min, n: 0 };
            if (++c.hello.n > HELLO_RATE) return c.close(4029, 'Zu viele Anmeldungen');
            if (!/^[0-9a-f]{64}$/.test(token)) return c.close(4003, 'Konto fehlt');
            if (c.authed && (!!c.push !== push || !!c.roomsScope !== rooms)) return c.close(4003, 'Art der Verbindung fest');
            if (rooms) {   // 9.5 Chaträume: nur Empfang, nur erlaubte Räume
                try {
                    const d = await roomsAuthFn(token);
                    if (c.gone) return;
                    const box = String(d.box || '');
                    if (!/^[0-9a-f]{64}$/.test(box)) throw new Error('Anmeldung abgelehnt');
                    if (c.box && c.box !== box) { roomBoxes.get(c.box)?.delete(c); unsubAll(c); }
                    if (!roomBoxes.has(box)) roomBoxes.set(box, new Set());
                    if (!roomBoxes.get(box).has(c) && roomBoxes.get(box).size >= BOX_CONNS) throw new Error('Zu viele Verbindungen für dieses Konto');
                    c.box = box; c.token = token; c.authed = true; c.roomsScope = true; c.authAt = Date.now(); c.allowed = roomIds(d.rooms); c.allowedAt = Date.now(); c.subs = c.subs || new Set();
                    roomBoxes.get(box).add(c);
                    c.send({ t: 'ready', box, rooms: true });
                } catch (e) { c.send({ t: 'error', error: String(e.message || e) }); c.close(4003, 'abgelehnt'); }
                return;
            }
            if (push) {
                try {
                    const box = await pushAuthFn(token);
                    if (c.gone) return;
                    if (c.box && c.box !== box) { pushBoxes.get(c.box)?.delete(c); }
                    c.box = box; c.token = token; c.authed = true; c.push = true; c.authAt = Date.now();
                    if (!pushBoxes.has(box)) pushBoxes.set(box, new Set());
                    pushBoxes.get(box).add(c);
                    c.send({ t: 'ready', box, push: true });
                } catch (e) { c.send({ t: 'error', error: String(e.message || e) }); c.close(4003, 'abgelehnt'); }
                return;
            }
            try {
                const { box, uid } = identity(await authFn(token));
                if (c.gone) return;
                if (!/^[0-9a-f]{64}$/.test(box)) throw new Error('Anmeldung abgelehnt');
                if (c.box && c.box !== box) { boxes.get(c.box)?.delete(c); }
                if (!boxes.has(box)) boxes.set(box, new Set());
                if (!boxes.get(box).has(c) && boxes.get(box).size >= BOX_CONNS) throw new Error('Zu viele Verbindungen für dieses Konto');
                c.box = box; c.uid = uid; c.token = token; c.authed = true; c.authAt = Date.now();
                boxes.get(box).add(c);
                c.send({ t: 'ready', box, send: !!uid });
                const q = (queue.get(box) || []).filter(x => x.exp > Date.now()); queue.delete(box);
                for (const x of q) c.send(x.from ? { t: 'msg', msg: x.msg, from: x.from } : { t: 'msg', msg: x.msg });
            } catch (e) { c.send({ t: 'error', error: String(e.message || e) }); c.close(4003, 'abgelehnt'); }
            return;
        }
        if (!c.authed) return c.send({ t: 'error', error: 'Erst anmelden (hello)' });
        if (c.push) return c.send({ t: 'error', id: m.id, error: 'Push-Verbindung: nur Empfang' });
        if (c.roomsScope) {   // 9.5: abonnieren / abbestellen
            if (m.t !== 'sub' && m.t !== 'unsub') return c.send({ t: 'error', id: m.id, error: 'Raum-Verbindung: nur sub/unsub' });
            const room = Number(m.room);
            if (!Number.isInteger(room) || room <= 0) return c.send({ t: 'error', id: m.id, error: 'Raum ungültig' });
            if (m.t === 'unsub') { unsub(c, room); return c.send({ t: 'unsubbed', room }); }
            if (c.subs.has(room)) return c.send({ t: 'subbed', room });
            if (c.subs.size >= ROOM_SUBS) return c.send({ t: 'error', id: m.id, room, error: 'Zu viele Räume' });
            if (!c.allowed.has(room) && Date.now() - c.allowedAt > ROOM_REFRESH) {   // vielleicht gerade beigetreten → Webseite neu fragen
                c.allowedAt = Date.now();
                try { const d = await roomsAuthFn(c.token); if (String(d.box) !== c.box) return c.close(4003, 'Konto geändert'); c.allowed = roomIds(d.rooms); } catch (e) { return c.close(4003, 'Freigabe entzogen'); }
                if (c.gone) return;
            }
            if (!c.allowed.has(room)) return c.send({ t: 'error', id: m.id, room, error: 'Kein Zugriff auf diesen Raum' });
            c.subs.add(room);
            if (!roomSubs.has(room)) roomSubs.set(room, new Set());
            roomSubs.get(room).add(c);
            return c.send({ t: 'subbed', room });
        }
        if (m.t === 'send') {
            const to = String(m.to || '').toLowerCase(), raw = String(m.msg ?? '');
            if (!c.uid) return c.send({ t: 'error', id: m.id, error: 'Absender nicht prüfbar – die Webseite muss aktualisiert werden.' });
            if (!/^[0-9a-f]{64}$/.test(to)) return c.send({ t: 'error', id: m.id, error: 'Empfänger ungültig' });
            if (!raw || raw.length > MAX_LEN) return c.send({ t: 'error', id: m.id, error: 'Nachricht leer oder zu lang' });
            const br = boxRate.get(c.box) || { s: 0, n: 0 };
            if (br.s !== sec) { br.s = sec; br.n = 0; }
            boxRate.set(c.box, br);
            if (++br.n > BOX_RATE) return c.send({ t: 'error', id: m.id, error: 'Zu viele Nachrichten' });
            // 9.4: Absender setzt der Dienst – ein mitgeschicktes „from“ zählt nicht
            let o; try { o = JSON.parse(raw); } catch (e) { o = null; }
            if (!o || typeof o !== 'object' || Array.isArray(o)) return c.send({ t: 'error', id: m.id, error: 'Nachricht muss ein JSON-Objekt sein' });
            delete o.from; o.from = c.uid;
            const msg = JSON.stringify(o);
            if (msg.length > MAX_LEN + 200) return c.send({ t: 'error', id: m.id, error: 'Nachricht zu lang' });
            const live = deliver(to, msg, c.uid);
            return c.send({ t: 'sent', id: m.id, live });
        }
        c.send({ t: 'error', error: 'Unbekannt' });
    }
    // Lebenszeichen + Freigabe regelmäßig neu prüfen
    const timer = setInterval(async () => {
        for (const set of [...boxes.values(), ...pushBoxes.values(), ...roomBoxes.values()]) for (const c of set) {
            if (!c.alive) { c.sock.destroy(); continue; }
            c.alive = false; if (!c.sock.destroyed) c.sock.write(frame(9, ''));
            if (Date.now() - c.authAt > REAUTH) {
                c.authAt = Date.now();
                if (c.roomsScope) {   // 9.5: erlaubte Räume neu – entzogene Räume sofort abbestellen
                    roomsAuthFn(c.token).then(d => { if (String(d.box) !== c.box) return c.close(4003, 'Konto geändert'); c.allowed = roomIds(d.rooms); c.allowedAt = Date.now(); for (const r of [...c.subs]) if (!c.allowed.has(r)) { unsub(c, r); c.send({ t: 'room', room: r, ev: 'revoked', id: 0 }); } }).catch(() => c.close(4003, 'Freigabe entzogen'));
                    continue;
                }
                (c.push ? pushAuthFn : authFn)(c.token).then(b => { const id = c.push ? { box: b } : identity(b); if (id.box !== c.box || (!c.push && id.uid !== c.uid)) c.close(4003, 'Konto geändert'); }).catch(() => c.close(4003, 'Freigabe entzogen'));
            }
        }
        for (const [b, q] of queue) { const k = q.filter(x => x.exp > Date.now()); if (k.length) queue.set(b, k); else queue.delete(b); }
        boxRate.clear();
    }, PING);
    timer.unref?.();

    const server = http.createServer((req, res) => {
        const path = req.url.split('?')[0].replace(/^\/live/, '') || '/';
        if (path === '/health') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ ok: true, service: 'ghostnode-live', conns: stats.conns, boxes: boxes.size, push: pushBoxes.size, rooms: roomSubs.size, room_events: stats.room, pushed: stats.pushed, sent: stats.sent, queued: stats.queued, uptime_s: Math.round((Date.now() - stats.started) / 1000) })); }
        if (path === '/room' && req.method === 'POST') {   // 9.5: Webseite meldet eine Änderung in einem Chatraum (nur IDs)
            const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) && !req.headers['x-forwarded-for'];
            const ok = local && secret.length >= 32 && crypto.timingSafeEqual(Buffer.from(sha(String(req.headers['x-ghostnode-live'] || ''))), Buffer.from(sha(secret)));
            if (!ok) { res.writeHead(403); return res.end(); }
            let b = ''; req.on('data', d => { b += d; if (b.length > 4096) req.destroy(); });
            req.on('end', () => {
                let o = {}; try { o = JSON.parse(b); } catch (e) { /* leer */ }
                const room = Number(o.room), id = Number(o.id) || 0, ev = String(o.ev || ''), revoke = String(o.revoke || '');
                if (!Number.isInteger(room) || room <= 0 || !EVRE.test(ev) || !Number.isInteger(id) || id < 0 || (revoke && !/^[0-9a-f]{64}$/.test(revoke))) { res.writeHead(400); return res.end(); }
                let n = 0;
                if (revoke) for (const c of roomBoxes.get(revoke) || []) c.allowed.delete(room);   // auch andere Verbindungen dieses Kontos
                for (const c of [...(roomSubs.get(room) || [])]) {
                    if (revoke) { if (c.box !== revoke) continue; unsub(c, room); c.allowed.delete(room); c.send({ t: 'room', room, ev: 'revoked', id: 0 }); n++; continue; }
                    c.send({ t: 'room', room, ev, id }); n++;
                }
                stats.room++;
                res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, delivered: n }));
            });
            return;
        }
        if (path === '/notify' && req.method === 'POST') {
            const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) && !req.headers['x-forwarded-for'];
            const ok = local && secret.length >= 32 && crypto.timingSafeEqual(Buffer.from(sha(String(req.headers['x-ghostnode-live'] || ''))), Buffer.from(sha(secret)));
            if (!ok) { res.writeHead(403); return res.end(); }
            let b = ''; req.on('data', d => { b += d; if (b.length > 4096) req.destroy(); });
            req.on('end', () => {
                let o = {}; try { o = JSON.parse(b); } catch (e) { /* leer */ }
                const box = String(o.box || ''), kind = String(o.kind || '').slice(0, 30);
                if (!/^[0-9a-f]{64}$/.test(box) || !/^[a-z_]+$/.test(kind)) { res.writeHead(400); return res.end(); }
                let n = 0; for (const c of boxes.get(box) || []) { c.send({ t: 'notify', kind }); n++; }
                if (!ADULT.test(kind)) for (const c of pushBoxes.get(box) || []) { c.send({ t: 'notify', kind }); n++; stats.pushed++; }   // 9.2: Push nie mit 18+-Arten
                res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, delivered: n }));
            });
            return;
        }
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('GhostNode Live – WebSocket unter /live/ws');
    });
    server.on('upgrade', (req, sock) => {
        const path = req.url.split('?')[0].replace(/^\/live/, '');
        const key = String(req.headers['sec-websocket-key'] || '');
        if (path !== '/ws' || String(req.headers.upgrade || '').toLowerCase() !== 'websocket' || !/^[A-Za-z0-9+/]{22}==$/.test(key)) { sock.end('HTTP/1.1 400 Bad Request\r\n\r\n'); return; }
        const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
        sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
        sock.setNoDelay(true);
        attach(sock);
    });
    server.on('close', () => clearInterval(timer));
    return { server, stats, boxes, pushBoxes, roomBoxes, roomSubs, queue, deliver };
}
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

module.exports = { createLive, identity, boxOf };

if (require.main === module) {
    const port = Number(process.env.PORT) || 18093, host = process.env.HOST || '127.0.0.1';
    if (String(process.env.LIVE_SECRET || '').length < 32) console.warn('⚠ LIVE_SECRET fehlt oder ist zu kurz – Anmeldung bei der Webseite und /notify gehen nicht.');
    const { server } = createLive();
    server.listen(port, host, () => console.log(new Date().toISOString(), 'GhostNode Live auf', host + ':' + port));
}
