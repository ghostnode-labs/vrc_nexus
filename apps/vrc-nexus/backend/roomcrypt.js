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
const { str, int, clip, UserError } = require('./util');
const { weakPoint, deviceId } = require('./e2ee');
const { ChatTrust } = require('./chattrust');

const ROTATE_N = 100, ROTATE_MS = 7 * 86400000, MAX_STEPS = 2000, KEEP_CACHE = 2000;
const MAX_TEXT = 4000, REPORT_MS = 86400000;   // wie die Webseite bei Meldungen: längeren Text oder weiter abweichende Zeit prüft sie nicht
const PEERS_ROOM = 500, PEERS_SENDER_ROOM = 100, PEERS_SENDER = 600, MAX_SEEN = 5000, LEARN_GAP = 10 * 60000, LEARN_RETRY = 60000;
const MAX_EMOJI = 8, NET_STOP = 3, BATCH = 20, PAUSE = 20000, IDLE = 5, AGAIN_MS = 10 * 60000;   // Verteilen: nach 3 Netzfehlern in Folge aufhören, Rest im Hintergrund in Schüben
const CTX = 'nexus-room-v1';
const RAW_E = Buffer.from('302a300506032b6570032100', 'hex');
const rid = () => crypto.randomBytes(8).toString('hex');
const sha = t => crypto.createHash('sha256').update(String(t), 'utf8').digest('hex');
const reportPayload = (room, mid, ts, text) => CTX + '\n' + room + '\n' + mid + '\n' + ts + '\n' + sha(text);
const aadOf = (room, sid, i) => Buffer.from('nexus-room|' + room + '|' + sid + '|' + i);
function devSign(privB64, data) { return crypto.sign(null, Buffer.from(data), crypto.createPrivateKey({ key: Buffer.from(privB64, 'base64'), format: 'der', type: 'pkcs8' })).toString('base64'); }
function devVerify(pubB64, data, sig) {
    try { const raw = Buffer.from(str(pubB64), 'base64'); if (raw.length !== 32 || weakPoint(raw) || weakPoint(Buffer.from(str(sig), 'base64'))) return false; return crypto.verify(null, Buffer.from(data), crypto.createPublicKey({ key: Buffer.concat([RAW_E, raw]), format: 'der', type: 'spki' }), Buffer.from(str(sig), 'base64')); }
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

/** Antworten der Webseite: Meldung nicht nachprüfbar · schon gemeldet */
const NOPROOF = /Signatur|Zeitstempel|^Bild fehlt/, AGAIN = /^Schon gemeldet/, STAFF = /\s*Die gemeldete Person gehört selbst zum Team[\s\S]*$/;
/** öffentlicher Signaturschlüssel eines Geräts: laut Liste, sonst der gemerkte (auch wenn das Gerät inzwischen abgemeldet ist) – passt immer zur Geräte-ID */
function deviceKey(trust, who, dev, listed) {
    const k = str(((listed || []).find(d => d.device === dev) || {}).ik_sig) || str((trust.pin(who, dev) || {}).ik_sig);
    return k && deviceId(k) === dev ? k : '';
}
/** Zusatzangaben einer Meldung; Webseiten, die sie nicht kennen, übergehen sie */
const reportBody = (body, key, category) => Object.assign(body, key ? { ik_sig: key } : {}, category === 'minor' ? { category } : {});
/** Meldung ohne Nachweis abgeben und genau das auch sagen; hinweis = wenn die Webseite das (noch) nicht annimmt */
async function sendUnverified(send, hinweis) {
    let d;
    try { d = await send(); } catch (e) { throw NOPROOF.test(String(e.message)) ? new UserError(hinweis) : e; }
    if (d && (d.verified || AGAIN.test(str(d.msg)))) return d;   // die Webseite konnte es doch prüfen / kennt die Meldung schon
    return Object.assign({}, d, { verified: false, msg: d && d.unverified && d.msg ? d.msg : 'Gemeldet – als „nicht bestätigt“.' });
}

/** Wer den Schlüssel nicht bekommen hat und warum (für die Oberfläche): kein Privat-Chat · Entscheidung über ein Gerät offen */
function memberHints({ skipped, held }, was) {
    const h = (held || []).length, n = (skipped || []).length - h;
    return (n > 0 ? [n + ' Mitglied(er) ohne eingerichteten Privat-Chat ' + was + '.'] : [])
        .concat(h ? [h + ' Mitglied(er) ' + was + ': Öffne den Privat-Chat mit ihnen und entscheide über ihr Gerät.'] : []);
}

/** empfangener Text für die Anzeige: höchstens n Einheiten, ohne halbes Zeichen am Ende (ältere Fassungen schnitten dort) */
const shownText = (t, n) => clip(t, n).replace(/[\ud800-\udbff]$/, '');

/** passt die Nachricht zu den Grenzen, in denen die Webseite eine Meldung nachprüfen kann? */
const provable = m => str(m.text).length <= MAX_TEXT && Math.abs(int(m.at) - int(m.created) * 1000) <= REPORT_MS;

/** Schlüssel, gegen die geprüft werden darf (Vertrauensliste, nicht bloß die Liste vom Server). pairs = [[person, gerät]] der angezeigten
 *  Einträge, listed = { person: [{device, ik_sig}] }, learned = Merker „schon nachgefragt“. → { person: [{device, ik_sig}] } */
async function trustedDevices(chat, trust, pairs, listed, learned) {
    const out = Object.create(null);
    if (!pairs.length) return out;
    const mine = str(chat.me().account.vrc_id).toLowerCase(), dev = await chat.device(), seen = new Set();
    let off = false;   // Nachfragen gerade nicht möglich → in diesem Durchgang nicht weiter versuchen
    for (const [author, id] of pairs) {
        if (seen.has(author + '|' + id) || !/^[0-9a-f]{16}$/.test(id)) continue;
        seen.add(author + '|' + id);
        const srv = ((Object.prototype.hasOwnProperty.call(listed, author) && listed[author]) || []).find(x => x.device === id);
        let key = '';
        if (author === mine && id === dev.id) key = !srv || srv.ik_sig === dev.idSig.pub ? dev.idSig.pub : '';
        else {
            if (!off && !trust.pin(author, id) && chat.learn && Date.now() - (learned.get(mine + '|' + author) || 0) > LEARN_GAP) {
                try { await chat.learn(author); learned.set(mine + '|' + author, Date.now()); } catch (e) { off = true; learned.set(mine + '|' + author, Date.now() - LEARN_GAP + LEARN_RETRY); }   // gerade nicht prüfbar → „nicht bestätigt“
            }
            key = trust.signer(author, id, srv ? srv.ik_sig : '');
        }
        if (key && deviceId(key) === id) (out[author] = out[author] || []).push({ device: id, ik_sig: key });
    }
    return out;
}

/** Mitglieder und Geräte merken; was neu ist, bleibt in state.news, bis die Anzeige es abholt. devs = { person: [Geräte-IDs] } */
function noteMembers(state, devs, me) {
    const news = state.news = state.news && state.news.m ? state.news : { m: [], d: [] };
    const add = (l, v) => { if (!l.includes(v)) l.push(v); };
    if (state.known) for (const [u, ids] of Object.entries(devs)) {
        if (u === me) continue;
        if (!state.known.includes(u)) add(news.m, u);
        else if (state.knownDev && ids.some(x => !(state.knownDev[u] || []).includes(x))) add(news.d, u);
    }
    state.known = Object.keys(devs);
    state.knownDev = devs;
    return news;
}
/** Geräte, die den Schlüssel über den Privat-Chat bekommen, in der Mitgliederliste aber fehlen → genauso als neues Gerät anzeigen */
function noteUnlisted(state, trust, who) {
    if (!state.news || !who.length) return;
    const all = trust.all();
    for (const u of who) {
        const e = all[u], ids = ((e && e.keys) || []).map(k => deviceId(k));
        if (ids.some(id => ((e.dev || {})[id] || {}).st === 'ok' && !((state.knownDev || {})[u] || []).includes(id)) && !state.news.d.includes(u)) state.news.d.push(u);
    }
}
const devMap = members => Object.fromEntries(members.map(m => [str(m.vrc_id).toLowerCase(), (m.devices || []).map(d => d.device).sort()]));
/** Prüfsumme über Personen UND Geräte: ändert sich eines, gibt es eine neue Sende-Kette */
const listHash = devs => sha(Object.entries(devs).map(([u, d]) => u + ':' + d.join('+')).sort().join(',')).slice(0, 32);

class RoomCrypt {
    /** call(a, body) = Anfrage an nexuscomm.php; chat = Chat-Objekt (Gerät, 1:1-Versand, verschlüsselter Speicher) */
    constructor(chat, call) { this.chat = chat; this.call = call; this.busy = new Map(); this.learned = new Map(); this.flushing = new Map(); this.pauseMs = PAUSE; this.resent = new Map(); this.againMs = AGAIN_MS; this.own = null; }
    get trust() { return this.chat.trust || (this.own = this.own || new ChatTrust(this.chat)); }
    /** Senden je Kanal nacheinander */
    lock(id, fn) { const p = (this.busy.get(id) || Promise.resolve()).then(fn, fn); this.busy.set(id, p.then(() => {}, () => {})); return p; }
    me() { return this.chat.me().account.vrc_id; }
    state() { return this.chat.get(this.chat.key('rc_state'), { rooms: {} }); }
    save(s) { this.chat.put(this.chat.key('rc_state'), s); }
    room(s, id) { s.rooms[id] = s.rooms[id] || { my: null, peers: {}, cache: {} }; return s.rooms[id]; }
    /** eingehender Sender-Schlüssel (nur über 1:1-E2E von „from“) */
    onKey(from, p) {
        const room = int(p.room), sid = str(p.sid), ck = Buffer.from(str(p.ck), 'base64'), pub = Buffer.from(str(p.sigPub), 'base64');
        if (!(room > 0) || !/^[0-9a-f]{16}$/.test(sid) || ck.length !== 32 || pub.length !== 32 || weakPoint(pub)) return false;
        const s = this.state(), r = this.room(s, room), who = str(from).toLowerCase(), k = who + '|' + sid;
        if (!r.peers[k]) r.peers[k] = { ck0: ck.toString('base64'), idx0: Math.max(0, int(p.idx)), sigPub: pub.toString('base64'), dev: str(p.dev).slice(0, 16), epoch: str(p.epoch).slice(0, 32), at: Date.now() };
        this.trimPeers(s, room, who);
        this.save(s);
        return true;
    }
    /** Schlüsselflut begrenzen: je Person (im Kanal und insgesamt) und je Kanal – gekürzt wird immer bei dem, der zu viel schickt */
    trimPeers(s, room, who) {
        const me = str(this.me()).toLowerCase(), of = k => k.slice(0, k.lastIndexOf('|'));
        const drop = (list, max) => { for (const x of list.sort((a, b) => a.at - b.at).slice(0, Math.max(0, list.length - max))) delete x.r.peers[x.k]; };
        const all = () => Object.values(s.rooms).flatMap(r => Object.keys(r.peers).map(k => ({ r, k, at: r.peers[k].at })));
        const here = s.rooms[room];
        if (who !== me) {
            drop(Object.keys(here.peers).filter(k => of(k) === who).map(k => ({ r: here, k, at: here.peers[k].at })), PEERS_SENDER_ROOM);
            drop(all().filter(x => of(x.k) === who), PEERS_SENDER);
        }
        const ks = Object.keys(here.peers);
        if (ks.length > PEERS_ROOM) {
            const cnt = Object.create(null); for (const k of ks) cnt[of(k)] = (cnt[of(k)] || 0) + 1;
            const rank = k => (of(k) === me ? 0 : cnt[of(k)]);
            for (const k of ks.sort((a, b) => (rank(b) - rank(a)) || (here.peers[a].at - here.peers[b].at)).slice(0, ks.length - PEERS_ROOM)) delete here.peers[k];
        }
        for (const [id, r] of Object.entries(s.rooms)) if (!r.my && !r.known && !Object.keys(r.peers).length && !Object.keys(r.cache).length) delete s.rooms[id];
    }
    /** neue Mitglieder/Geräte eines Kanals vormerken; take = für die Anzeige abholen */
    note(roomId, members, take) {
        const s = this.state(), r = this.room(s, roomId), news = noteMembers(r, devMap(members), str(this.me()).toLowerCase());
        if (take) r.news = { m: [], d: [] };
        this.save(s);
        return news;
    }
    /** eigene Sender-Sitzung prüfen/erneuern und an die aktuellen Mitglieder verteilen.
     *  Rückgabe: { info, dev, skipped, held } – skipped = nicht erreicht, held = davon wartet eine Entscheidung über das Gerät */
    async ensure(roomId, force) {
        const info = await this.call('enc_members', { room: roomId });
        const mine = str(this.me()).toLowerCase(), dev = await this.chat.device();
        this.note(roomId, info.members, false);
        const lh = listHash(devMap(info.members));
        const s = this.state(), r = this.room(s, roomId);
        const m = r.my;
        const now = info.members.map(x => str(x.vrc_id).toLowerCase());
        // m.to fehlt (Kette einer älteren Fassung): für wen sie bestimmt war, ist unbekannt → neue Kette
        if (!force && m && m.done !== false && Array.isArray(m.to) && m.epoch === info.epoch && m.lh === lh && m.count < ROTATE_N && Date.now() - m.created < ROTATE_MS) {
            const late = (m.todo || []).length ? await this.share(roomId, m.sid, now, BATCH) : { skipped: [], held: [] };   // beim letzten Mal nicht erreicht
            return Object.assign({ info, dev }, late);
        }
        const n = gNewSession(), skipped = [], todo = [];
        for (const x of info.members) if (str(x.vrc_id).toLowerCase() !== mine) ((x.devices || []).length ? todo : skipped).push(x.vrc_id);
        // sonst bekämen die eigenen anderen Geräte nie eine Kopie (mit anderen Empfängern geht sie ohnehin mit)
        if (!todo.length && info.members.some(x => str(x.vrc_id).toLowerCase() === mine && (x.devices || []).some(d => d && d.device !== dev.id))) todo.push(mine);
        r.my = { sid: n.sid, ck: n.ck, idx: 0, count: 0, created: Date.now(), epoch: info.epoch, lh, sigPriv: n.sigPriv, sigPub: n.sigPub, to: now.filter(u => u !== mine), todo, done: false };
        r.peers[mine + '|' + n.sid] = { ck0: n.ck, idx0: 0, sigPub: n.sigPub, dev: dev.id, epoch: info.epoch, at: Date.now() };   // eigene Nachrichten später lesbar
        this.save(s);
        if (this.chat.keep) await this.chat.keep();   // neue Kette sichern, bevor sie verteilt wird
        const out = await this.share(roomId, n.sid, now);
        const s2 = this.state(), my = this.room(s2, roomId).my;
        if (my && my.sid === n.sid) { my.done = true; this.save(s2); }   // vorher abgebrochen → beim nächsten Mal neue Kette
        return { info, dev, skipped: skipped.concat(out.skipped), held: out.held };
    }
    /** Sender-Schlüssel der laufenden Kette an alle schicken, die ihn noch nicht haben (höchstens max). Netz/Server gerade nicht → bleibt vorgemerkt.
     *  members = gerade geholte Mitgliederliste: wer dort oder unter den Empfängern der Kette (my.to) fehlt, bekommt nichts und wird gestrichen */
    async share(roomId, sid, members, max) {
        const r = this.state().rooms[roomId] || {}, my = r.my, peer = my && r.peers[str(this.me()).toLowerCase() + '|' + sid], skipped = [], held = [], done = [];
        if (!my || my.sid !== sid || !peer) return { skipped, held, done: 0 };
        const payload = { t: 'rkey', room: roomId, sid, ck: peer.ck0, idx: peer.idx0, sigPub: peer.sigPub, epoch: my.epoch, dev: peer.dev };
        const me = str(this.me()).toLowerCase(), own = u => str(u).toLowerCase() === me;   // „ich“ = meine anderen bestätigten Geräte
        const may = u => members.includes(str(u).toLowerCase()) && (own(u) || (my.to || []).includes(str(u).toLowerCase()));
        let net = 0;
        for (const u of (my.todo || []).filter(may).slice(0, max || undefined)) {
            try { await this.chat.sendPayload(u, Object.assign({ id: rid(), at: Date.now() }, payload), own(u) ? { own: true } : undefined); done.push(u); net = 0; }
            catch (e) {
                if (e.net) { if (++net >= NET_STOP) break; continue; }
                done.push(u); if (!own(u)) { skipped.push(u); if (e.code === 'TRUST') held.push(u); } net = 0;
            }
        }
        const s = this.state(), x = s.rooms[roomId];
        if (x && x.my && x.my.sid === sid) {
            x.my.todo = (x.my.todo || []).filter(u => may(u) && !done.includes(u));
            noteUnlisted(x, this.trust, done.filter(u => !own(u) && !skipped.includes(u)).map(u => str(u).toLowerCase()));
            this.save(s);
            if (x.my.todo.length) this.flush(roomId);
        }
        return { skipped, held, done: done.length };
    }
    /** Gerät dieser Person hat neu begonnen (z. B. eingespielte Sicherung): Schlüssel der laufenden Ketten noch einmal vormerken. Geschickt wird
     *  wie immer nur, solange die Mitgliederliste dieselbe ist wie beim Anlegen der Kette – und nur an Personen, für die diese Kette bestimmt war
     *  (my.to). Die letzte Mitgliederliste reicht nicht: wer kurz dabei war, stünde sonst auf der alten Kette, die nach dem Austritt wieder gilt. */
    again(who) {
        who = str(who).toLowerCase();
        const k = Date.now(), own = who === str(this.me()).toLowerCase();
        if (k - (this.resent.get(who) || 0) < this.againMs) return Promise.resolve();
        // eigenes wieder angenommenes Gerät: jede eigene laufende Kette ist auch für dieses bestimmt
        const fits = r => r.my && r.my.done !== false && (own || (r.my.to || []).includes(who));
        const list = Object.entries(this.state().rooms).filter(([, r]) => fits(r)).map(([id]) => int(id));
        if (!list.length) return Promise.resolve();
        this.resent.set(who, k);
        // erst vormerken, wenn kein share() dieses Kanals mehr läuft: es schriebe sonst seine alte Liste darüber (nie hier darauf warten –
        // der Aufrufer hält die Chat-Sperre, die share() zum Senden braucht)
        return Promise.all(list.map(id => this.lock(id, () => {
            const s = this.state(), r = s.rooms[id];
            if (!r || !fits(r) || (r.my.todo || []).some(u => str(u).toLowerCase() === who)) return;
            r.my.todo = (r.my.todo || []).concat(who);
            this.save(s);
        }).then(() => this.flush(id)).catch(() => {})));
    }
    /** Rest der Verteilung im Hintergrund – nur solange Kette und Mitgliederliste noch gelten */
    flush(roomId) {
        if (this.flushing.has(roomId)) return;
        const left = () => { const m = (this.state().rooms[roomId] || {}).my; return m && m.done !== false && m.to && (m.todo || []).length ? m : null; };
        const run = async () => {
            try {
                for (let idle = 0; idle < IDLE;) {
                    await new Promise(r => { const t = setTimeout(r, this.pauseMs); if (t.unref) t.unref(); });
                    const n = await this.lock(roomId, async () => {
                        const m = left(); if (!m) return -1;
                        const info = await this.call('enc_members', { room: roomId }).catch(() => null);
                        if (!info) return 0;
                        if (info.epoch !== m.epoch || listHash(devMap(info.members)) !== m.lh) return -1;   // beim nächsten Senden gibt es ohnehin eine neue Kette
                        return (await this.share(roomId, m.sid, info.members.map(x => str(x.vrc_id).toLowerCase()), BATCH)).done;
                    });
                    if (n < 0) return;
                    idle = n ? 0 : idle + 1;
                }
            } catch (e) { /* Rest beim nächsten Senden */ } finally { this.flushing.delete(roomId); }
        };
        this.flushing.set(roomId, run());
    }
    /** verschlüsselt senden: {t:"msg"|"edit"|"react", text, ref, emoji, reply} */
    send(roomId, body) { return this.lock(int(roomId), () => this.sendNow(roomId, body, false)); }
    async sendNow(roomId, body, retry) {
        let e = await this.ensure(roomId, retry);
        if (!this.room(this.state(), roomId).my) e = await this.ensure(roomId, true);   // währenddessen verworfen (Gerät abgelehnt …)
        const { info, dev, skipped, held } = e;
        const s = this.state(), r = this.room(s, roomId), my = r.my;
        if (!my) throw new UserError('Geräte haben sich gerade geändert – bitte noch einmal senden.');
        const mid = rid(), at = Date.now(), text = clip(body.text, MAX_TEXT);
        const msg = { t: ['edit', 'react'].includes(body.t) ? body.t : 'msg', mid, at, text, dev: dev.id };
        if (body.ref) msg.ref = clip(body.ref, 16);
        if (body.reply) msg.reply = clip(body.reply, 16);
        if (body.emoji) msg.emoji = clip(body.emoji, 8);
        msg.rs = devSign(dev.idSig.priv, reportPayload(roomId, mid, at, text));
        const ck = Buffer.from(my.ck, 'base64'), aad = aadOf(roomId, my.sid, my.idx);
        const ct = seal(ghmac(ck, 1), aad, msg);
        const env = { v: 1, s: my.sid, i: my.idx, c: ct.toString('base64'), sig: gSign(my.sigPriv, Buffer.concat([aad, ct])) };
        my.ck = ghmac(ck, 2).toString('base64'); my.idx++; my.count++;
        this.save(s);
        if (this.chat.keep) await this.chat.keep();   // Kettenstand erst auf die Platte, dann senden (db.js keep)
        try {
            const d = await this.call('enc_post', { room: roomId, mid, dev: dev.id, env, epoch: info.epoch });
            const s2 = this.state(), r2 = this.room(s2, roomId), who = str(this.me()).toLowerCase();
            r2.cache[d.id] = Object.assign({ id: d.id, author: this.me(), created: d.created, verified: true }, msg);
            (r2.sentBy = r2.sentBy || {})[d.id] = dev.id;
            (r2.seen = r2.seen || {})[who + '|' + env.s + '|' + env.i] = d.id;
            this.save(s2);
            return { id: d.id, mid, skipped, held };
        } catch (e) {
            if (!retry && /epoch/.test(String(e.message))) return this.sendNow(roomId, body, true);   // Mitglieder gerade geändert → neue Kette, nochmal
            throw e;
        }
    }
    /** Signatur des Geräts prüfen. devs = NUR bestätigte Geräte (trustedDevices); außerhalb der Melde-Grenzen nie „bestätigt“ */
    check(roomId, m, device, devs) {
        const d = ((devs || {})[str(m.author).toLowerCase()] || []).find(x => x.device === device);
        return !!d && provable(m) && devVerify(d.ik_sig, reportPayload(roomId, m.mid, int(m.at), str(m.text)), m.rs);
    }
    /** eine Zeile vom Server entschlüsseln (mit Zwischenspeicher) */
    decryptRow(roomId, row, devs, st) {
        const r = this.room(st, roomId);
        const sentBy = r.sentBy = r.sentBy || {};   // Nummer → Gerät laut Server (neben dem Zwischenspeicher)
        if (row.deleted) { delete r.cache[row.id]; delete sentBy[row.id]; return { id: row.id, author: row.author, created: row.created, deleted: true }; }
        const show = m => Object.assign({}, m, { text: shownText(m.text, MAX_TEXT) });   // gespeichert bleibt der signierte Text
        const old = r.cache[row.id];
        if (old) {
            sentBy[row.id] = sentBy[row.id] || str(row.device);
            old.verified = this.check(roomId, old, sentBy[row.id], devs);
            return show(old);
        }
        const env = row.env || {}, author = str(row.author).toLowerCase();
        const peer = r.peers[author + '|' + str(env.s)];
        if (!peer) return { id: row.id, author, created: row.created, pending: true };
        const i = int(env.i), ct = Buffer.from(str(env.c), 'base64'), aad = aadOf(roomId, str(env.s), i);
        if (ct.length < 17 || !gVerify(peer.sigPub, Buffer.concat([aad, ct]), env.sig)) return { id: row.id, author, created: row.created, broken: 'Signatur der Sitzung ungültig' };
        let p;
        try { p = open(keyAt(peer, i), aad, ct); } catch (e) { return { id: row.id, author, created: row.created, broken: e.message }; }
        if (!p || typeof p !== 'object') return { id: row.id, author, created: row.created, broken: 'Unbekanntes Format' };
        if (str(p.mid) !== str(row.mid)) return { id: row.id, author, created: row.created, broken: 'Nachrichten-ID passt nicht' };
        const slot = author + '|' + str(env.s) + '|' + i, seen = r.seen = r.seen || {};
        if (seen[slot] !== undefined && seen[slot] !== row.id) return { id: row.id, author, created: row.created, duplicate: true };
        // Nachrichten von vor dieser Merkliste erkennt man an ihrer (signierten) Kennung
        if (Object.values(r.cache).some(c => c.id !== row.id && c.mid === p.mid && str(c.author).toLowerCase() === author)) return { id: row.id, author, created: row.created, duplicate: true };
        seen[slot] = row.id;
        const sk = Object.keys(seen); if (sk.length > MAX_SEEN) for (const k of sk.sort((a, b) => seen[a] - seen[b]).slice(0, sk.length - MAX_SEEN)) delete seen[k];
        const out = { id: row.id, author, created: row.created, t: p.t, mid: p.mid, at: int(p.at), text: str(p.text), ref: str(p.ref), reply: str(p.reply), emoji: typeof p.emoji === 'string' ? clip(p.emoji, MAX_EMOJI) : '', rs: str(p.rs) };
        out.verified = this.check(roomId, out, str(row.device), devs);
        sentBy[row.id] = str(row.device);
        r.cache[row.id] = out;
        const ks = Object.keys(r.cache); if (ks.length > KEEP_CACHE) for (const k of ks.slice(0, ks.length - KEEP_CACHE)) { delete r.cache[k]; delete sentBy[k]; }
        return show(out);
    }
    /** Verlauf holen + entschlüsseln; Bearbeitungen/Reaktionen werden auf die Nachricht angewendet */
    async history(roomId, opts = {}) {
        const [h, info] = await Promise.all([this.call('enc_history', { room: roomId, before: int(opts.before), quiet: opts.quiet ? 1 : 0 }), this.call('enc_members', { room: roomId })]);
        const listed = {}; for (const m of info.members) listed[str(m.vrc_id).toLowerCase()] = m.devices || [];
        const ids = new Set(), raw = [];
        for (const x of [...h.items].sort((a, b) => a.id - b.id)) if (!ids.has(x.id)) { ids.add(x.id); raw.push(x); }   // aufsteigend: bei Doppelten zählt die ältere
        const devs = await trustedDevices(this.chat, this.trust, raw.filter(x => !x.deleted).map(x => [str(x.author).toLowerCase(), str(x.device)]), listed, this.learned);
        const news = this.note(roomId, info.members, true);
        const st = this.state();
        const rows = raw.map(x => this.decryptRow(roomId, x, devs, st)).filter(x => !x.duplicate);
        this.save(st);
        return { items: RoomCrypt.fold(rows), members: info.members.map(m => ({ vrc_id: m.vrc_id, devices: m.devices.length })), epoch: info.epoch, new_members: news.m, new_devices: news.d };
    }
    /** Steuernachrichten (edit/react) auf Nachrichten anwenden – Bearbeiten nur durch dieselbe Person; eine unbestätigte Bearbeitung macht die Nachricht unbestätigt */
    static fold(rows) {
        const byMid = new Map(), out = [];
        for (const m of rows) if (!m.t || m.t === 'msg') { const o = Object.assign({ reacts: Object.create(null) }, m); if (m.mid && !byMid.has(m.mid)) byMid.set(m.mid, o); out.push(o); }
        for (const m of rows) {
            const to = m.ref ? byMid.get(m.ref) : null;
            if (!to) continue;
            if (m.t === 'edit' && to.author === m.author) { to.text = m.text; to.edited = m.at; if (!m.verified) to.verified = false; }
            if (m.t === 'react' && m.emoji) { const r = to.reacts, em = clip(m.emoji, MAX_EMOJI), who = r[em] = r[em] || []; const i = who.indexOf(m.author); if (i >= 0) who.splice(i, 1); else who.push(m.author); if (!who.length) delete r[em]; }
        }
        return out;
    }
    /**
     * nachprüfbare Meldung: entschlüsselter Text + Signatur + öffentlicher Schlüssel des Absender-Geräts gehen an die Webseite (nur diese eine
     * Nachricht). Es zählt der angezeigte Text, also die letzte Bearbeitung. Passt deren Signatur nicht, geht die letzte Fassung mit gültiger
     * Signatur hinaus und der angezeigte Text steht „nicht bestätigt“ beim Grund; gibt es keine, wird der angezeigte Text mit unverified gemeldet.
     */
    async report(roomId, id, reason, category) {
        const r = this.room(this.state(), roomId), cache = r.cache, m = cache[int(id)];
        if (!m) throw new UserError('Nachricht nicht entschlüsselt – Melden geht nur mit lesbaren Nachrichten.');
        const versions = !m.t || m.t === 'msg' ? [m].concat(Object.values(cache).filter(e => e.t === 'edit' && e.ref === m.mid && str(e.author).toLowerCase() === str(m.author).toLowerCase()).sort((a, b) => a.id - b.id)) : [m];
        const shown = versions[versions.length - 1], who = str(m.author).toLowerCase();
        let list = [];
        try { const info = await this.call('enc_members', { room: roomId }); list = (info.members.find(x => str(x.vrc_id).toLowerCase() === who) || {}).devices || []; } catch (e) { /* ohne Liste */ }
        const keyOf = v => deviceKey(this.trust, who, str((r.sentBy || {})[v.id]), list);
        // passt die Signatur? (Schlüssel unbekannt: die Webseite entscheidet) – neueste Fassung zuerst, für die bisherige Webseite auch die neueste innerhalb ihrer Grenzen
        const good = versions.slice().reverse().filter(v => { if (!v.rs) return false; const k = keyOf(v); return !k || devVerify(k, reportPayload(roomId, v.mid, int(v.at), str(v.text)), v.rs); });
        const body = (v, text, why) => reportBody({ room: roomId, id: v.id, text, ts: v.at, rsig: str(v.rs), reason: clip(why, 300) }, keyOf(v), category);
        for (const v of [...new Set([good[0], good.find(provable)])].filter(Boolean)) try {
            const d = await this.call('enc_report', body(v, str(v.text), (v === shown ? '' : 'Nicht bestätigt – angezeigt wird: „' + clip(shown.text, 120) + '“. ') + str(reason)));   // signiert ist der ganze Text
            return v === shown || AGAIN.test(str(d && d.msg)) ? d : Object.assign({}, d, { msg: 'Gemeldet: die letzte Fassung mit gültiger Signatur. Der angezeigte Text steht als „nicht bestätigt“ dabei.' + ((STAFF.exec(str(d && d.msg)) || [''])[0]) });
        } catch (e) { if (!NOPROOF.test(String(e.message))) throw e; }   // die Webseite kann die Signatur doch nicht prüfen
        return sendUnverified(() => this.call('enc_report', Object.assign(body(shown, shownText(shown.text, MAX_TEXT), str(reason)), { unverified: 1 })), 'Nicht bestätigt: Die Webseite kann Signatur oder Zeit dieser Nachricht nicht prüfen und nimmt die Meldung noch nicht an. Bitte wende dich direkt an das Team des Servers.');
    }
    forget(roomId) { const s = this.state(); delete s.rooms[roomId]; this.save(s); }
}

module.exports = { RoomCrypt, reportPayload, devVerify, devSign, keyAt, trustedDevices, noteMembers, noteUnlisted, sendUnverified, memberHints, shownText, deviceKey, reportBody, NOPROOF };
