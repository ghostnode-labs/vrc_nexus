'use strict';
/*
 * Nexus-Privat-Chat (1:1) – Ende-zu-Ende-verschlüsselt (e2ee.js: X3DH + Double Ratchet), GhostNode ist nur Briefkasten (nexuschat.php).
 *   - Geräte-Schlüssel, Sitzungen und Nachrichtenverlauf liegen NUR auf diesem Gerät, verschlüsselt gespeichert.
 *   - Jede Nachricht geht an alle Geräte der Gegenseite und (zum Abgleich) an die eigenen anderen Geräte.
 *   - Sicherheitsnummer je Kontakt; ändern sich die Geräte-Schlüssel der Gegenseite, wird das deutlich angezeigt.
 *   - Welche Geräte Nachrichten bekommen und senden dürfen, entscheidet die Vertrauensliste (chattrust.js); Sitzungen verwaltet chatsess.js.
 *   - Chat ist freiwillig: erst beim ersten Öffnen wird ein Geräte-Schlüssel erzeugt und veröffentlicht.
 * 8.3: Protokoll-Aushandlung – jedes Gerät veröffentlicht „protos“. Können beide Geräte „signal-v1“ (offizielle Signal-Bibliothek
 *   libsignal, PQXDH + Double Ratchet, backend/signal.js – nur Desktop), wird jede NEUE Sitzung damit aufgebaut; sonst und für
 *   bestehende Sitzungen bleibt „nexus-v1“ (e2ee.js). Der Verlauf liegt entschlüsselt (lokal verschlüsselt) vor und bleibt lesbar.
 * Seit 3.5 auch in der Android-App (X25519/Ed25519/AES-GCM über @noble im Krypto-Shim, gleiches Schlüsselformat wie am PC).
 * 3.4: Reaktionen, Antworten, Bearbeiten/Löschen, Gelesen-Häkchen, 💓 Puls teilen, Bilder/GIFs (auf dem Gerät mit AES-256-GCM
 *   verschlüsselt, als Chiffretext auf der Webseite – Schlüssel nur in der E2E-Nachricht), Anheften, Merken, Geräte-Übersicht.
 *   Alles läuft als verschlüsselte Steuer-Nachricht über denselben Briefkasten – die Webseite sieht davon nichts.
 * 3.5: private Gruppenchats nach dem Megolm-Prinzip (eigene Umsetzung):
 *   - Jedes Mitglied (je Gerät) hat eine Sender-Sitzung: Kettenschlüssel ck + Zähler + Ed25519-Signaturschlüssel.
 *     Nachrichtenschlüssel = HMAC(ck, 0x01), danach ck = HMAC(ck, 0x02) → alte Schlüssel lassen sich nicht zurückrechnen.
 *   - Die Sender-Schlüssel gehen NUR über die vorhandenen 1:1-Sitzungen (X3DH + Double Ratchet) an die Mitglieder.
 *   - Jede Gruppennachricht: AES-256-GCM + Signatur des Absenders; der Briefkasten sieht nur Chiffretext.
 *   - Ändert sich die Mitgliederliste (oder nach 100 Nachrichten / 7 Tagen), baut jedes Mitglied vor der nächsten
 *     Nachricht eine NEUE Sender-Sitzung und verteilt sie nur an die aktuellen Mitglieder – Entfernte lesen nichts Neues mit.
 *   - Mitglieder verwaltet die Person, die die Gruppe erstellt hat (Admin der Gruppe); verlassen kann jede/r.
 * 9.9: Sprach-Nachrichten (backend/chatvoice.js – Datei mit Zufallsschlüssel AES-256-GCM, Schlüssel + Hash nur in der E2E-Nachricht) und
 *   Nachrichten an Personen ohne Nexus (backend/chatwait.js – Inhalt bleibt auf diesem Gerät, Server kennt nur „wartet auf“).
 */
const Z = require('./zeichen');   // eigene Zeichen (Schrift der Oberfläche) – alles, was die App verlässt, bleibt reiner Text
const crypto = require('crypto');
const E = require('./e2ee');
const { SignalProto, PROTO: SIGNAL, remoteCapable } = require('./signal');
const { Sessions, canon } = require('./chatsess');
const { ChatTrust, same } = require('./chattrust');
const NEXUS = 'nexus-v1', SES2 = 'nexus-ses2', DOWN = 'down';
const PROTO_V = 2;            // Stand der veröffentlichten Protokoll-Liste (2 = mit nexus-ses2)
const RETRY_MS = 86400000;    // Prüfung des Absender-Geräts gerade nicht möglich (Netz): Nachricht so lange im Briefkasten lassen
const HEAL_MS = 6 * 3600000;  // Sitzung mit einem Gerät höchstens so oft von selbst neu aufbauen
const OWN_CHECK_MS = 10 * 60000;
const TAKE_MS = 30000;        // so lange darf das Nachfragen beim Server während eines Abrufs höchstens dauern – der Rest folgt beim nächsten
const KEEP_FIRST = ['send', 'ack', 'publish'];
const { str, int, cut, now, UserError } = require('./util');
const CV = require('./chatvoice');
const { ChatPair } = require('./chatpair');
const { ChatWait } = require('./chatwait');

const BASE = () => (process.env.NEXUS_CHAT_BASE || process.env.NEXUS_ACCT_BASE || process.env.NEXUS_RELAY_BASE || require('./servers').nexus()).replace(/\/+$/, '');
const UID = /^(?:usr_[0-9a-f-]{36}|[0-9a-z]{10})$/;   // auch kurze IDs älterer Konten
const KEEP = 500;
const REMOVED = 'Dieses Gerät wurde aus deinem Chat entfernt. Die Schlüssel sind verworfen, der Verlauf bleibt. Richte den Chat neu ein, wenn du ihn hier wieder nutzen willst.';
const CERT_LINE = 'Neue Sicherheitsnummer, weil ein bestätigtes Gerät dazukam.';
const REV_LINE = 'Diese Person hat ein Gerät entfernt – neue Sicherheitsnummer.';
const REV_KEEP_MS = 7 * 86400000, REV_ABSENT_MS = 10 * 60000;   // Meldungen über entfernte Geräte: so lange wird wiederholt
const SELF_MSG = 'Das bist du selbst – einen Chat mit dir selbst gibt es nicht.';   // Nachrichten je Unterhaltung auf dem Gerät
const EMOJI = ['❤️', '😂', '👍', '😮', '😢', '🔥', '🦊', '🐾'];
const IMG_MAX = 4 * 1048576;   // Bilder bis 4 MB (verschlüsselt ≈ gleich groß, passt sicher durch PHP-Upload-Grenzen)
const MIME = b => b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b.slice(0, 3).toString() === 'GIF' ? 'image/gif'
    : b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP' ? 'image/webp' : '';
const rid = () => crypto.randomBytes(8).toString('hex');
const CONV = /^(?:usr_[0-9a-f-]{36}|[0-9a-z]{10}|g:[0-9a-f]{16})$/;   // 1:1 (VRChat-ID) oder Gruppe (g:…)
const isGroup = c => /^g:[0-9a-f]{16}$/.test(str(c));
const GMAX = 50;              // Mitglieder je Gruppe
const G_SKEW_MS = 5 * 60000, G_TOMB_MAX = 100;   // vorgehende Uhr höchstens so weit glauben; Merker je Gruppe
// Abstände je GERÄT (wie assets/js/gchat-groups.js der Webseite): lang und gemerkt nur bei nachweislich unbrauchbarem Schlüssel-Paket,
// Vorübergehendes (keine Antwort, 5xx, 408, 429, Abfragefehler) nur eine kurze Pause im Arbeitsspeicher. G_TOLD_MS: ein Hinweis je Zeitraum
const G_BAD_MS = 10 * 60000, G_BAD_MAX = 6 * 3600000, G_SOON_MS = 5000, G_SOON_MAX = 60000, G_TOLD_MS = 6 * 3600000, G_CHAINS = 64;
const G_UNREACHABLE = 'Nicht gesendet: Gerade ist kein Mitglied erreichbar. Bitte später noch einmal versuchen.';
const G_RESTORED = 'Nach dem Wiederherstellen: Bitte prüfe die Mitglieder deiner Gruppen.';
const G_OWN_MISSING = 'Hinweis: Ein anderes Gerät von dir bekommt gerade keine Nachrichten dieser Gruppe.';
const G_NO_DEVICE = 'Nicht erreicht: {name} hat gerade kein erreichbares Gerät. Es wird weiter versucht.';
const G_OWN_TRUST = 'Nicht erreicht: dein anderes Gerät. Entscheide unter Chat → Geräte darüber – danach liest es hier wieder mit.';
const G_NOTE_MS = 30 * 86400000, G_NOTE_WAIT_MS = 20000, G_NOTE_WAIT_MAX = 3600000;   // Vorgemerktes: so lange und in diesen Abständen
// Mitglieder einer Gruppe: Kennungen genau wie der Server (NW_UID) – mit einer anderen scheiterte jede Anfrage
const GUID = /^(?:usr_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-z]{10})$/;
/*
 * Alte und gleichzeitige Änderungen an Gruppen (wie assets/js/gchat-groups.js der Webseite): „at“ je Gruppe und die Merker „gone“/„back“
 * (entfernt/wieder aufgenommen je Person, Zeit). Entfernen gewinnt, nur ein ausdrückliches Aufnehmen holt jemanden zurück.
 */
/* Die Merker kommen nach EINER Uhr (der des Erstellers) und werden nur untereinander verglichen – sie werden deshalb nie auf die eigene
 * Uhr gekürzt (sonst gälte ein alter Stand später als neuer). Jede neue Änderung wird größer gesetzt als die vorige, nichts friert ein. */
const G_FAR = 8e15;   // Obergrenze, damit „+1“ immer eine ganze Zahl bleibt
const gTombs = v => {
    const out = {};
    if (v && typeof v === 'object') for (const [k, at] of Object.entries(v).slice(0, 200)) if (GUID.test(k) && int(at) > 0) out[k] = Math.min(int(at), G_FAR);
    return out;
};
const gMerge = (a, b) => {
    const out = Object.assign({}, a);
    for (const [k, at] of Object.entries(b)) if (at > (out[k] || 0)) out[k] = at;
    const keys = Object.keys(out);
    if (keys.length > G_TOMB_MAX) for (const k of keys.sort((x, y) => out[x] - out[y]).slice(0, keys.length - G_TOMB_MAX)) delete out[k];
    return out;
};
const gRemoved = (g, who) => ((g.gone || {})[who] || 0) > ((g.back || {})[who] || 0);
const sameSet = (a, b) => a.length === b.length && a.every(x => b.includes(x));
const G_ROTATE_N = 100, G_ROTATE_MS = 7 * 86400000;
const RAW_E = Buffer.from('302a300506032b6570032100', 'hex');
/** Ketten- und Nachrichtenschlüssel haben immer 32 Byte – fehlt einer, wird nie mit einem leeren oder zu kurzen gerechnet */
const gKey = k => { if (!Buffer.isBuffer(k) || k.length !== 32) throw new Error('Schlüssel für diese Nachricht fehlt.'); return k; };
const ghmac = (k, b) => crypto.createHmac('sha256', gKey(k)).update(Buffer.from([b])).digest();
function gKeys(mk) { const o = Buffer.from(crypto.hkdfSync('sha256', gKey(mk), Buffer.alloc(32), Buffer.from('NexusGroupMsg-v1'), 44)); return [o.subarray(0, 32), o.subarray(32)]; }
function gNewSession() {
    const k = crypto.generateKeyPairSync('ed25519');
    return { sid: rid(), ck: crypto.randomBytes(32).toString('base64'), idx: 0, count: 0, created: Date.now(),
        sigPriv: k.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'), sigPub: Buffer.from(k.publicKey.export({ type: 'spki', format: 'der' }).subarray(12)).toString('base64') };
}
const gSign = (privB64, data) => crypto.sign(null, data, crypto.createPrivateKey({ key: Buffer.from(privB64, 'base64'), format: 'der', type: 'pkcs8' })).toString('base64');
const gVerify = (pubB64, data, sig) => { try { const raw = Buffer.from(str(pubB64), 'base64'); if (raw.length !== 32 || E.weakPoint(raw) || E.weakPoint(Buffer.from(str(sig), 'base64'))) return false; return crypto.verify(null, data, crypto.createPublicKey({ key: Buffer.concat([RAW_E, raw]), format: 'der', type: 'spki' }), Buffer.from(str(sig), 'base64')); } catch (e) { return false; } };

class Chat {
    constructor(app, crypt) { this.app = app; this.crypt = crypt; this.timer = null; this.error = ''; this.busy = null; this.unread = 0; this.imgs = new Map(); this.sig = new SignalProto(this); this.trust = new ChatTrust(this); this.shown = new Map(); this.late = new Map(); this.queue = Promise.resolve(); this.voice = new CV.ChatVoice(this); this.wait = new ChatWait(this); this.pair = new ChatPair(this); }
    // ---------- verschlüsselter Speicher ----------
    /** alles, was Sitzungen oder Geräte-Schlüssel liest UND ändert, läuft nacheinander (sonst benutzen zwei gleichzeitige Vorgänge denselben Stand) */
    lock(fn) { const p = this.queue.then(fn, fn); this.queue = p.then(() => {}, () => {}); return p; }
    get(k, d) { try { const v = this.app.db.setting(k, ''); return v ? JSON.parse(this.crypt.decrypt(v)) : d; } catch (e) { return d; } }
    put(k, v) {
        // verschlüsselt gespeichert → hier schon ohne eigene Zeichen (Systemzeilen; Nachrichten von Menschen bleiben, wie sie sind)
        if (String(k).startsWith('chat_msgs')) for (const l of Object.values(v || {})) for (const m of l || []) if (m && m.sys) m.text = Z.klar(m.text);
        this.app.db.setSetting(k, this.crypt.encrypt(JSON.stringify(v)));
    }
    /** eigene VRChat-ID in Kleinschreibung (Unterhaltungen sind klein geschlüsselt; ältere 10-stellige IDs haben Großbuchstaben) */
    selfId() { return str(this.me().account.vrc_id).toLowerCase(); }
    me() { const o = this.app.account && this.app.account.current(); if (!o) throw new UserError('Für den Chat erst die GhostID verbinden (Einstellungen → Erweitert).'); return o; }
    key(k) { return k + ':' + this.me().account.vrc_id; }   // alles getrennt je Nexus-Konto
    /** Chat-Stand (Sitzungen, Sender-Schlüssel, Pre-Keys) sofort sichern; all = auch empfangene Nachrichten */
    async keep(all) {
        if (!this.app.db.keep) return;
        try { await this.app.db.keep(all); } catch (e) { throw new UserError('Der Chat-Stand lässt sich gerade nicht speichern (Speicherplatz voll?) – zur Sicherheit wurde nichts gesendet.'); }
    }
    /** as = nur, solange noch dieses Konto angemeldet ist (geprüft unmittelbar vor der Anfrage, ohne Warten dazwischen) */
    /** last(body) = letzte Prüfung nach dem Sichern, direkt vor der Anfrage; false = nichts senden */
    async call(a, body, as, last) {
        if (KEEP_FIRST.includes(a)) await this.keep(a === 'ack' || this.taking);   // erst auf der Platte, dann raus bzw. beim Server löschen (Empfangenes nur zusammen mit dem Verlauf)
        this.sameAccount(as);
        if (last && !last(body)) return null;
        try { return await this.rawCall(a, body); }
        catch (e) {
            if (e.code === 'removed') this.onRemoved(a, body || {});
            else e.net = true;
            throw e;
        }
    }
    account() { try { return str(this.me().account.vrc_id); } catch (e) { return ''; } }
    sameAccount(as) { if (as && this.account() !== as) { const e = new UserError('Das Konto hat gewechselt – abgebrochen.'); e.code = 'account'; throw e; } }
    /** dieses Gerät wurde anderswo entfernt (Antwort 410 „removed“)? */
    removed() { try { return !!this.get(this.key('chat_removed'), null); } catch (e) { return false; } }
    /** Schlüssel, Sitzungen und Wartendes verwerfen – Verlauf und Vertrauensliste bleiben. Nie von selbst neu anmelden (nur auf Klick) */
    onRemoved(a, body) {
        const dev = this.get(this.key('chat_dev'), null);
        // nur, wenn die Antwort wirklich dieses Gerät meint (nicht eine alte Anfrage von vor dem neuen Einrichten)
        if (!dev || !(a === 'publish' ? dev.idSig && body.ik_sig === dev.idSig.pub : ['fetch', 'send', 'ack', 'pair_open'].includes(a) && body.device === dev.id)) return;
        this.put(this.key('chat_removed'), { at: Date.now() });
        this.discardKeys();
        this.lock(() => { if (this.removed()) this.discardKeys(); }).catch(() => {});   // was ein laufender Vorgang noch zurückschreibt
        this.error = REMOVED;
        try { this.app.tools.host.notify('Chat: Gerät entfernt', REMOVED, false); } catch (e) { /* ohne Oberfläche */ }
    }
    discardKeys() {
        for (const x of ['chat_dev', 'chat_sess', 'chat_sess_x', 'chat_sess_old', 'chat_sigsess', 'chat_sigsess_old', 'chat_sig', 'chat_eks', 'chat_hello', 'chat_heal', 'chat_acked', 'chat_gpend']) this.app.db.setSetting(this.key(x), '');
        const g = this.groups(); for (const x of Object.values(g)) { x.my = null; x.rotate = true; } this.saveGroups(g);
        this.dropSenderKeys();
    }
    /** Klick „neu einrichten“: neue Schlüssel, neues Gerät */
    async setupAgain() {
        if (this.removed()) { this.app.db.setSetting(this.key('chat_removed'), ''); this.error = ''; }
        await this.device();
    }
    async rawCall(a, body) {
        const o = this.me();
        let r;
        try { r = await fetch(BASE() + '/nexuschat.php?a=' + a, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ token: o.token }, body || {})), signal: AbortSignal.timeout(20000) }); }
        catch (e) { throw new UserError('GhostNode-Webseite nicht erreichbar.'); }
        const d = await require('./servers').readJson(r, 'nexuschat.php');
        if (r.status === 401 && this.app.account && this.app.account.expired) this.app.account.expired();   // 3.7.1 Zugang abgelaufen → abmelden
        if (!r.ok || d.error) {
            const e = new UserError(str(d.error) || 'Fehler ' + r.status + '.');
            e.status = r.status;
            e.retryAfter = Number(r.headers && r.headers.get && r.headers.get('retry-after')) || 0;
            // „removed“ verwirft die Schlüssel: nur als 410 ernst nehmen
            if (str(d.code) && (d.code !== 'removed' || r.status === 410)) e.code = str(d.code);
            throw e;
        }
        return d;
    }

    // ---------- Gerät ----------
    /** force: neu veröffentlichen (9.9: nach „Mit GhostNode verbinden“ merkt sich der Server so das GhostNode-Konto des Geräts) */
    async device(force) { this.me(); return this.lock(() => this.ownDevice(force)); }
    /** dieses Gerät ist beim Server mit signal-v1 angemeldet */
    signalOn() { return !!this.get(this.key('chat_dev'), {}).sigProtos; }
    async ownDevice(force) {
        let dev = this.get(this.key('chat_dev'), null);
        if (this.app.db.setting(this.key('chat_restored'), '')) dev = this.afterRestore(dev);
        this.pairRevoke();
        if (!dev) {
            if (this.removed()) { const e = new UserError(REMOVED); e.code = 'removed'; throw e; }
            dev = E.newDevice(50); this.put(this.key('chat_dev'), dev);
        }
        // 8.3 signal-v1 (libsignal) zusätzlich, wenn die Bibliothek auf diesem Gerät läuft – sonst nur nexus-v1
        const sk = await this.sig.device(dev);
        let rotated = false;
        if (Date.now() - (dev.spk.at || 0) > 7 * 86400000) { E.rotateSpk(dev); this.put(this.key('chat_dev'), dev); rotated = true; }
        const sigWant = !!sk && dev.sigProtos !== 0 && (dev.sigProtos === undefined || this.sig.needsPublish(sk));
        const tell = !!sk || !this.sig.keys();   // Schlüssel da, Bibliothek gerade nicht: Protokoll-Angabe beim Server unverändert lassen
        if (!dev.published || force || rotated || (dev.pendingOpks || []).length || sigWant || (tell && dev.protoV !== PROTO_V) || dev.goneV !== 1) {
            const body = E.bundle(dev);
            body.gone = 1;   // diese App versteht 410 „removed“ (ältere Webseiten lassen das Feld liegen)
            let part = null;
            if (tell) body.protos = [NEXUS, SES2];
            if (sk) { part = this.sig.publishPart(sk); body.protos = [NEXUS, SIGNAL, SES2]; body.sig = part; }
            if (dev.reset) body.reset = 1;   // nach einer eingespielten Sicherung: alte Einmal-Schlüssel beim Server löschen
            const d = await this.call('publish', body);
            dev.id = E.deviceId(dev.idSig.pub); dev.published = Date.now(); dev.pendingOpks = []; dev.goneV = 1; delete dev.reset;
            if (tell) dev.protoV = PROTO_V;
            // Server ohne signal-v1-Felder (noch nicht aktualisiert) → nichts als veröffentlicht merken, später erneut versuchen
            if (sk && Array.isArray(d.protos) && d.protos.includes(SIGNAL)) { this.sig.published(sk, part); this.sig.saveKeys(sk); dev.sigProtos = 1; }
            else if (sk) { dev.sigProtos = 0; dev.sigRetry = Date.now(); }
            this.put(this.key('chat_dev'), dev);
        }
        return dev;
    }
    /**
     * Eine Sicherung wurde eingespielt (Marke aus db.js): Identität, Vertrauensliste und Verlauf bleiben, alles Fortlaufende wird neu –
     * Sitzungen, Pre-Keys, eigene Sender-Schlüssel in Gruppen und 🔒-Kanälen. Die bisherigen Gegenstellen bekommen danach ein „hello“ (helloTick).
     */
    afterRestore(dev) {
        const old = Object.keys(this.get(this.key('chat_sess_old'), {})).map(x => x.split('|')[0])
            .concat(Object.keys(this.get(this.key('chat_sigsess_old'), {}).sessions || {}).map(x => x.split('.')[0]));
        for (const x of ['chat_sess_old', 'chat_sess_x', 'chat_sigsess_old']) this.app.db.setSetting(this.key(x), '');
        this.put(this.key('chat_sess'), {}); this.put(this.key('chat_sigsess'), { sessions: {}, idents: {} });
        if (dev) {
            const from = () => 1 + crypto.randomBytes(4).readUInt32BE(0) % (1 << 30);   // neue Nummern, die der Server noch nicht kennt
            Object.assign(dev, { opks: {}, pendingOpks: [], nextOpk: from(), spkId: from(), published: 0, reset: 1, restoredAt: Date.now() });
            E.rotateSpk(dev); delete dev.oldSpk;
            E.addOpks(dev, 50);
            delete dev.sigProtos;
            this.put(this.key('chat_dev'), dev);
            this.put(this.key('chat_sigreset'), 1);
            this.put(this.key('chat_hello'), [...new Set(old)].map(u => ({ u })));
        }
        const g = this.groups(); for (const x of Object.values(g)) { x.my = null; x.rotate = true; } this.saveGroups(g);
        // der zurückgeholte Stand kann alte Mitgliederlisten enthalten
        for (const x of Object.values(g)) if (!x.left && x.admin === this.me().account.vrc_id) this.sysNote(x.id, G_RESTORED, 'hint');
        this.dropSenderKeys();
        this.app.db.setSetting(this.key('chat_restored'), '');
        return dev;
    }
    /** Protokoll für ein Gerät der Gegenseite: bestehende Sitzung behalten, neue Sitzung = signal-v1, wenn beide es können.
     *  DOWN: dieses Gerät konnte schon signal-v1, laut Server jetzt nicht mehr → nichts senden, bis die Person zustimmt (pin.weak). */
    protoFor(target, d, box) {
        const name = target + '.' + d.device, pin = this.trust.pin(target, d.device) || {}, lib = this.sig.available();
        if (lib && !pin.weak && this.sig.hasSession(name)) return pin.sig ? SIGNAL : DOWN;
        if (box.has(target + '|' + d.device) || !lib) return NEXUS;
        if (this.signalOn() && remoteCapable(d)) return SIGNAL;
        return pin.sig && !pin.weak ? DOWN : NEXUS;
    }
    box() { return new Sessions(this.get(this.key('chat_sess'), {}), this.get(this.key('chat_sess_x'), {}), this.get(this.key('chat_eks'), null)); }
    saveBox(b, dev) { if (dev) b.prune(dev); const d = b.dump(); this.put(this.key('chat_sess'), d.main); this.put(this.key('chat_sess_x'), d.extra); this.put(this.key('chat_eks'), b.eks); }
    convs() { return this.get(this.key('chat_msgs'), {}); }
    known() { return this.get(this.key('chat_known'), {}); }

    /** Geräteliste einer Person holen und durch die Vertrauensliste prüfen (Signaturen in 🔒-Kanälen und Alben, wenn noch kein Pin da ist) */
    async learn(uid) {
        const dev = await this.device(), mine = this.me().account.vrc_id, low = str(uid).toLowerCase();
        const target = low === str(mine).toLowerCase() ? mine : low;
        if (!UID.test(target)) return;
        this.trust.assess(target, (await this.call('devices', { uid: target })).devices.filter(d => d.device !== dev.id));
    }

    // ---------- Senden ----------
    async send(uid, text, extra) {
        text = Z.klar(text);
        uid = str(uid).toLowerCase();
        text = cut(str(text).replace(/\r/g, ''), 4000).trim();
        extra = extra || {};
        if (!text && !extra.img && !extra.hr && !extra.voice) throw new UserError('Leere Nachricht.');
        const msg = Object.assign({ t: extra.hr ? 'hr' : 'msg', id: rid(), text, at: Date.now(), conv: uid }, extra.reply ? { reply: extra.reply } : {}, extra.img ? { img: extra.img } : {}, extra.hr ? { hr: extra.hr } : {}, extra.voice ? { voice: extra.voice } : {});
        try { await this.sendPayload(uid, msg); }
        catch (e) {
            // 9.9: Person ohne Chat-Gerät → Text bleibt verschlüsselt auf diesem Gerät, bis sie Nexus nutzt und annimmt (backend/chatwait.js)
            if (!e || e.code !== 'NODEV' || isGroup(uid)) throw e;
            if ((await this.wait.queue(uid, msg)) === 'ready') await this.sendPayload(uid, msg);
            else { this.apply(uid, Object.assign({}, msg, { wait: 1 }), true); return Object.assign({ waiting: true }, msg); }
        }
        this.apply(uid, msg, true);
        return msg;
    }
    /** Steuer-Nachricht (Reaktion, Bearbeiten, Löschen, Gelesen) – geht verschlüsselt an beide Seiten und wird hier sofort angewendet */
    async control(uid, p) {
        uid = str(uid).toLowerCase();
        const msg = Object.assign({ id: rid(), at: Date.now(), conv: uid }, p);
        const changes = p.t === 'edit' || p.t === 'del', as = this.account();
        // noch wartend (9.9): ERST aus der Warteschlange nehmen bzw. dort ändern, dann eine laufende Zustellung abwarten (mit Zeitgrenze) und erst
        // danach senden – so geht nie der alte Inhalt hinter der Löschung her
        const ref = str(p.ref), tried = changes && this.wait.tried(uid, ref), legacy = changes && this.wait.tried(uid, ref) === 2, old = changes && (this.convs()[uid] || []).find(m => m.id === ref);
        const waiting = changes && this.wait.local(uid, msg), run = waiting ? this.wait.ticking : null;
        const hangs = !!run && !(await this.wait.settle(run));
        try { await this.sendPayload(uid, msg, { as }); }
        catch (e) {
            // wurde die Zustellung nie versucht, ist die Änderung hier schon vollständig. Sonst kann die Nachricht angekommen sein (auch ohne
            // Antwort): Fehler zeigen und die Nachricht stehen lassen
            if (!(waiting && (!tried || (legacy && e && e.code === 'NODEV')))) {
                if (waiting && p.t === 'edit' && old) this.wait.local(uid, { t: 'edit', ref, text: old.text });
                if (waiting && p.t === 'del') this.patchConv(uid, l => { const x = l.find(y => y.id === ref); if (x) delete x.wait; });
                throw e;
            }
        }
        if (hangs) {   // die Zustellung hängt noch: nach ihrem Ende die Änderung noch einmal (vorher kann die Gegenseite sie nicht zuordnen)
            const again = () => (p.t === 'edit' && ((this.convs()[uid] || []).find(m => m.id === ref) || {}).text !== cut(str(p.text), 4000) ? null : this.sendPayload(uid, msg, { as }).catch(() => {}));
            run.then(again, again);
        }
        this.apply(uid, msg, true);
        return msg;
    }
    /** opts.wait: Warte-Zustellung (9.9) – nur an Geräte des GhostNode-Kontos, das die Anfrage angenommen hat (Server filtert mit wait=1)
     *  opts.only / opts.fresh: nur an dieses eine Gerät / mit einer neuen Sitzung (hello)
     *  opts.own: Steuernachricht an die eigenen anderen Geräte (nur bestätigte, wie sonst auch)
     *  opts.as: nur unter diesem Konto – nach jedem Warten erneut geprüft, sonst Fehler 'account' und nichts geht hinaus */
    async sendPayload(uid, msg, opts) {
        opts = opts || {};
        const w = opts.wait ? { wait: 1 } : {};
        if (isGroup(uid)) return this.groupSend(uid.slice(2), msg);
        if (!UID.test(uid)) throw new UserError('Ungültige VRChat-User-ID.');
        this.sameAccount(opts.as);
        const dev = await this.device(), mine = this.me().account.vrc_id, self = uid === str(mine).toLowerCase();
        this.sameAccount(opts.as);
        if (self && !opts.fresh && !opts.own) throw new UserError(SELF_MSG);
        const to = [];
        for (const target of self ? [mine] : opts.fresh ? [uid] : [uid, mine]) {
            const peer = !to.length;   // zuerst immer die Gegenseite
            const all = (await this.call('devices', Object.assign({ uid: target }, peer ? w : {}))).devices.filter(d => d.device !== dev.id);
            this.sameAccount(opts.as);
            if (peer && !all.length) { const e = new UserError('Diese Person hat den Chat noch nicht eingerichtet (muss Nexus-Community → Chat einmal öffnen).'); e.code = 'NODEV'; throw e; }
            const trusted = this.trust.assess(target, all).filter(d => !opts.only || d.device === opts.only);
            // opts.skip: diese Geräte der Person nicht (sie haben es schon oder ihr Abstand läuft) – die eigenen Kopien bleiben
            const ok = peer && opts.skip ? trusted.filter(d => !opts.skip.has(d.device)) : trusted;
            if (peer && !ok.length) throw this.trustError(uid);
            to.push({ target, all, ok, w: peer ? w : {} });
        }
        const gone = () => { const e = new UserError('Nicht mehr in der Gruppe – nichts gesendet.'); e.code = 'GONE'; return e; };
        if (opts.still && !opts.still()) throw gone();   // schon während der Abfragen oben entfernt: gar nicht erst verschlüsseln
        const out = await this.lock(() => { this.sameAccount(opts.as); return this.seal(to, msg, dev, mine, opts); });
        this.sameAccount(opts.as);
        // je bestätigtem Gerät der Person: bekommt es das? sonst warum (later = gerade keine Antwort, nokey/bad = Paket unbrauchbar)
        const devices = to[0].ok.map(d => ({ device: d.device, ok: out.some(x => x.to === to[0].target && x.dev === d.device), why: (opts.why || {})[d.device] || '', error: opts.later }));
        if (!out.some(x => x.to === to[0].target)) { if (opts.report) opts.report(devices); throw opts.later || this.trustError(uid); }
        // opts.still: z. B. noch Mitglied der Gruppe? Während der Abfragen oben kann sich das geändert haben
        let kept = true;
        await this.call('send', { device: dev.id, msgs: out }, opts.as, opts.still ? () => (kept = opts.still()) : undefined);
        if (!kept) throw gone();
        if (opts.report) opts.report(devices);
        if (opts.copied && !self) opts.copied(out.filter(x => x.to === mine).map(x => x.dev));
        return msg;
    }
    /** verschlüsselt die Nachricht für alle erlaubten Geräte (nur unter lock); fehlende Sitzungen werden aufgebaut */
    async seal(to, msg, dev, mine, opts) {
        const box = this.box(), out = [];
        try {
            for (const { target, all, ok: ok0, w } of to) {
                const ok = ok0.filter(d => (this.trust.pin(target, d.device) || {}).st === 'ok');   // inzwischen anders entschieden?
                const sk = d => target + '|' + d.device, name = d => target + '.' + d.device, others = d => all.map(x => x.device).filter(x => x !== d.device);
                const proto = {}, why = {};
                for (const d of ok) {
                    const fits = await this.fitSessions(target, d, box, others(d), w);
                    proto[d.device] = this.protoFor(target, d, box);
                    if (proto[d.device] === DOWN) why[d.device] = DOWN; else if (!fits && proto[d.device] === NEXUS && !opts.fresh) why[d.device] = 'nokey';
                }
                const need = ok.filter(d => !why[d.device] && (opts.fresh || !(proto[d.device] === SIGNAL ? this.sig.hasSession(name(d)) : box.has(sk(d)))));
                let b = null;
                if (need.length) {
                    const ids = need.map(d => d.device);
                    try { b = await this.call('bundles', Object.assign({ uid: target, skip: all.map(d => d.device).filter(x => !ids.includes(x)), sig: this.sig.available() ? 1 : 0 }, w)); }
                    catch (e) {
                        // in Gruppen (opts.report) bekommen die übrigen Geräte es trotzdem
                        if (!opts.report || e.code === 'removed' || e.code === 'account') throw e;
                        opts.later = e;
                        for (const d of need) why[d.device] = 'later';
                    }
                    this.sameAccount(opts.as);
                    for (const d of b ? need : []) {
                        const x = (b.bundles || []).find(y => y.device === d.device), pin = this.trust.pin(target, d.device) || {};
                        if (!x) { why[d.device] = 'nokey'; continue; }
                        // das Paket muss zu genau dem Gerät gehören, das in der Vertrauensliste steht
                        if (!same(x.ik_sig, pin.ik_sig) || (pin.ik_dh && !same(x.ik_dh, pin.ik_dh)) || !E.verifySpk(x)) { why[d.device] = 'bad'; continue; }
                        this.trust.patch(target, d.device, p => { p.ik_dh = str(x.ik_dh); });
                        if (proto[d.device] === SIGNAL) {
                            if (!x.sig) { why[d.device] = 'nokey'; continue; }
                            try { await this.sig.start(name(d), mine + '.' + dev.id, d, x.sig); } catch (e) { why[d.device] = 'bad'; }
                            continue;
                        }
                        try { const st = E.initiate(dev, x); box.add(sk(d), st, { own: true, ek: st.pre.ek, prefer: !!opts.fresh }); } catch (e) { why[d.device] = 'bad'; }
                    }
                }
                if (target === to[0].target) opts.why = why;
                for (const d of ok) {
                    if (why[d.device] === 'later') continue;
                    if (why[d.device]) { this.trust.mark(target, d.device, why[d.device]); continue; }
                    const plain = JSON.stringify(Object.assign({}, msg, target === mine ? { sync: 1 } : {}));
                    let env;
                    if (proto[d.device] === SIGNAL) env = await this.sig.encrypt(name(d), mine + '.' + dev.id, plain);
                    else env = E.encrypt(box.pick(sk(d), !!(this.trust.pin(target, d.device) || {}).ses2), plain);
                    this.trust.mark(target, d.device, '');
                    out.push({ to: target, dev: d.device, body: JSON.stringify(env) });
                }
                if (target === to[0].target && !out.length) break;   // nichts für die Gegenseite → auch keine Kopien
            }
        } finally { if (!opts.as || this.account() === opts.as) this.saveBox(box); }   // auch bei einem Fehler: benutzte Schlüssel nie noch einmal verwenden
        // (Konto gewechselt: nichts speichern – es wäre der Speicher des anderen Kontos; gesendet wird dann auch nichts)
        return out;
    }
    /** gespeicherte Sitzungen müssen zu den Schlüsseln der Vertrauensliste gehören – sonst verwerfen (danach wird neu aufgebaut).
     *  false = lässt sich gerade nicht prüfen (kein Paket): Sitzung behalten, aber nichts senden */
    async fitSessions(target, d, box, skip, w) {
        const sk = target + '|' + d.device, name = target + '.' + d.device;
        if (this.sig.available() && this.sig.hasSession(name)) { const p = this.trust.pin(target, d.device) || {}; if (p.sig && this.sig.ident(name) !== p.sig) this.sig.drop(name); }
        for (const st of box.list(sk).slice()) {
            const r = st.remote || {};
            let p = this.trust.pin(target, d.device) || {};
            if (same(r.ik_sig, p.ik_sig) && !p.ik_dh) {
                if (st.own === true) this.trust.patch(target, d.device, x => { x.ik_dh = str(r.ik_dh); });   // beim Aufbau über die Signatur geprüft
                else await this.learnDh(target, d.device, skip, w);
                p = this.trust.pin(target, d.device) || {};
            }
            if (same(r.ik_sig, p.ik_sig) && !p.ik_dh) return false;
            if (!same(r.ik_sig, p.ik_sig) || !same(r.ik_dh, p.ik_dh)) box.drop(sk, st);
        }
        return true;
    }
    /** Server liefert spk in der Geräteliste noch nicht mit: dieselbe Signatur steht im Schlüssel-Paket (einmal je Gerät, danach gemerkt) */
    async learnDh(target, id, skip, w) {
        const pin = this.trust.pin(target, id), b = await this.call('bundles', Object.assign({ uid: target, skip, sig: 0 }, w || {})), x = (b.bundles || []).find(y => y.device === id);
        if (pin && x && same(x.ik_sig, pin.ik_sig) && E.verifySpk(x)) this.trust.patch(target, id, p => { p.ik_dh = str(x.ik_dh); });
    }
    /** warum gerade an kein Gerät gesendet wird – in Worten, mit dem nächsten Schritt */
    trustError(uid) {
        const why = this.trust.notices(uid).map(x => x.why);
        const e = new UserError(why.includes('new') ? 'Nicht gesendet: Diese Person nutzt ein neues Gerät, das du noch nicht angenommen hast. Entscheide oben im Chat.'
            : why.includes(DOWN) ? 'Nicht gesendet: Ein Gerät dieser Person bietet das Signal-Protokoll plötzlich nicht mehr an. Entscheide oben im Chat.'
                : why.includes('bad') ? 'Nicht gesendet: Die Geräte-Schlüssel dieser Person passen nicht zusammen. Zur Sicherheit wurde nichts verschickt.'
                    : why.includes('no') ? 'Nicht gesendet: Du hast alle Geräte dieser Person abgelehnt. Unter „Sicherheitsnummer“ kannst du sie wieder annehmen.'
                        : 'Nicht gesendet: Für diese Person gibt es gerade keine prüfbaren Geräte-Schlüssel. Bitte später noch einmal versuchen.');
        e.code = 'TRUST';
        return e;
    }
    /** „devrev“ hat bekannte Geräte entfernt: sichtbar machen (eigene: Benachrichtigung, Kontakt: Zeile im Verlauf) */
    onRevoked(from, ids, mine) {
        if (!ids.length) return;
        this.regroup(from);
        const uid = str(from).toLowerCase();
        if (uid === str(mine).toLowerCase()) {
            try { this.app.tools.host.notify('Gerät aus deinem Chat entfernt', 'Gerät ' + (ids[0].slice(0, 8).match(/.{4}/g) || []).join(' ') + ' wurde auf einem deiner Geräte entfernt.', false); } catch (e) { /* ohne Oberfläche */ }
        } else if (this.convs()[uid] || (this.known()[uid] || {}).verified) this.store(uid, { id: 'rev' + ids[0], sys: true, kind: 'rev', text: REV_LINE, at: Date.now() });
    }
    /** ein eigenes Gerät ist entfernt: den eigenen anderen Geräten und den Kontakten melden („devrev“, Format wie der Browser); remove = auch
     *  noch beim Server entfernen. Nur vorgemerkt – revTick() sendet in kleinen Schritten und wiederholt */
    announceRemoval(id, ik, remove) {
        const mine = this.me().account.vrc_id, low = str(mine).toLowerCase(), k = this.known(), at = Date.now();
        const who = [mine].concat(Object.keys(k).filter(u => u !== low && UID.test(u) && Object.keys(k[u].dev || {}).length));
        const q = this.get(this.key('chat_revq'), []).concat(remove ? [{ rm: id, at }] : [], who.map(u => ({ u, ik, at })));
        this.put(this.key('chat_revq'), q.slice(-2000));
    }
    revTick() {
        this.revBusy = this.revBusy || (async () => {
            // Konto vom Anfang gilt für den ganzen Durchlauf: nie den Geräteschlüssel des einen Kontos unter einem anderen verschicken
            const as = this.account();
            if (!as) return;
            const key = this.key('chat_revq'), same = (a, b) => a.rm === b.rm && a.u === b.u && a.ik === b.ik && a.at === b.at;
            const todo = this.get(key, []).filter(y => !(y.next > Date.now())).slice(0, 5);
            // Blockierte bekommen keine Meldung. Liste gerade nicht zu holen → Kontakte bleiben für später
            let blocked = new Set();
            if (todo.some(x => x.u && str(x.u).toLowerCase() !== str(as).toLowerCase())) {
                try { blocked = new Set((await this.wait.blocks()).map(b => str(b.uid).toLowerCase())); } catch (e) { blocked = null; }
            }
            for (const x of todo) {
                if (this.account() !== as) break;
                if (!this.get(key, []).some(y => same(x, y))) continue;   // inzwischen gestrichen (Gerät wieder angenommen)
                const to = x.u ? str(x.u).toLowerCase() : '', own = to === str(as).toLowerCase();
                let again = false;
                try {
                    if (x.rm) await this.call('remove', { device: x.rm }, as);
                    else if (own || (blocked && !blocked.has(to))) await this.sendPayload(to, { t: 'devrev', ik: [x.ik], id: rid(), at: x.at, conv: to }, Object.assign({ as }, own ? { own: true } : {}));
                    else again = !blocked && Date.now() - x.at < REV_KEEP_MS;
                } catch (e) {
                    if (e.code === 'account' || this.account() !== as) break;   // Eintrag bleibt für dieses Konto
                    // „nicht gefunden“: ein abgebrochen gekoppelter Browser meldet sich vielleicht erst noch an – eine Weile weiter versuchen
                    const age = Date.now() - x.at;
                    again = e.code !== 'NODEV' && age < (x.rm && /nicht gefunden/.test(str(e.message)) ? REV_ABSENT_MS : REV_KEEP_MS);
                }
                const q = this.get(key, []), i = q.findIndex(y => same(x, y));
                if (i < 0) continue;
                const [y] = q.splice(i, 1);
                if (again) q.push(Object.assign(y, { n: int(y.n) + 1, next: Date.now() + Math.min(3600000, 30000 * 2 ** int(y.n)) }));
                this.put(key, q);
            }
        })().finally(() => { this.revBusy = null; });
        return this.revBusy;
    }
    /** die Person nimmt ein eigenes Gerät (wieder) an oder koppelt es neu: alles Vorgemerkte zu dessen Entfernung verfällt */
    forgetRemoval(id, ik) {
        const key = this.key('chat_revq'), q = this.get(key, []), left = q.filter(x => x.rm !== id && !(ik && x.ik === ik));
        if (left.length !== q.length) this.put(key, left);
        const k = 'chat_pair_revoke:' + this.me().account.vrc_id;
        if (str(this.app.db.setting(k, '')).split(' ')[0] === id) this.app.db.setSetting(k, '');
    }
    /** eine abgebrochene Kopplung, die sich nicht sofort zurücknehmen ließ (Konto gewechselt): jetzt ablehnen */
    pairRevoke() {
        const k = 'chat_pair_revoke:' + this.me().account.vrc_id, v = this.app.db.setting(k, '');
        if (!v) return;
        this.app.db.setSetting(k, '');
        const [id, ik] = v.split(' ');
        if (this.trust.pin(this.me().account.vrc_id, id)) this.decide(this.me().account.vrc_id, id, false);
        if (ik) this.announceRemoval(id, ik, true);
    }
    /** neu per Zertifikat angenommene Geräte (ohne Rückfrage): sichtbar machen, je Gerät einmal */
    onCertDevice(uid, list) {
        const own = uid === str(this.me().account.vrc_id).toLowerCase();
        for (const x of list) {
            const short = d => (str(d).slice(0, 8).match(/.{1,4}/g) || []).join(' ');
            if (own) {
                try { this.app.tools.host.notify('Neues Gerät in deinem Chat', 'Neues Gerät ' + short(x.id) + ', bestätigt durch Gerät ' + short(x.by) + '. Warst du das nicht, entferne es unter Chat → Geräte.', false); } catch (e) { /* ohne Oberfläche */ }
            } else if (this.convs()[uid] || (this.known()[uid] || {}).verified) this.store(uid, { id: 'cert' + x.id, sys: true, kind: 'cert', text: CERT_LINE, at: Date.now() });
        }
    }
    /** ein Zertifikat hat wartende Geräte bestätigt: Zurückgehaltenes anwenden, neue Schlüssel für Gruppen und Kanäle */
    onCertified(uid, ids) {
        Promise.resolve().then(() => this.lock(() => { for (const id of ids) this.release(uid, id, true); this.regroup(uid); })).catch(() => {});
    }
    /** neues eigenes Gerät entdeckt → sofort Bescheid geben (Entscheidung in der Oberfläche) */
    onOwnDevice(first) {
        try { this.app.tools.host.notify(first ? '📱 Eigene Geräte bestätigen' : '📱 Neues Gerät in deinem Chat', first ? 'Dein Chat ist auch auf einem anderen Gerät eingerichtet. Öffne den Chat und bestätige es einmal – bis dahin bekommt es keine Kopien deiner Nachrichten.' : 'Bist du das? Öffne den Chat und bestätige es – bis dahin bekommt es keine Kopien deiner Nachrichten.', false); } catch (e) { /* ohne Oberfläche */ }
    }
    /** Sitzung mit einem Gerät neu aufbauen: „hello“ mit neuem Pre-Key-Kopf (die Gegenseite sieht davon nichts; ältere Apps ignorieren den Inhalt) */
    heal(who, dev) {
        const h = this.get(this.key('chat_heal'), {}), id = who + '|' + dev;
        if (Date.now() - (h[id] || 0) < HEAL_MS) return;
        for (const [k, at] of Object.entries(h)) if (Date.now() - at > HEAL_MS) delete h[k];
        h[id] = Date.now(); this.put(this.key('chat_heal'), h);
        this.greet(who, dev);
    }
    /** „hello“ an dieses Gerät vormerken (geht mit dem nächsten Abruf hinaus) */
    greet(who, dev) {
        const q = this.get(this.key('chat_hello'), []);
        if (!q.some(x => str(x.u).toLowerCase() === str(who).toLowerCase() && (!x.d || x.d === dev))) this.put(this.key('chat_hello'), q.concat([{ u: who, d: dev }]).slice(-500));
    }
    async helloTick() {
        if (Date.now() - (this.helloAt || 0) < 4000) return;   // in kleinen Schritten (Anfrage-Grenze des Servers)
        this.helloAt = Date.now();
        const todo = this.get(this.key('chat_hello'), []).slice(0, 3);
        for (const x of todo) {
            let again = false;
            try { await this.sendPayload(str(x.u).toLowerCase(), { t: 'hello', v: 2, id: rid(), at: Date.now(), conv: str(x.u).toLowerCase() }, { fresh: true, only: x.d }); }
            catch (e) { again = !!e.net && int(x.n) < 10; }
            const q = this.get(this.key('chat_hello'), []), i = q.findIndex(y => y.u === x.u && y.d === x.d);
            if (i >= 0) { const y = q.splice(i, 1)[0]; if (again) q.push(Object.assign(y, { n: int(y.n) + 1 })); this.put(this.key('chat_hello'), q); }
            if (again) break;
        }
    }
    /** eine (empfangene oder eigene) Nachricht auf den Verlauf anwenden */
    apply(conv, p, fromMe, from) {
        const grp = isGroup(conv);
        const c = this.convs(), l = c[conv] = c[conv] || [];
        const find = id => l.find(x => x.id === str(id));
        const at = Math.min(Date.now(), int(p.at) || Date.now());
        if (p.t === 'msg' || p.t === 'hr') {
            if (find(p.id)) return false;
            const m = { id: str(p.id), me: fromMe, text: cut(str(p.text), 4000), at };
            if (grp && !fromMe) m.from = str(from);
            if (p.reply && typeof p.reply === 'object') m.reply = { id: str(p.reply.id), text: (find(p.reply.id) || {}).deleted ? '' : cut(str(p.reply.text), 140), me: !!p.reply.me };
            if (p.img && typeof p.img === 'object' && /^[0-9a-f]{32}$/.test(str(p.img.b))) m.img = { b: str(p.img.b), k: str(p.img.k), n: str(p.img.n), m: /^image\/(png|jpeg|gif|webp)$/.test(str(p.img.m)) ? str(p.img.m) : 'image/png', s: int(p.img.s) };
            if (p.t === 'hr') m.hr = Math.max(0, Math.min(300, int(p.hr)));
            if (p.voice) { const v = CV.clean(p.voice); if (v) m.voice = v; else if (!m.text) return false; }   // 9.9 Sprach-Nachricht
            if (fromMe && Array.isArray(p.missed) && p.missed.length) m.missed = p.missed.map(str);   // Gruppen: nicht (allen) zugestellt
            if (fromMe && p.wait) m.wait = 1;   // 9.9: wartet auf eine Person ohne Nexus (nur lokal)
            l.push(m); l.sort((a, b) => a.at - b.at);
            if (!fromMe && !grp && p.t === 'msg' && this.app.nsfwcare) try { this.app.nsfwcare.onChat(conv, m.text); } catch (e) { /* egal */ }   // 7.3 Gruppen-Safeword
            if (l.length > KEEP) l.splice(0, l.length - KEEP);
        } else if (p.t === 'react') {
            const m = find(p.ref); if (!m || m.deleted || !EMOJI.includes(str(p.emoji))) return false;
            const who = fromMe ? 'me' : grp ? str(from) : 'them', r = m.reacts = m.reacts || {}, list = r[p.emoji] = (r[p.emoji] || []).filter(x => x !== who);
            if (p.on !== false) list.push(who);
            if (!list.length) delete r[p.emoji];
        } else if (p.t === 'edit') {
            const m = find(p.ref); if (!m || m.me !== fromMe || m.deleted || (grp && !fromMe && m.from !== str(from))) return false;
            m.text = cut(str(p.text), 4000); m.edited = at;
        } else if (p.t === 'del') {
            const m = find(p.ref);
            // Zitate der gelöschten Nachricht im eigenen Verlauf leeren
            const unquote = () => { let n = 0; for (const x of l) if (x.reply && x.reply.id === str(p.ref) && x.reply.text) { x.reply.text = ''; n++; } return n; };
            if (!m) { if (unquote()) this.put(this.key('chat_msgs'), c); return false; }
            if (m.me !== fromMe || (grp && !fromMe && m.from !== str(from))) return false;
            unquote();
            if (m.voice) this.voice.cache.delete(m.voice.b);   // 9.9: entschlüsselte Daten sofort aus dem Speicher (auch beim Empfänger)
            if (m.img) this.imgs.delete(m.img.b);
            Object.assign(m, { deleted: true, text: '', reacts: {} }); delete m.img; delete m.hr; delete m.reply; delete m.voice; delete m.wait;
        } else if (p.t === 'read') {
            if (fromMe || grp) return false;   // eigene andere Geräte: nichts zu tun
            for (const m of l) if (m.me && m.at <= int(p.upto)) m.read = true;
        } else return false;
        this.put(this.key('chat_msgs'), c);
        return true;
    }
    store(uid, m) {
        const c = this.convs();
        const l = c[uid] = c[uid] || [];
        if (l.some(x => x.id === m.id)) return;
        l.push(m); l.sort((a, b) => a.at - b.at);
        if (l.length > KEEP) l.splice(0, l.length - KEEP);
        this.put(this.key('chat_msgs'), c);
    }
    /** nach einer eingespielten Sicherung: eine Zeile je Unterhaltung statt vieler Fehler */
    lostLine(conv, at) {
        const c = this.convs(), l = c[conv] = c[conv] || [], id = 'rst' + at;
        let m = l.find(x => x.id === id);
        if (!m) { m = { id, sys: true, text: '', at: Date.now(), n: 0 }; l.push(m); }
        m.n = int(m.n) + 1;
        m.text = '\uE01E ' + m.n + ' Nachricht(en) aus der Zeit vor der Wiederherstellung sind hier nicht lesbar. Neue Nachrichten kommen wieder an.';
        this.put(this.key('chat_msgs'), c);
    }

    // ---------- Empfangen ----------
    async poll() {
        if (this.busy) return this.busy;
        this.busy = (async () => {
            const dev = await this.device(), mine = this.me().account.vrc_id;
            const d = await this.call('fetch', { device: dev.id });
            const ids = [];
            this.taking = d.msgs.length > 0;
            let got = d.msgs.length ? await this.lock(() => this.take(d.msgs, ids, mine)) : 0;
            got += this.groupRetry(mine);   // Gruppennachrichten, deren Schlüssel erst jetzt angekommen ist
            if (ids.length) {
                this.put(this.key('chat_acked'), ids);   // schon verarbeitet: kommt das Löschen beim Server nicht an, wird nichts doppelt geöffnet
                await this.call('ack', { device: dev.id, ids });
                this.put(this.key('chat_acked'), []);
            }
            this.taking = false;
            const more = await this.lock(() => {
                const dv = this.get(this.key('chat_dev'), null) || dev, sk2 = this.sig.available() ? this.sig.keys() : null;
                if (sk2 && this.sig.refill(sk2, { opks: d.sig_opks, kybers: d.sig_kybers })) this.sig.saveKeys(sk2);
                if (d.opks < 15) { E.addOpks(dv, 40); this.put(this.key('chat_dev'), dv); }
                if (sk2 && dv.sigProtos === 0 && Date.now() - (dv.sigRetry || 0) > 6 * 3600000) { delete dv.sigProtos; this.put(this.key('chat_dev'), dv); }   // Server inzwischen aktualisiert?
                return d.opks < 15 || (sk2 && dv.sigProtos !== 0 && this.sig.needsPublish(sk2)) || (sk2 && dv.sigProtos === undefined);
            });
            if (more) await this.device();
            this.error = '';
            try { if (this.get(this.key('chat_hello'), []).length) await this.helloTick(); } catch (e) { /* beim nächsten Abruf wieder */ }
            try { if (this.get(this.key('chat_revq'), []).length) await this.revTick(); } catch (e) { /* beim nächsten Abruf wieder */ }
            if (Date.now() - (this.ownAt || 0) > OWN_CHECK_MS) { this.ownAt = Date.now(); await this.ownDevices().catch(() => {}); }
            try { await this.wait.tick(); } catch (e) { /* 9.9: Warte-Nachrichten – beim nächsten Abruf wieder */ }
            try { await this.groupNotify(); } catch (e) { /* Vorgemerktes – beim nächsten Abruf wieder */ }
            if (got && this.app.tools && this.app.tools.host && this.app.tools.host.notify && !this.focus) this.app.tools.host.notify('💬 Neue Nachricht', got + ' neue verschlüsselte Nachricht' + (got === 1 ? '' : 'en'), false);
            return got;
        })().catch(e => { this.error = e.message; throw e; }).finally(() => { this.busy = null; this.taking = false; });
        return this.busy;
    }
    /** eigene Geräteliste abfragen und prüfen (ohne dieses Gerät) */
    async ownDevices() {
        const dev = this.get(this.key('chat_dev'), null) || {}, mine = this.me().account.vrc_id;
        const l = (await this.call('devices', { uid: mine })).devices;
        this.trust.assess(mine, l.filter(d => d.device !== dev.id));
        return l;
    }
    /** abgeholte Nachrichten öffnen (nur unter lock). ids = was danach beim Server gelöscht werden darf */
    async take(msgs, ids, mine) {
        const dev = this.get(this.key('chat_dev'), null), box = this.box(), lists = {}, wait = new Set();
        const acked = new Set(this.get(this.key('chat_acked'), [])), t0 = Date.now();
        let got = 0, devChanged = false, offline = null;   // offline: erster Netzfehler – danach nicht für jede Nachricht neu warten
        /** Gerät des Absenders über die Vertrauensliste bestätigen; keys = Schlüssel der Sitzung/des Pre-Key-Kopfs, fresh = Liste neu holen */
        const pinOf = async (who, id, keys, fresh) => {
            let p = this.trust.pin(who, id);
            if (!p || fresh || (keys && !p.ik_dh)) {
                if (offline) throw offline;
                if (Date.now() - t0 > TAKE_MS) throw Object.assign(new Error('Zeit für diesen Abruf ist um.'), { net: true, later: true });
                if (!lists[who]) { lists[who] = (await this.call('devices', { uid: who })).devices; this.trust.assess(who, lists[who].filter(d => d.device !== dev.id)); }
                p = this.trust.pin(who, id);
                if (p && keys && !p.ik_dh && lists[who].some(d => d.device === id)) { await this.learnDh(who, id, lists[who].map(d => d.device).filter(x => x !== id)); p = this.trust.pin(who, id); }
            }
            if (!p) throw new Error('Gerät des Absenders nicht bestätigt.');
            if (keys && (!same(keys.ik_sig, p.ik_sig) || !same(keys.ik_dh, p.ik_dh))) throw Object.assign(new Error('Gerät passt nicht zum Schlüssel.'), { alien: true });
            return p;
        };
        for (const m of msgs) {
            if (acked.has(m.id)) { ids.push(m.id); continue; }
            let env; try { env = JSON.parse(m.body); } catch (e) { ids.push(m.id); continue; }
            if (env && env.g) {   // 3.5 Gruppennachricht (Sender-Schlüssel)
                ids.push(m.id);
                try { const r = this.groupRecv(m, env, mine); if (r && r.counted) { got++; this.unreadMark(r.conv); } }
                catch (e) { this.store('g:' + str(env.g), { id: 'err' + m.id, sys: true, text: '\uE01E Gruppennachricht konnte nicht entschlüsselt werden (' + e.message + ').', at: m.at * 1000 }); }
                continue;
            }
            const low = str(m.from).toLowerCase(), who = low === str(mine).toLowerCase() ? mine : low, id = str(m.from_dev), sk = who + '|' + id;
            if (!env || typeof env !== 'object' || !UID.test(low) || !/^[0-9a-f]{16}$/.test(id)) { ids.push(m.id); continue; }
            if (wait.has(sk)) continue;   // eine frühere Nachricht dieses Geräts wartet noch
            let text, pin, hello = null;
            try {
                if (env.p === SIGNAL) {   // 8.3 signal-v1 (libsignal)
                    if (!(await this.sig.ready())) throw new Error('Nachricht nutzt signal-v1 – auf diesem Gerät nicht verfügbar.');
                    const name = who + '.' + id, has = this.sig.hasSession(name);
                    pin = await pinOf(who, id, null, !has || env.t === 3 || !(this.trust.pin(who, id) || {}).sig);
                    if (!pin.sig) throw new Error('Signal-Schlüssel des Absender-Geräts nicht bestätigt.');
                    if (env.t !== 3 && !has) throw Object.assign(new Error('Keine Sitzung.'), { heal: true });
                    if (env.t !== 3 && this.sig.ident(name) !== pin.sig) throw new Error('Signal-Schlüssel passt nicht zum Gerät.');
                    text = await this.sig.decrypt(name, mine + '.' + dev.id, env, pin.sig).catch(e => { throw Object.assign(new Error(e.message), { heal: !this.sig.isRepeat(e) }); });
                } else if (env.pre) {
                    const pre = env.pre;
                    // Kopf immer vollständig und zum Absender-Gerät passend – auch wenn die Sitzung schon bekannt ist
                    if (!canon(pre.ek) || !canon(pre.ik_dh) || E.deviceId(pre.ik_sig) !== id) throw new Error('Gerät passt nicht zum Schlüssel.');
                    const was = box.byEk(sk, pre.ek);
                    pin = await pinOf(who, id, was ? was.remote || {} : pre);
                    if (was) { const r = E.decrypt(was, env); box.replace(sk, was, r.st); hello = r.st; text = r.text; }
                    else {
                        if (box.seen(pre.ek)) throw Object.assign(new Error('Nachricht wurde schon einmal zugestellt.'), { heal: true });   // Sitzung dazu gibt es hier nicht mehr → neu aufbauen
                        let a, r;
                        try { a = E.accept(dev, pre); r = E.decrypt(a.st, env); } catch (e) { throw Object.assign(e, { heal: true }); }
                        if (a.opk) { delete dev.opks[a.opk]; devChanged = true; }   // erst nach erfolgreichem Entschlüsseln verbraucht
                        box.remember(pre.ek, pre.spk);
                        hello = box.add(sk, r.st, { own: false, ek: pre.ek }); text = r.text;
                    }
                } else {
                    if (!box.has(sk)) await pinOf(who, id, null);   // nur mit bestätigten Geräten neu aufbauen
                    const r = box.open(sk, env);
                    try { pin = await pinOf(who, id, r.was.remote || {}); } catch (e) { if (e.alien) box.drop(sk, r.was); throw e; }
                    box.replace(sk, r.was, r.st); hello = r.st; text = r.text;
                }
                ids.push(m.id);
                const p = JSON.parse(text);
                if (p && p.t === 'hello') {    // Gegenseite hat neu aufgebaut → ab jetzt diese Sitzung
                    if (hello) box.prefer(sk, hello);
                    if (pin.st === 'ok' && this.app.rooms && this.app.rooms.crypt) this.app.rooms.crypt.again(who);   // ihr kann ein Kanal-Schlüssel entgangen sein
                    continue;
                }
                if (pin.st === 'ok') { if (this.handle(m, p, mine)) got++; }
                else if (pin.st === 'new' && p.t !== 'call') { this.trust.hold(who, id, m, p); if (who !== mine) { got++; this.unreadMark(who); } }
            } catch (e) {
                if (e.net) offline = e;
                // später erneut – nicht beim Server löschen (die Frist läuft ab dem ersten Fehlversuch, nicht ab dem Absenden: man kann tagelang offline gewesen sein)
                if (e.net) {
                    if (this.late.size > 2000) this.late.clear();
                    if (!this.late.has(m.id)) this.late.set(m.id, Date.now());
                    if (e.later || Date.now() - this.late.get(m.id) < RETRY_MS) { wait.add(sk); continue; }
                }
                this.late.delete(m.id);
                if (!ids.includes(m.id)) ids.push(m.id);
                if (e.heal && (this.trust.pin(who, id) || {}).st === 'ok') this.heal(who, id);
                if (dev.restoredAt && !e.alien && m.at * 1000 < dev.restoredAt + 60000) this.lostLine(who === mine ? 'system' : who, dev.restoredAt);
                else this.store(who === mine ? 'system' : who, { id: 'err' + m.id, sys: true, text: '\uE01E Nachricht konnte nicht entschlüsselt werden (' + e.message + ').', at: m.at * 1000 });
            }
        }
        this.saveBox(box, dev);
        if (devChanged) this.put(this.key('chat_dev'), dev);
        return got;
    }
    /** Entscheidung der Person über ein Gerät (eigenes oder eines Kontakts) – danach Zurückgehaltenes anwenden bzw. verwerfen */
    decide(uid, id, on, weak) {
        if (!this.trust.pin(uid, id)) throw new UserError('Gerät nicht gefunden.');
        const back = !weak && on && this.trust.pin(uid, id).st === 'no';
        this.trust.decide(uid, id, on, weak);
        if (on && !weak && str(uid).toLowerCase() === this.selfId()) this.forgetRemoval(str(id), str((this.trust.pin(uid, id) || {}).ik_sig));
        // war abgelehnt: was es inzwischen geschickt hat (auch Schlüssel laufender Kanäle), wurde verworfen – das „hello“ lässt sie noch einmal kommen
        if (back) this.greet(str(uid).toLowerCase() === this.selfId() ? this.me().account.vrc_id : str(uid).toLowerCase(), id);
        if (!weak) this.release(uid, id, on);
        this.regroup(uid);
    }
    release(uid, id, on) {
        const mine = this.me().account.vrc_id;
        for (const x of this.trust.take(uid, id)) if (on) try { this.handle(x.m, x.p, mine); } catch (e) { /* einzelne kaputte Nachricht */ }
    }
    /** Gruppen mit dieser Person: vor der nächsten Nachricht neue Schlüssel verteilen (jetzt auch an das angenommene Gerät) */
    regroup(uid) { const g = this.groups(); let ch = false; for (const x of Object.values(g)) if (!x.left && x.members.some(u => str(u).toLowerCase() === str(uid).toLowerCase())) { x.rotate = true; ch = true; } if (ch) this.saveGroups(g);
        this.dropSenderKeys();   // 🔒-Kanäle und Alben genauso (wer dabei ist, weiß nur der Server → alle)
    }
    /** ein neu erkanntes Gerät dieser Person: in Gruppen mit ihr vor der nächsten Nachricht neue Schlüssel verteilen */
    onNewDevice(uid) {
        const g = this.groups();
        let ch = false;
        for (const x of Object.values(g)) if (!x.left && x.my && x.members.some(u => str(u).toLowerCase() === str(uid).toLowerCase())) { x.rotate = true; ch = true; }
        if (ch) this.saveGroups(g);
    }
    /** eigene Sende-Ketten der 🔒-Kanäle und Sender-Schlüssel der Alben verwerfen (nur zum Lesen bleiben sie) – vor dem nächsten Senden neue */
    dropSenderKeys() {
        const rc = this.get(this.key('rc_state'), null);
        if (rc && rc.rooms) { for (const x of Object.values(rc.rooms)) x.my = null; this.put(this.key('rc_state'), rc); }
        const al = this.get(this.key('al_state2'), null);
        if (al && al.albums) { for (const x of Object.values(al.albums)) x.mine = null; this.put(this.key('al_state2'), al); }
    }
    /** entschlüsselte 1:1-Nutzlast anwenden (gleich für nexus-v1 und signal-v1) → true = neue Nachricht für den Zähler */
    handle(m, p, mine) {
        if (p.t === 'devrev') { this.onRevoked(m.from, this.trust.revoke(m.from, p.ik, m.from_dev), mine); return false; }   // auf einem anderen Gerät entfernt
        if (p.t === 'gctl') { this.groupCtl(m.from, p, mine, m.from_dev); return false; }
        if (p.t === 'akey' || p.t === 'akreq') { if (this.app.albums && this.app.albums.crypt) { const r = this.app.albums.crypt.onPayload(m.from, p, m.from_dev); if (r && r.catch) r.catch(() => {}); } return false; }   // 9.9 Album-Schlüssel (nur über 1:1-E2E)
        if (p.t === 'rkey') { if (this.app.rooms && this.app.rooms.crypt) this.app.rooms.crypt.onKey(m.from, p, mine); return false; }   // 9.5 Sender-Schlüssel für 🔒-Kanäle (nur über 1:1-E2E)   // 3.5 Gruppen-Verwaltung und Sender-Schlüssel (nur über 1:1-E2E)
        if (p.t === 'call') { if (this.app.voice) this.app.voice.signal(m.from, p, mine); return false; }   // 3.7 Sprachanruf-Signalisierung
        if (p.t === 'toykey') { if (this.app.toyremote) this.app.toyremote.onChatKey(m.from, p, mine); return false; }   // 9.4 Schlüssel je Partner-Paar für die Fernsteuerung (nur über 1:1-E2E)
        // Abgleich von eigenen Geräten; Groß-/Kleinschreibung egal (sonst würde ein eigener Abgleich zur Unterhaltung „mit mir selbst“)
        const self = str(mine).toLowerCase(), fromMe = str(m.from).toLowerCase() === self;
        const conv = fromMe ? str(p.conv).toLowerCase() : str(m.from).toLowerCase();
        if (!UID.test(conv) || conv === self) return false;   // nie eine Unterhaltung mit mir selbst anlegen
        if (!p.at) p.at = m.at * 1000;
        const added = this.apply(conv, p, fromMe);
        if (added && !fromMe && (p.t === 'msg' || p.t === 'hr')) { this.unreadMark(conv); return true; }
        return false;
    }
    unreadMark(uid) { const u = this.get(this.key('chat_unread'), {}); u[uid] = (u[uid] || 0) + 1; this.put(this.key('chat_unread'), u); }
    start() {
        clearInterval(this.timer);
        this.timer = setInterval(() => { try { if (this.get(this.key('chat_dev'), null)) this.poll().catch(() => {}); } catch (e) { /* kein Konto */ } }, 20000);
        if (this.timer.unref) this.timer.unref();
    }
    stop() { clearInterval(this.timer); }

    list() {
        const c = this.convs(), u = this.get(this.key('chat_unread'), {}), k = this.known();
        const names = {};
        try { for (const f of this.app.vrc.friendList()) names[f.id] = f.name; } catch (e) { /* ohne Freunde */ }
        const groups = this.groups();
        for (const g of Object.values(groups)) if (!g.left && !c['g:' + g.id]) c['g:' + g.id] = [];
        let self = ''; try { self = this.selfId(); } catch (e) { /* ohne Konto */ }
        return Object.entries(c).filter(([id]) => CONV.test(id) && id !== self).map(([id, l]) => {
            const g = isGroup(id) ? groups[id.slice(2)] : null;
            return { uid: id, group: !!g, left: !!(g && g.left), members: g ? g.members.length : 0, name: g ? g.name : names[id] || '', last: l[l.length - 1], unread: u[id] || 0, changed: !!(k[id] && k[id].changed) || this.trust.open(id).length > 0, verified: !!(k[id] && k[id].verified && !k[id].renew) };
        }).filter(x => !isGroup(x.uid) || groups[x.uid.slice(2)]).sort((a, b) => (b.last ? b.last.at : 0) - (a.last ? a.last.at : 0));
    }
    async open(uid) {
        uid = str(uid).toLowerCase();
        if (isGroup(uid)) return this.groupOpen(uid);
        if (!UID.test(uid)) throw new UserError('Ungültige VRChat-User-ID.');
        if (uid === this.selfId()) throw new UserError(SELF_MSG);
        const dev = await this.device();
        const u = this.get(this.key('chat_unread'), {}); delete u[uid]; this.put(this.key('chat_unread'), u);
        let safety = '', devices = [], wait = false;
        const signal = [];
        try {
            const theirs = (await this.call('devices', { uid })).devices, mine = await this.ownDevices();
            this.ownAt = Date.now();
            this.trust.assess(uid, theirs);
            devices = theirs.map(d => ({ device: d.device, created: d.created }));
            const bad = this.trust.notices(uid).some(x => x.why === 'bad');
            // Nummer über alle Geräte beider Seiten; für dieses Gerät zählt immer der eigene Schlüssel, nicht die Angabe des Servers
            // Eigene Geräte zählen erst, wenn sie bestätigt sind – sonst würde die Nummer auch mit einem fremden Gerät auf beiden Seiten gleich aussehen.
            const myId = this.me().account.vrc_id, others = mine.filter(d => d.device !== dev.id), ownSt = d => (this.trust.pin(myId, d.device) || {}).st;
            const ownKeys = others.filter(d => ownSt(d) === 'ok').map(d => d.ik_sig).concat([dev.idSig.pub]);
            wait = others.some(d => ownSt(d) === 'new');
            if (theirs.length && !bad && !wait) safety = E.safetyNumber(ownKeys, theirs.map(d => d.ik_sig));
            this.shown.set(uid, { safety, ids: theirs.map(d => d.device) });
            // 8.3 Signal-Sicherheitsnummer (libsignal-Fingerprint) je Gerätepaar: dieses Gerät ↔ Gerät der Gegenseite
            const sk = this.sig.available() ? this.sig.keys() : null, box = this.box();
            if (sk && !bad) for (const d of theirs) if (remoteCapable(d)) signal.push({ device: d.device, number: this.sig.safetyNumber(myId, sk.pub, uid, d.sig_ik), active: this.sig.hasSession(uid + '.' + d.device) });
            for (const d of devices) {
                const pin = this.trust.pin(uid, d.device);
                d.st = pin ? pin.st : 'bad';
                d.proto = this.protoFor(uid, theirs.find(x => x.device === d.device), box);
                if (d.st === 'ok' && d.proto === DOWN) this.trust.mark(uid, d.device, DOWN);
            }
            for (const d of others) if (ownSt(d) === 'ok' && this.protoFor(myId, d, box) === DOWN) this.trust.mark(myId, d.device, DOWN);
        } catch (e) { this.error = e.message; }
        const k = this.known()[uid] || {};
        // Gelesen-Häkchen: einmal je neuem Stand, abschaltbar
        const msgs = this.convs()[uid] || [], last = msgs.filter(m => !m.me && !m.deleted).pop(), meta = this.meta(), cm = meta[uid] = meta[uid] || {};
        if (this.prefs().receipts && last && last.at > (cm.readSent || 0) && devices.length) {
            cm.readSent = last.at; this.put(this.key('chat_meta'), meta);
            await this.control(uid, { t: 'read', upto: last.at }).catch(() => {});
        }
        const favs = this.favs().filter(f => f.conv === uid).map(f => f.id);
        // 9.9: ohne Gerät der Gegenseite → Text darf warten (bleibt auf diesem Gerät); Sprach-Nachrichten-Stand für die Oberfläche
        return { uid, messages: this.convs()[uid] || [], pins: cm.pins || [], favs, emoji: EMOJI, prefs: this.prefs(), safety, safety_wait: wait, signal, devices, ready: devices.length > 0, verified: !!k.verified && !k.renew, changed: !!k.changed, error: this.error,
            trust: { items: this.trust.open(uid), held: this.trust.heldCount(uid) }, own: this.ownNotices(),
            can_wait: !devices.length && !this.error, waiting: this.wait.info(uid), voice: this.voice.state() };
    }
    /** eigene Geräte, über die noch entschieden werden muss */
    ownNotices() { return this.trust.open(this.me().account.vrc_id); }
    meta() { return this.get(this.key('chat_meta'), {}); }
    favs() { return this.get(this.key('chat_favs'), []); }
    prefs() { return Object.assign({ receipts: true }, this.get(this.key('chat_prefs'), {})); }
    msgOf(uid, id) { const m = (this.convs()[str(uid).toLowerCase()] || []).find(x => x.id === str(id)); if (!m) throw new UserError('Nachricht nicht gefunden.'); return m; }
    /** Bild verschlüsseln und als Chiffretext hochladen – der Schlüssel geht nur in der E2E-Nachricht mit */
    async sendImage(uid, file, caption) {
        const buf = file && file.buffer ? Buffer.from(file.buffer) : null;
        if (!buf || !buf.length) throw new UserError('Kein Bild gewählt.');
        if (buf.length > IMG_MAX) throw new UserError('Bild zu groß (max. 4 MB).');
        const mime = MIME(buf);
        if (!mime) throw new UserError('Nur PNG, JPEG, GIF oder WebP.');
        const key = crypto.randomBytes(32), iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
        const ct = Buffer.concat([c.update(buf), c.final(), c.getAuthTag()]);
        const up = await this.call('blob_put', { data: ct.toString('base64'), allow: this.membersOf(uid) });
        try { return await this.send(uid, caption, { img: { b: str(up.id), k: key.toString('base64'), n: iv.toString('base64'), m: mime, s: buf.length } }); }
        catch (e) { await this.call('blob_del', { id: str(up.id) }).catch(() => {}); throw e; }   // 9.9: nicht zugestellt → Chiffretext nicht liegen lassen
    }
    /** 9.9: wer einen Chiffretext laden darf (1:1: Gegenüber; Gruppe: Mitglieder) */
    membersOf(uid) { const g = isGroup(uid) ? this.groups()[str(uid).slice(2)] : null; return g ? g.members : [str(uid).toLowerCase()]; }
    /** „<uid>:<msgid>“ → Nachricht (oder null) */
    msgByRef(ref) {
        const r0 = str(ref).toLowerCase(), cut0 = r0.lastIndexOf(':'), uid = r0.slice(0, cut0), id = r0.slice(cut0 + 1);
        return CONV.test(uid || '') && /^[0-9a-f]{16}$/.test(id || '') ? (this.convs()[uid] || []).find(x => x.id === id) || null : null;
    }
    /** Chiffretext vom Briefkasten holen (null = weg/abgelaufen) */
    async blob(id) {
        const o = this.me();
        let r;
        try { r = await fetch(BASE() + '/nexuschat.php?a=blob_get', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: o.token, id }), signal: AbortSignal.timeout(30000) }); }
        catch (e) { return null; }
        if (!r.ok || !/octet-stream/.test(r.headers.get('content-type') || '')) return null;
        return Buffer.from(await r.arrayBuffer());
    }
    /** eine Unterhaltung lokal ändern (z. B. Zustell-Stand, Transkript) */
    patchConv(uid, fn) { const c = this.convs(), l = c[uid]; if (!l) return; fn(l); this.put(this.key('chat_msgs'), c); }
    patchMsg(uid, id, fn) { this.patchConv(str(uid).toLowerCase(), l => { const m = l.find(x => x.id === str(id)); if (m) fn(m); }); }
    /** Bild für die Oberfläche: nexus.php?chimg=<uid>:<msgid> – laden, entschlüsseln, kurz im Speicher halten */
    async image(ref) {
        const m = this.msgByRef(ref);
        if (!m || !m.img) return { status: 404, headers: {}, body: '' };
        let body = this.imgs.get(m.img.b);
        if (!body) {
            const ct = await this.blob(m.img.b);
            if (!ct) return { status: 404, headers: {}, body: '' };
            if (ct.length < 17) return { status: 422, headers: {}, body: '' };   // sonst gälte ein zu kurzes Prüfsiegel
            try {
                const d = crypto.createDecipheriv('aes-256-gcm', Buffer.from(m.img.k, 'base64'), Buffer.from(m.img.n, 'base64'));
                d.setAuthTag(ct.subarray(ct.length - 16));
                body = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
            } catch (e) { return { status: 422, headers: {}, body: '' }; }
            this.imgs.set(m.img.b, body);
            if (this.imgs.size > 40) this.imgs.delete(this.imgs.keys().next().value);
        }
        return { status: 200, headers: { 'Content-Type': m.img.m, 'Cache-Control': 'no-store' }, body };
    }
    // ================= 3.5 Gruppen (Megolm-Prinzip) =================
    groups() { return this.get(this.key('chat_groups'), {}); }
    saveGroups(g) { this.put(this.key('chat_groups'), g); }
    names() { const n = {}; try { for (const f of this.app.vrc.friendList()) n[f.id] = f.name; } catch (e) { /* egal */ } return n; }
    sysNote(gid, text, kind, extra) { this.store('g:' + gid, Object.assign({ id: 's' + rid(), sys: true, text, at: Date.now() }, kind ? { kind } : {}, extra || {})); }
    /** wartet bei dieser Person wirklich etwas auf eine Entscheidung? (sonst fehlt nur ein erreichbares Gerät) */
    gDecide(u) { return this.trust.notices(u).some(x => x.why === 'new' || x.why === 'no' || x.why === DOWN); }
    /** Hinweis ohne Entscheidung: als Vorlage mit Name gespeichert, damit die Oberfläche ihn übersetzen kann */
    gNoDevice(u) { const name = this.names()[u] || u.slice(0, 12) + '…'; return { text: G_NO_DEVICE.replace('{name}', () => name), extra: { tpl: G_NO_DEVICE, name } }; }
    /*
     * Verwaltungs-Mitteilungen (Anlegen, Entfernen, Aufnehmen, Umbenennen, Verlassen) gehen nie verloren: erst vorgemerkt (chat_gnote,
     * übersteht einen Neustart), nach dem Senden gestrichen, sonst beim Abruf wiederholt. Je Gruppe und Person zählt die neueste.
     */
    gNotes() { return this.get(this.key('chat_gnote'), {}); }
    saveNotes(n) { this.put(this.key('chat_gnote'), n); }
    gForget(k, payload) { const n = this.gNotes(); if (n[k] && JSON.stringify(n[k].payload) === JSON.stringify(payload)) { delete n[k]; this.saveNotes(n); } }
    /** wem eine Änderung dieser Gruppe noch nicht mitgeteilt werden konnte */
    gPending(gid) { return Object.keys(this.gNotes()).filter(k => k.startsWith(gid + '|')).map(k => k.split('|')[1]); }
    /**
     * Gruppen-Verwaltung an alle Mitglieder (je 1:1-E2E) → nicht Erreichte. payload darf eine Funktion sein: dann wird je Person der Stand
     * im Augenblick des Sendens gebildet. still(u): wird vor jedem einzelnen Versand gefragt. quiet: ohne Hinweiszeile im Verlauf
     */
    async groupTell(members, payload, quiet, still) {
        const make = typeof payload === 'function' ? payload : () => payload, first = make();
        const mine = this.me().account.vrc_id, failed = [], wait = [];
        if (!first) return failed;
        const gid = first.gid, others = members.filter(u => u !== mine && GUID.test(u));   // mit unmöglichen Kennungen scheiterte jede Anfrage
        const remember = list => { const notes = this.gNotes(); for (const [u, p] of list) notes[gid + '|' + u] = { payload: p, since: Date.now() }; this.saveNotes(notes); };
        remember(others.map(u => [u, first]));
        for (const u of others) {
            if (still && !still(u)) continue;
            const p = make();
            if (!p) break;
            if (typeof payload === 'function') remember([[u, p]]);
            try {
                await this.sendPayload(u, Object.assign({ t: 'gctl', id: rid(), at: Date.now() }, p), Object.assign({ skip: this.gHeldDevices(u), report: devices => this.gReport(u, devices) }, still ? { still: () => still(u) } : {}));
                this.gForget(gid + '|' + u, p);
            } catch (e) {
                if (e.code === 'GONE') continue;
                failed.push(u);
                if (e.code === 'TRUST') wait.push(u);
            }
        }
        if (!quiet && wait.length && first.op !== 'leave') {
            const n = this.names(), ask = wait.filter(u => this.gDecide(u));
            if (ask.length) this.sysNote(gid, '⚠ Nicht erreicht: ' + ask.map(u => n[u] || u.slice(0, 12) + '…').join(', ') + '. Öffne den Chat mit dieser Person und entscheide dort über ihr Gerät – danach liest sie hier wieder mit.');
            for (const u of wait.filter(x => !ask.includes(x))) { const h = this.gNoDevice(u); this.sysNote(gid, h.text, 'hint', h.extra); }
        }
        return failed;
    }
    /** Vorgemerktes noch einmal senden (beim Abruf); bleibt es liegen, wird der Abstand größer */
    async groupNotify() {
        if (this.noting) return;
        this.noting = true;
        this.noteAt = this.noteAt || new Map();
        try {
            for (const k of Object.keys(this.gNotes())) {
                const n = this.gNotes()[k], wait = this.noteAt.get(k);
                if (!n) continue;
                const [gid, u] = k.split('|');
                if (Date.now() - n.since > G_NOTE_MS || !GUID.test(u) || (n.payload.op === 'sync' && !this.groups()[gid])) { this.gForget(k, n.payload); continue; }
                if (wait && Date.now() < wait.at && Date.now() > wait.at - G_NOTE_WAIT_MAX) continue;
                try {
                    // den Stand immer frisch bilden: was inzwischen dazukam, gilt
                    const g = this.groups()[gid], now = n.payload.op === 'sync' && g && !g.left && g.admin === this.me().account.vrc_id ? this.gState(g) : n.payload;
                    await this.sendPayload(u, Object.assign({ t: 'gctl', id: rid(), at: Date.now() }, now), { skip: this.gHeldDevices(u), report: devices => this.gReport(u, devices) });
                    this.gForget(k, n.payload);
                    this.noteAt.delete(k);
                } catch (e) { const ms = wait ? Math.min(G_NOTE_WAIT_MAX, wait.ms * 2) : G_NOTE_WAIT_MS; this.noteAt.set(k, { at: Date.now() + ms, ms }); }
            }
        } finally { this.noting = false; }
    }
    /** der Stand einer Gruppe, wie ihn der Ersteller mitteilt */
    gState(g) { return { op: 'sync', gid: g.id, at: Math.max(g.at || 0, g.raw || 0) || g.created, name: g.name, admin: g.admin, members: g.members, gone: g.gone || {}, back: g.back || {} }; }
    /*
     * Abstände je Gerät („Kennung|Gerät“, bzw. „Kennung|*“ für eine gescheiterte Abfrage). Gemerkt (chat_gbad) nur bei nachweislich
     * unbrauchbarem Schlüssel-Paket: 10 Minuten, verdoppelt, höchstens 6 Stunden. Alles Vorübergehende: kurze Pause im Arbeitsspeicher
     */
    gBad() { return this.get(this.key('chat_gbad'), {}); }
    gSoonMap() { return (this.gSoon = this.gSoon || new Map()); }
    gHeld(u, d) {
        const k = u + '|' + d, soon = (this.gSoonMap().get(k) || {}).until || 0, b = this.gBad()[k];
        return (soon > Date.now() && soon <= Date.now() + G_SOON_MAX) || (!!b && Date.now() < b.at && Date.now() > b.at - G_BAD_MAX);
    }
    gHeldDevices(u) {
        const out = new Set();
        for (const k of new Set([...Object.keys(this.gBad()), ...this.gSoonMap().keys()])) { const [who, d] = k.split('|'); if (who === u && d !== '*' && this.gHeld(u, d)) out.add(d); }
        return out;
    }
    /** kurze Pause, die bei wiederholtem Scheitern wächst (5, 10, 20, 40, 60 s; nach Erfolg wieder 5); bei 429 mindestens wie verlangt */
    gPause(k, e) {
        const last = this.gSoonMap().get(k), wait = last ? Math.min(G_SOON_MAX, last.wait * 2) : G_SOON_MS;
        const asked = e && e.status === 429 ? Math.min(G_SOON_MAX, (e.retryAfter || 0) * 1000) : 0;
        this.gSoonMap().set(k, { until: Date.now() + Math.max(wait, asked), wait });
    }
    gLong(k) {
        const bad = this.gBad(), b = bad[k], wait = b ? Math.min(G_BAD_MAX, b.wait * 2) : G_BAD_MS;
        bad[k] = { at: Date.now() + wait, wait };
        this.put(this.key('chat_gbad'), bad);
    }
    gClear(k) { this.gSoonMap().delete(k); const bad = this.gBad(); if (bad[k]) { delete bad[k]; this.put(this.key('chat_gbad'), bad); } }
    /** Bericht von sendPayload auswerten: je Gerät Abstand löschen, merken (Paket unbrauchbar) oder kurz pausieren */
    gReport(u, devices) {
        for (const d of devices) {
            const k = u + '|' + d.device;
            if (d.ok) this.gClear(k);
            else if (d.why === 'nokey' || d.why === 'bad') this.gLong(k);
            else if (d.why === 'later') this.gPause(k, d.error);
        }
    }
    /** Hinweiszeile höchstens einmal je Zeitraum und Anlass */
    gTell(gid, what, text, kind, extra) {
        const told = this.get(this.key('chat_gtold'), {}), k = gid + '|' + what;
        if (Date.now() - (told[k] || 0) < G_TOLD_MS) return;
        for (const [x, at] of Object.entries(told)) if (Date.now() - at >= G_TOLD_MS) delete told[x];
        told[k] = Date.now();
        this.put(this.key('chat_gtold'), told);
        this.sysNote(gid, text, kind, extra);
    }
    /** eigene Sender-Sitzung: neu bei Mitgliederwechsel, nach 100 Nachrichten oder 7 Tagen. got = Geräte, die den Schlüssel haben */
    async ensureSender(gid) {
        const all = this.groups(), g = all[gid];
        if (g.my && !g.rotate && g.my.count < G_ROTATE_N && Date.now() - g.my.created < G_ROTATE_MS) return;
        g.my = Object.assign(gNewSession(), { members: g.members.slice(), got: [] }); g.rotate = false;
        all[gid] = g; this.saveGroups(all);
        // der Ersteller schickt vor jedem neuen Schlüssel den aktuellen Stand mit: wer eine Änderung verpasst hat, holt sie hier nach
        const group = () => { const x = this.groups()[gid]; return x && !x.left ? x : null; };
        if (g.admin === this.me().account.vrc_id) await this.groupTell(g.members, () => { const x = group(); return x ? this.gState(x) : null; }, true, u => !!group() && group().members.includes(u) && !this.gHeld(u, '*'));
    }
    /**
     * den laufenden Schlüssel (ab seinem jetzigen Stand) an jedes Gerät eines Mitglieds, das ihn noch nicht hat und dessen Abstand nicht
     * läuft – nach einem kurzen Ausfall holt es so auf, ohne dass alle anderen einen neuen bekommen. first: gerade neu erzeugt (dann auch
     * an Personen ohne Gerät einmal versuchen, für den Hinweis). → Personen, bei denen es gerade scheiterte
     */
    async giveKey(gid, lists, first) {
        const mine = this.me().account.vrc_id, failed = new Set(), names = this.names(), nm = u => names[u] || u.slice(0, 12) + '…';
        const group = () => { const x = this.groups()[gid]; return x && !x.left ? x : null; };
        const my = group() && group().my;
        if (!my || !my.got) return failed;   // Schlüssel einer älteren Version: schon an alle verteilt
        // die eigenen anderen Geräte genauso – zuletzt, denn als Kopie bekommen sie den Schlüssel meist schon beim Senden an die anderen
        for (const u of group().members.filter(x => x !== mine).concat(mine)) {
            if (!GUID.test(u)) continue;
            const cur = group();
            if (!cur || !cur.my || cur.my.sid !== my.sid) break;
            if (!cur.members.includes(u)) continue;
            const list = lists[u] || [], need = list.filter(d => !cur.my.got.includes(u + '|' + d.device) && !this.gHeld(u, d.device));
            if (!need.length && (u === mine || list.length || !first || this.gHeld(u, '*'))) continue;
            const skip = new Set(list.filter(d => !need.includes(d)).map(d => d.device));
            const still = () => { const x = group(); return !!x && x.members.includes(u) && !!x.my && x.my.sid === my.sid; };
            const report = devices => {
                this.gReport(u, devices);
                const all = this.groups(), x = all[gid];
                if (!x || !x.my || x.my.sid !== my.sid) return;
                for (const d of devices) if (d.ok && !x.my.got.includes(u + '|' + d.device)) x.my.got.push(u + '|' + d.device);
                this.saveGroups(all);
            };
            const copied = devices => {   // eigene Geräte, die ihn gerade als Kopie bekommen haben
                const all = this.groups(), x = all[gid];
                if (!x || !x.my || x.my.sid !== my.sid) return;
                for (const d of devices) { this.gClear(mine + '|' + d); if (!x.my.got.includes(mine + '|' + d)) x.my.got.push(mine + '|' + d); }
                this.saveGroups(all);
            };
            try {
                await this.sendPayload(u, { t: 'gctl', id: rid(), at: Date.now(), op: 'key', gid, sid: my.sid, ck: cur.my.ck, idx: cur.my.idx, sigPub: my.sigPub }, Object.assign({ still, skip, report, copied }, u === mine ? { own: true } : {}));
            } catch (e) {
                if (e.code === 'GONE' || e.code === 'NODEV') continue;
                if (e.code === 'TRUST' && u === mine) {
                    // nur wenn wirklich eine Entscheidung offen ist – ein fehlendes Paket nennt der Hinweis weiter unten
                    if (this.trust.notices(u).some(x => x.why === 'new' || x.why === 'no')) this.gTell(gid, u + '|trust', G_OWN_TRUST, 'hint');
                    continue;
                }
                if (e.code === 'TRUST') {
                    // ohne offene Entscheidung (z. B. kein Schlüssel-Paket) nennt der Hinweis weiter unten, dass kein Gerät erreichbar ist
                    if (this.gDecide(u)) this.gTell(gid, u + '|trust', 'Nicht erreicht: ' + nm(u) + '. Öffne den Chat mit dieser Person und entscheide dort über ihr Gerät – danach liest sie hier wieder mit.');
                    continue;
                }
                failed.add(u);
                for (const d of need) this.gPause(u + '|' + d.device, e);
                if (!need.length) this.gPause(u + '|*', e);
            }
        }
        return failed;
    }
    async groupSend(gid, msg) {
        const mine = this.me().account.vrc_id, dev = await this.device();
        let all = this.groups(), g = all[gid];
        if (!g || g.left) throw new UserError('Gruppe nicht gefunden oder verlassen.');
        if (!g.members.includes(mine)) throw new UserError('Du bist nicht (mehr) Mitglied dieser Gruppe.');
        // Geräte zuerst prüfen: ein neu erkanntes Gerät löst neue Schlüssel aus, und die gehen noch VOR dieser Nachricht hinaus.
        // Ändern sich während des Verteilens die Mitglieder: neuer Schlüssel, neu verteilen, erst dann verschlüsseln (höchstens 3 Mal)
        const lists = {}, lost = new Set();
        let failed = new Set();
        // wieder eine Sitzung mit dem Gerät (es hat z. B. selbst geschrieben): sein Abstand ist damit erledigt
        const box = this.box();
        for (const k of Object.keys(this.gBad())) if (box.has(k)) this.gClear(k);
        for (let round = 0; ; round++) {
            for (const u of g.members) {
                if (lists[u]) continue;
                if (!GUID.test(u)) { lists[u] = []; continue; }   // unmögliche Kennung: nie abfragen
                if (u !== mine && this.gHeld(u, '*')) { lists[u] = []; lost.add(u); continue; }
                try { lists[u] = this.trust.assess(u, (await this.call('devices', { uid: u })).devices.filter(d => d.device !== dev.id)); this.gSoonMap().delete(u + '|*'); }   // nur an bestätigte Geräte
                catch (e) { lists[u] = []; lost.add(u); this.gPause(u + '|*', e); }
            }
            const before = (this.groups()[gid].my || {}).sid;
            await this.ensureSender(gid);
            const now = this.groups()[gid];
            if (now && !now.left && now.my) failed = await this.giveKey(gid, lists, now.my.sid !== before);
            all = this.groups(); g = all[gid];
            if (!g || g.left) throw new UserError('Gruppe nicht gefunden oder verlassen.');   // inzwischen verlassen oder entfernt
            if (g.my && !g.rotate && (!g.my.members || sameSet(g.my.members, g.members)) && g.members.every(u => lists[u])) break;
            if (round >= 3) throw new UserError('Die Mitglieder haben sich gerade geändert, bitte noch einmal senden.');
        }
        // wer liest diese Nachricht? Geräte mit Schlüssel (die eigenen bekommen ihn als Kopie)
        const got = g.my.got, has = (u, d) => !got || got.includes(u + '|' + d.device);
        const others = g.members.filter(u => u !== mine && GUID.test(u)), missed = others.filter(u => !(lists[u] || []).some(d => has(u, d)));
        if (others.length && missed.length === others.length) throw new UserError(G_UNREACHABLE);   // der Text bleibt im Eingabefeld
        const names = this.names(), nm = u => names[u] || u.slice(0, 12) + '…';
        for (const u of missed) if ((lost.has(u) || failed.has(u) || (lists[u] || []).length) && !this.gDecide(u)) { const h = this.gNoDevice(u); this.gTell(gid, u, h.text, 'hint', h.extra); }
        // eines meiner anderen Geräte fehlt (auch nach einem vorübergehenden Fehler)
        if (lost.has(mine)) this.gTell(gid, mine + '|*', G_OWN_MISSING, 'hint');
        for (const d of lists[mine] || []) if (!has(mine, d)) this.gTell(gid, mine + '|' + d.device, G_OWN_MISSING, 'hint');
        // nur ein einzelnes Gerät fehlt: leise, einmal je Gerät und Zeitraum
        for (const u of others) if (!missed.includes(u)) for (const d of lists[u] || []) if (!has(u, d)) this.gTell(gid, u + '|' + d.device, 'Hinweis: Ein Gerät von ' + nm(u) + ' bekommt gerade keine Nachrichten dieser Gruppe.');
        const s = g.my, ck = Buffer.from(s.ck, 'base64'), mk = ghmac(ck, 1), [key, iv] = gKeys(mk);
        const aad = Buffer.from(gid + '|' + s.sid + '|' + s.idx);
        const c = crypto.createCipheriv('aes-256-gcm', key, iv); c.setAAD(aad);
        const ct = Buffer.concat([c.update(Buffer.from(JSON.stringify(Object.assign({}, msg, { conv: 'g:' + gid, by: mine })), 'utf8')), c.final(), c.getAuthTag()]);
        const env = { g: gid, s: s.sid, i: s.idx, c: ct.toString('base64'), sig: gSign(s.sigPriv, Buffer.concat([aad, ct])) };
        s.ck = ghmac(ck, 2).toString('base64'); s.idx++; s.count++;
        all[gid] = g; this.saveGroups(all);
        const body = JSON.stringify(env), out = [];
        for (const u of g.members) for (const d of lists[u] || []) if (has(u, d)) out.push({ to: u, dev: d.device, body });
        // auch hier: wer inzwischen entfernt ist, bekommt nichts mehr
        const still = body2 => { const x = this.groups()[gid]; body2.msgs = body2.msgs.filter(m => x && !x.left && x.members.includes(m.to)); return body2.msgs.length > 0; };
        for (let i = 0; i < out.length; i += 50) await this.call('send', { device: dev.id, msgs: out.slice(i, i + 50) }, undefined, still);
        // an der Nachricht selbst: wer sie nicht bekommen hat (steht nur hier, nie im verschlüsselten Inhalt)
        if (missed.length) msg.missed = missed;
        return msg;
    }
    /** eingehende Gruppennachricht prüfen (Mitglied? Signatur?), Kette vorspulen, entschlüsseln, anwenden */
    groupRecv(m, env, mine, retry) {
        const all = this.groups(), g = all[str(env.g)];
        if (!g || g.left || !g.members.includes(m.from)) return null;
        const pk = m.from + '|' + str(env.s), peer = g.peers && g.peers[pk];
        const st = peer && peer.dev ? (this.trust.pin(m.from, peer.dev) || {}).st : '';   // Gerät inzwischen abgelehnt oder wieder offen?
        if (st === 'no') return null;
        // wartet schon eine frühere Nachricht dieser Person, deren Schlüssel jetzt da ist, kommt diese dahinter (sonst ginge z. B. eine
        // Bearbeitung aus demselben Abruf ins Leere)
        const behind = !retry && this.get(this.key('chat_gpend'), []).some(x => x.from === m.from && str(x.env.g) === g.id && g.peers && g.peers[m.from + '|' + str(x.env.s)]);
        if (!peer || st === 'new' || behind) {   // Schlüssel noch nicht da – kurz aufheben und nach dem nächsten Abholen erneut versuchen
            if (!retry) { const pend = this.get(this.key('chat_gpend'), []); pend.push({ from: m.from, at: m.at, env, id: m.id }); this.put(this.key('chat_gpend'), pend.slice(-300)); }
            return { pending: true };
        }
        const i = int(env.i), ct = Buffer.from(str(env.c), 'base64'), aad = Buffer.from(g.id + '|' + str(env.s) + '|' + i);
        if (ct.length < 17 || !gVerify(peer.sigPub, Buffer.concat([aad, ct]), env.sig)) throw new Error('Signatur ungültig.');
        let mk;
        if (i < peer.idx) { mk = peer.skipped && peer.skipped[i]; if (!mk) throw new Error('Nachricht bereits gelesen oder zu alt.'); delete peer.skipped[i]; mk = Buffer.from(mk, 'base64'); }
        else {
            if (i - peer.idx > 1000) throw new Error('Zu viele Nachrichten übersprungen.');
            let ck = Buffer.from(peer.ck, 'base64');
            peer.skipped = peer.skipped || {};
            for (let k = peer.idx; k < i; k++) { peer.skipped[k] = ghmac(ck, 1).toString('base64'); ck = ghmac(ck, 2); }
            mk = ghmac(ck, 1); peer.ck = ghmac(ck, 2).toString('base64'); peer.idx = i + 1;
            const ks = Object.keys(peer.skipped); if (ks.length > 2000) for (const k of ks.slice(0, ks.length - 2000)) delete peer.skipped[k];
        }
        const [key, iv] = gKeys(mk), d = crypto.createDecipheriv('aes-256-gcm', key, iv);
        d.setAAD(aad); d.setAuthTag(ct.subarray(ct.length - 16));
        const p = JSON.parse(Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]).toString('utf8'));
        this.saveGroups(all);
        // wer geschrieben hat, steht unter Signatur und Verschlüsselung; passt es nicht zum Umschlag, hat jemand Fremdes weitergereicht
        if (p.by !== undefined && str(p.by).toLowerCase() !== str(m.from).toLowerCase()) throw new Error('Absender passt nicht.');
        if (!p.at) p.at = m.at * 1000;
        const conv = 'g:' + g.id;
        const added = this.apply(conv, p, m.from === mine, m.from);
        // ältere Version ohne „by“: merken, mit welchem Schlüssel – taucht er unter zweitem Namen auf, wird die Nachricht gekennzeichnet
        if (added && p.by === undefined && m.from !== mine) this.patchMsg(conv, p.id, x => { x.ks = pk; if (peer.dup) x.unsure = true; });
        return { conv, counted: added && m.from !== mine && (p.t === 'msg' || p.t === 'hr') };
    }
    groupRetry(mine) {
        const pend = this.get(this.key('chat_gpend'), []);
        if (!pend.length) return 0;
        let got = 0; const keep = [];
        for (const x of pend) {
            if (Date.now() - x.at * 1000 > 7 * 86400000) continue;
            try { const r = this.groupRecv({ from: x.from, at: x.at, id: x.id }, x.env, mine, true); if (r && r.pending) keep.push(x); else if (r && r.counted) { got++; this.unreadMark(r.conv); } } catch (e) { /* verwerfen */ }
        }
        this.put(this.key('chat_gpend'), keep);
        return got;
    }
    /** Gruppen-Steuerung (kommt nur über 1:1-E2E): sync = Name/Mitglieder (nur vom Admin), key = Sender-Schlüssel, leave */
    groupCtl(from, p, mine, dev) {
        const gid = str(p.gid);
        if (!/^[0-9a-f]{16}$/.test(gid)) return;
        const all = this.groups(), names = this.names(), nm = u => names[u] || (u === mine ? 'Du' : u.slice(0, 12) + '…');
        let g = all[gid];
        const cap = Date.now() + G_SKEW_MS, raw = Math.max(0, int(p.at)), at = Math.min(cap, raw || Date.now());
        const left = () => this.get(this.key('chat_gleft'), {});
        if (p.op === 'sync') {
            const listed = [...new Set([].concat(p.members || []).map(x => str(x).toLowerCase()).filter(x => GUID.test(x)))].slice(0, GMAX);
            const modern = !!p.gone && typeof p.gone === 'object', gone = gTombs(p.gone), back = gTombs(p.back), mineBack = back[mine] || 0;
            if (!listed.includes(str(from))) return;
            if (!g) {
                if (!listed.includes(mine) || str(p.admin) !== from) return;
                const gl = left(), was = gl[gid];
                // selbst verlassen: zurück nur durch ein Aufnehmen, das jünger ist als das beim Austritt bekannte (beides nach der Uhr der
                // Gruppe, die eigene spielt keine Rolle); ältere Versionen sagen das nicht dazu
                if (was && modern && !(mineBack > (was.back || 0))) return;
                const next = { id: gid, name: cut(str(p.name), 40) || 'Gruppe', admin: from, members: listed, created: Date.now(), peers: {}, my: null, rotate: true, at, raw, rawDev: str(dev), gone, back, real: Object.assign({}, back), modern };
                if (modern) next.selfBack = mineBack;
                next.members = listed.filter(u => !gRemoved(next, u));
                if (!next.members.includes(mine)) return;
                if (was) { delete gl[gid]; this.put(this.key('chat_gleft'), gl); }
                // wieder dabei: ein noch nicht zugestellter eigener Austritt darf die Aufnahme nicht aufheben
                const notes = this.gNotes();
                for (const k of Object.keys(notes)) if (k.startsWith(gid + '|') && notes[k].payload.op === 'leave') delete notes[k];
                this.saveNotes(notes);
                g = all[gid] = next;
                this.saveGroups(all);
                this.sysNote(gid, '👥 ' + nm(from) + ' hat dich zur Gruppe „' + g.name + '“ hinzugefügt.');
                return;
            }
            if (g.admin !== from) return;
            if (modern) g.selfBack = Math.max(g.selfBack || 0, mineBack);
            // Veraltet: kleiner als der letzte Stand – nach der (gekürzten) Zeit, oder ungekürzt vom selben Gerät, wenn schon der letzte Stand
            // von einer neuen Version kam. Liegt der gemerkte Stand in der Zukunft, der neue aber nicht (Uhr richtiggestellt, Sicherung
            // zurückgespielt), gilt der neue – nur für Stände mit Merkern, die keine Entfernung aufheben können
            const corrected = modern && (g.raw || 0) > cap && raw <= cap;
            const before = g.members.slice(), older = !corrected && raw < (g.raw || 0) && (at < (g.at || 0) || (modern && !!g.modern && str(dev) === g.rawDev));
            g.gone = gMerge(g.gone || {}, gone);
            g.back = gMerge(g.back || {}, back);
            g.real = gMerge(g.real || {}, back);   // nur Zeiten, die der Ersteller selbst genannt hat
            let members;
            if (older) members = before.filter(u => !gRemoved(g, u));   // Veraltetes: nur was es an Entfernungen weiß
            else {
                // neue Versionen schicken ihre Aufnahmezeiten selbst mit – hier wird keine erfunden
                if (!modern) for (const u of listed) if (!before.includes(u)) g.back[u] = Math.max(at, (g.gone[u] || 0) + 1);
                for (const u of before) if (!listed.includes(u)) g.gone[u] = Math.max(g.gone[u] || 0, at, (g.back[u] || 0) + 1);
                members = listed.filter(u => !gRemoved(g, u));
                g.name = cut(str(p.name), 40) || g.name;
                g.at = Math.max(at, g.at && g.at <= cap ? g.at : 0);
                g.raw = raw;
                g.rawDev = str(dev);
                g.modern = modern;
            }
            const removed = before.filter(x => !members.includes(x)), added = members.filter(x => !before.includes(x)), returned = g.left && members.includes(mine);
            g.members = members;
            for (const k of Object.keys(g.peers || {})) if (!members.includes(k.split('|')[0])) delete g.peers[k];
            if (removed.length || added.length) g.rotate = true;
            if (!members.includes(mine)) { if (!g.left) { g.left = true; g.my = null; this.saveGroups(all); this.sysNote(gid, '🚪 Du wurdest aus der Gruppe entfernt.'); } }
            else if (returned) { g.left = false; g.my = null; g.rotate = true; this.saveGroups(all); this.sysNote(gid, 'Du wurdest wieder in die Gruppe aufgenommen.'); }
            else {
                this.saveGroups(all);
                if (added.length) this.sysNote(gid, '➕ ' + added.map(nm).join(', ') + ' hinzugefügt.');
                if (removed.length) this.sysNote(gid, '➖ ' + removed.map(nm).join(', ') + ' entfernt – neue Schlüssel.');
            }
            this.saveGroups(all);
            // zwei eigene Geräte haben gleichzeitig geändert: den zusammengeführten Stand noch einmal verteilen (nicht unter der Sperre)
            if (from === mine && g.admin === mine && !g.left && !sameSet(members, listed)) {
                const payload = { op: 'sync', gid, at: Math.max(g.at, g.raw || 0), name: g.name, admin: mine, members, gone: g.gone, back: g.back }, who = [...new Set(members.concat(listed))];
                setImmediate(() => this.groupTell(who, payload).catch(() => {}));
            }
        } else if (p.op === 'key') {
            if (!g || !g.members.includes(from) || !/^[0-9a-f]{16}$/.test(str(p.sid))) return;
            if (Buffer.from(str(p.ck), 'base64').length !== 32 || Buffer.from(str(p.sigPub), 'base64').length !== 32) return;
            g.peers = g.peers || {};
            const k = from + '|' + str(p.sid);
            // derselbe Signaturschlüssel nie für zwei Personen: sonst ließe sich eine fremde Nachricht als eigene ausgeben
            // Derselbe Signaturschlüssel bei zwei Personen: eine gibt Fremdes als eigenes aus, welche, ist nicht zu sehen. Beide Ketten
            // werden gemerkt (dup): Nachrichten mit „by“ prüfen den Absender selbst, ältere – auch schon gezeigte – werden gekennzeichnet
            const twins = Object.entries(g.peers).filter(([key, x]) => x.sigPub === str(p.sigPub) && key.split('|')[0] !== from);
            if (!g.peers[k]) g.peers[k] = { ck: str(p.ck), idx: Math.max(0, int(p.idx)), sigPub: str(p.sigPub), dev: str(dev), skipped: {} };
            const chains = Object.keys(g.peers).filter(x => x.startsWith(from + '|'));
            for (const x of chains.slice(0, Math.max(0, chains.length - G_CHAINS))) delete g.peers[x];
            if (twins.length) {
                const marked = new Set([k].concat(twins.map(([key]) => key)));
                for (const key of marked) g.peers[key].dup = true;
                this.patchConv('g:' + gid, l => { for (const x of l) if (x.ks && marked.has(x.ks)) x.unsure = true; });
            }
            this.saveGroups(all);
        } else if (p.op === 'leave') {
            if (!g || !g.members.includes(from)) return;
            // veraltet, wenn inzwischen wieder aufgenommen: verglichen werden Zeiten der Gruppe („back“), die eigene Uhr der Person nur ohne sie
            const knew = Math.min(Math.max(0, int(p.back)), G_FAR), had = (g.back || {})[from] || 0;
            // ältere Versionen (ohne v) und Gruppen mit einem Ersteller auf älterem Stand: Rückfall auf die Uhr
            const sure = p.v === 2 && (g.modern || g.admin === mine);
            // „jede spätere Aufnahme gewinnt“ zählt nur Zeiten des Erstellers, keine hier beim Empfang angesetzten
            const named = ((g.admin === mine ? g.back : g.real) || {})[from] || 0;
            if (sure ? named > knew : Math.min(had, cap) > at) return;
            g.gone = gMerge(g.gone || {}, { [from]: Math.max(had, knew) + 1 });
            if (from === mine) { g.left = true; g.my = null; this.saveGroups(all); }
            else { g.members = g.members.filter(x => x !== from); g.rotate = true; this.saveGroups(all); this.sysNote(gid, '🚪 ' + nm(from) + ' hat die Gruppe verlassen.'); }
            for (const k of Object.keys(g.peers || {})) if (k.split('|')[0] === from) delete g.peers[k];
            this.saveGroups(all);
        }
    }
    groupOpen(uid) {
        const g = this.groups()[uid.slice(2)];
        if (!g) throw new UserError('Gruppe nicht gefunden.');
        const u = this.get(this.key('chat_unread'), {}); delete u[uid]; this.put(this.key('chat_unread'), u);
        const names = this.names(), mine = this.me().account.vrc_id, cm = this.meta()[uid] || {};
        const pending = g.left ? [] : this.gPending(g.id).map(x => names[x] || x.slice(0, 12) + '…');
        return { uid, group: { id: g.id, name: g.name, admin: g.admin, is_admin: g.admin === mine, left: !!g.left, pending, members: g.members.map(x => ({ uid: x, name: names[x] || (x === mine ? '' : ''), me: x === mine, admin: x === g.admin })) },
            messages: this.convs()[uid] || [], pins: cm.pins || [], favs: this.favs().filter(f => f.conv === uid).map(f => f.id), emoji: EMOJI, prefs: this.prefs(), names,
            safety: '', devices: [], ready: !g.left, verified: false, changed: false, error: this.error, can_wait: false, waiting: null, voice: this.voice.state() };
    }
    parseMembers(v) { return [...new Set(str(v).split(/[\s,;]+/).map(x => x.trim().replace(/^.*\/(usr_[0-9a-f-]{36}).*$/i, '$1').toLowerCase()).filter(Boolean))]; }
    async action(act, input, files) {
        switch (act) {
            case 'chat_setup_again': { await this.setupAgain(); return Object.assign(await this.action('chat_list', {}), { msg: 'Chat neu eingerichtet.' }); }
            // ---- Browser koppeln (chatpair.js) ----
            case 'chat_pair_start': return await this.pair.start({ history: input.history === '1' || input.history === true });
            case 'chat_pair_state': return await this.pair.state();
            case 'chat_pair_number': return await this.pair.number(input.number);
            case 'chat_pair_cancel': return await this.pair.cancel();
            case 'chat_list': {
                if (this.removed()) return { items: this.list(), error: '', own: [], device: '', requests: [], requests_error: '', removed: true };
                await this.device();
                if (input.poll === '1') { await this.poll().catch(() => {}); await this.wait.requests().catch(() => {}); }
                return { items: this.list(), error: this.error, own: this.ownNotices(), device: (this.get(this.key('chat_dev'), null) || {}).id || '', requests: this.wait.reqs, requests_error: this.wait.reqErr };
            }
            case 'chat_open': {
                if (this.removed()) { const uid = str(input.uid).toLowerCase(); return { uid, messages: this.convs()[uid] || [], removed: true, ready: false, devices: [], emoji: EMOJI, prefs: this.prefs(), pins: [], favs: [], safety: '', verified: false, changed: false, error: REMOVED, can_wait: false, waiting: null, trust: { items: [], held: 0 }, own: [], voice: this.voice.state() }; }
                this.focus = true; await this.poll().catch(() => {}); return await this.open(input.uid); }
            case 'chat_send': { const m = await this.send(input.uid, input.text); return Object.assign(await this.open(input.uid), { sent: m.id }); }
            case 'chat_verify': {
                const uid = str(input.uid).toLowerCase(), on = input.on !== '0', sh = this.shown.get(uid);
                if (!this.known()[uid]) throw new UserError('Noch keine Schlüssel bekannt.');
                if (input.on === 'seen') { this.trust.seen(uid); return await this.open(uid); }   // Hinweis „Schlüssel geändert“ gelesen – nicht verglichen
                if (on && (!sh || !sh.safety || (input.safety && str(input.safety) !== sh.safety))) throw new UserError('Die Sicherheitsnummer hat sich gerade geändert – bitte noch einmal vergleichen.');
                const { got, lost } = this.trust.verify(uid, on, on ? sh.ids : []);
                for (const id of got) this.release(uid, id, true);
                if (got.length || lost.length) this.regroup(uid);
                return await this.open(uid);
            }
            // Gerät eines Kontakts: annehmen / ablehnen / dem einfacheren Verfahren zustimmen
            case 'chat_trust': { const uid = str(input.uid).toLowerCase(); this.decide(uid, str(input.device), input.on !== '0', input.weak === '1'); return await this.open(uid); }
            // eigenes neues Gerät: „Das bin ich“ (Entfernen läuft über chat_device_remove)
            case 'chat_device_own': { this.decide(this.me().account.vrc_id, str(input.device), true, input.weak === '1'); return Object.assign(await this.action('chat_devices', {}), input.weak === '1' ? {} : { msg: 'Gerät bestätigt – es bekommt ab jetzt Kopien deiner Nachrichten.' }); }
            case 'chat_blur': this.focus = false; return { ok: true };
            // 9.5.2: kleine Statusabfrage für die rechte Leiste – richtet nichts ein, fragt nicht den Server (nur lokale Daten)
            case 'chat_state': {
                try { const u = this.get(this.key('chat_unread'), {}); let n = 0; for (const v of Object.values(u)) n += Math.max(0, int(v)); return { removed: this.removed(), setup: !!this.get(this.key('chat_dev'), null), own_new: this.ownNotices().length, unread: n, error: this.error, voice_blocked: this.voice.blocked() }; }
                catch (e) { return { setup: false, unread: 0, error: '', voice_blocked: this.voice.blocked() }; }
            }
            case 'chat_voice_state': return this.voice.state();   // 9.9: nur lokal – Panik/Privat von außen (Uhr, Handy, Stream Deck, Safeword) erkennen
            // ---- 3.5 Gruppen ----
            case 'chat_group_create': {
                const mine = this.me().account.vrc_id; await this.device();
                const name = cut(str(input.name).trim(), 40);
                if (!name) throw new UserError('Bitte einen Gruppennamen angeben.');
                const others = this.parseMembers(input.members).filter(x => x !== mine);
                for (const x of others) if (!GUID.test(x)) throw new UserError('„' + cut(x, 40) + '“ ist keine VRChat-User-ID.');
                if (!others.length) throw new UserError('Mindestens eine weitere Person auswählen.');
                if (others.length + 1 > GMAX) throw new UserError('Höchstens ' + GMAX + ' Mitglieder.');
                const gid = crypto.randomBytes(8).toString('hex'), members = [mine].concat(others);
                const at = Date.now(), all = this.groups(); all[gid] = { id: gid, name, admin: mine, members, created: at, peers: {}, my: null, rotate: true, at, raw: at, gone: {}, back: {}, modern: true, selfBack: 0 }; this.saveGroups(all);
                const failed = await this.groupTell(members, { op: 'sync', gid, name, admin: mine, members, at, gone: {}, back: {} });
                this.sysNote(gid, '👥 Gruppe „' + name + '“ erstellt.' + (failed.length ? ' ⚠ Nicht erreicht (Chat nicht eingerichtet): ' + failed.length : ''));
                return Object.assign(await this.groupOpen('g:' + gid), { msg: failed.length ? failed.length + ' Person(en) haben den Chat noch nicht eingerichtet.' : 'Gruppe erstellt.' });
            }
            case 'chat_group_members': {
                const uid = str(input.uid).toLowerCase(), all = this.groups(), g = all[uid.slice(2)], mine = this.me().account.vrc_id;
                if (!g || g.left) throw new UserError('Gruppe nicht gefunden.');
                if (g.admin !== mine) throw new UserError('Nur wer die Gruppe erstellt hat, kann Mitglieder ändern.');
                for (const x of this.parseMembers(input.add)) if (!GUID.test(x)) throw new UserError('„' + cut(x, 40) + '“ ist keine VRChat-User-ID.');
                const add = this.parseMembers(input.add).filter(x => !g.members.includes(x)), rm = this.parseMembers(input.remove).filter(x => x !== mine);
                const before = g.members.slice();
                g.members = g.members.filter(x => !rm.includes(x)).concat(add).slice(0, GMAX);
                if (input.name !== undefined && str(input.name).trim()) g.name = cut(str(input.name).trim(), 40);
                g.rotate = true;
                const at = Math.max(Date.now(), (g.at || 0) + 1, (g.raw || 0) + 1), gone = Object.assign({}, g.gone), back = Object.assign({}, g.back);
                for (const u of before) if (!g.members.includes(u)) gone[u] = Math.max(at, (back[u] || 0) + 1);
                for (const u of g.members) if (!before.includes(u)) back[u] = Math.max(at, (gone[u] || 0) + 1);
                Object.assign(g, { at, raw: at, gone, back });
                for (const k of Object.keys(g.peers || {})) if (!g.members.includes(k.split('|')[0])) delete g.peers[k];
                this.saveGroups(all);
                if (add.length) this.sysNote(g.id, '➕ ' + add.length + ' hinzugefügt.');
                if (rm.length) this.sysNote(g.id, '➖ ' + rm.length + ' entfernt – neue Schlüssel.');
                const missed = await this.groupTell([...new Set(before.concat(g.members))], () => { const x = this.groups()[g.id]; return x && !x.left ? this.gState(x) : null; });
                return Object.assign(await this.groupOpen(uid), missed.length ? { msg: 'Gespeichert – noch nicht allen mitgeteilt. Es wird weiter versucht, solange VRC Nexus läuft.' } : {});
            }
            case 'chat_group_leave': {
                const uid = str(input.uid).toLowerCase(), all = this.groups(), g = all[uid.slice(2)];
                if (!g) throw new UserError('Gruppe nicht gefunden.');
                // EINE Zeit für den Austritt, hier gemerkt und an die anderen: jünger als alles, was diese Gruppe über mich weiß – auch wenn
                // meine Uhr nachgeht. Gemerkt wird auch, dass ich selbst gegangen bin: eine alte Verwaltung legt die Gruppe nicht wieder an
                const at = Math.max(Date.now(), (g.at || 0) + 1, (g.selfBack || 0) + 1);
                const gl = this.get(this.key('chat_gleft'), {}); gl[g.id] = { at, back: g.selfBack || 0 };
                for (const k of Object.keys(gl).slice(0, Math.max(0, Object.keys(gl).length - 200))) delete gl[k];
                this.put(this.key('chat_gleft'), gl);
                // erst hier alles entfernen, dann mitteilen: während des Sendens kann sich der Stand ändern
                delete all[g.id]; this.saveGroups(all);
                const c = this.convs(); delete c[uid]; this.put(this.key('chat_msgs'), c);
                const notes = this.gNotes(); for (const k of Object.keys(notes)) if (k.startsWith(g.id + '|')) delete notes[k]; this.saveNotes(notes);
                // v 2: „back“ ist verlässlich (0 = keine Aufnahme bekannt, jede spätere gewinnt); ohne Kenntnis vergleichen die anderen die Uhr
                if (!g.left) await this.groupTell(g.members, Object.assign({ op: 'leave', gid: g.id, at }, g.selfBack === undefined ? {} : { v: 2, back: g.selfBack }));
                return { items: this.list(), msg: 'Gruppe verlassen.' };
            }
            // ---- 3.4 ----
            case 'chat_react': { const m = this.msgOf(input.uid, input.ref), on = !((m.reacts || {})[input.emoji] || []).includes('me'); await this.control(input.uid, { t: 'react', ref: m.id, emoji: str(input.emoji), on }); return await this.open(input.uid); }
            case 'chat_edit': { const m = this.msgOf(input.uid, input.ref); if (!m.me || m.deleted) throw new UserError('Nur eigene Nachrichten.'); const t = cut(str(input.text).replace(/\r/g, ''), 4000).trim(); if (!t) throw new UserError('Leere Nachricht.'); await this.control(input.uid, { t: 'edit', ref: m.id, text: t }); return await this.open(input.uid); }
            case 'chat_delete': {
                const m = this.msgOf(input.uid, input.ref); if (!m.me) throw new UserError('Nur eigene Nachrichten.');
                const blob = (m.voice && m.voice.b) || (m.img && m.img.b) || '';
                await this.control(input.uid, { t: 'del', ref: m.id });
                if (blob) { this.voice.cache.delete(blob); this.imgs.delete(blob); await this.call('blob_del', { id: blob }).catch(() => {}); }   // 9.9: Chiffretext sofort weg
                return await this.open(input.uid);
            }
            case 'chat_reply': {   // Antworten: zitiert einen Ausschnitt der Nachricht
                const m = this.msgOf(input.uid, input.ref);
                const sent = await this.send(input.uid, input.text, { reply: { id: m.id, text: cut(m.deleted ? '' : (m.text || (m.img ? '🖼 Bild' : m.voice ? '🎙 Sprach-Nachricht' : m.hr ? '💓 ' + m.hr + ' bpm' : '')), 140), me: !m.me } });
                return Object.assign(await this.open(input.uid), { sent: sent.id });
            }
            // ---- 9.9 Sprach-Nachrichten ----
            case 'chat_voice': { const sent = await this.voice.send(str(input.uid).toLowerCase(), files && files.file, input); return Object.assign(await this.open(input.uid), { sent: sent.id }); }
            case 'chat_voice_tx': return await this.voice.transcribe(str(input.uid).toLowerCase(), input.ref, files && files.file);
            // ---- 9.9 Personen ohne Nexus: Warten, Anfragen, Blockieren ----
            case 'chat_wait_cancel': { await this.wait.cancel(str(input.uid).toLowerCase()); return await this.open(input.uid); }
            case 'chat_wait_tick': { const r = await this.wait.tick(true); return Object.assign({ items: this.list() }, r); }
            case 'chat_requests': return { items: await this.wait.requests(true), error: this.wait.reqErr };
            case 'chat_request_answer': {
                const r = await this.wait.answer(input.from, str(input.answer), input.note);
                return { items: this.wait.reqs, msg: str(r.msg) };
            }
            case 'chat_blocks': return { items: await this.wait.blocks() };
            case 'chat_block': {
                const uid = str(input.uid).toLowerCase();
                if (!UID.test(uid)) throw new UserError('Ungültige VRChat-User-ID.');
                const on = input.on !== '0' && input.on !== false;
                return { items: await this.wait.block(uid, on), msg: on ? 'Blockiert – diese Person kann dir keine Nachrichten mehr schicken.' : 'Blockierung aufgehoben.' };
            }
            case 'chat_img': { const sent = await this.sendImage(input.uid, files && files.file, input.text); return Object.assign(await this.open(input.uid), { sent: sent.id }); }
            case 'chat_hr': {
                const h = this.app.heart && this.app.heart.status();
                if (!h || !h.active || !h.bpm) throw new UserError('Gerade kein Puls – Quelle unter Spiel & OSC → \uE02F Puls einrichten.');
                await this.send(input.uid, '', { hr: h.bpm });
                return await this.open(input.uid);
            }
            case 'chat_pin': {
                const uid = str(input.uid).toLowerCase(), m = this.msgOf(uid, input.ref), meta = this.meta(), cm = meta[uid] = meta[uid] || {};
                const had = (cm.pins || []).includes(m.id);
                cm.pins = (cm.pins || []).filter(x => x !== m.id);
                if (!had) cm.pins.unshift(m.id);
                cm.pins = cm.pins.slice(0, 10);
                this.put(this.key('chat_meta'), meta);
                return await this.open(uid);
            }
            case 'chat_fav': { const uid = str(input.uid).toLowerCase(), m = this.msgOf(uid, input.ref); let f = this.favs(); const had = f.some(x => x.conv === uid && x.id === m.id); f = f.filter(x => !(x.conv === uid && x.id === m.id)); if (!had) f.unshift({ conv: uid, id: m.id, at: Date.now() }); this.put(this.key('chat_favs'), f.slice(0, 300)); return await this.open(uid); }
            case 'chat_favs': {
                const c = this.convs(), names = {};
                try { for (const f of this.app.vrc.friendList()) names[f.id] = f.name; } catch (e) { /* egal */ }
                return { items: this.favs().map(f => { const m = (c[f.conv] || []).find(x => x.id === f.id); return m ? { conv: f.conv, name: names[f.conv] || '', msg: m } : null; }).filter(Boolean) };
            }
            case 'chat_prefs': { const p = this.prefs(); if (input.receipts !== undefined) p.receipts = input.receipts === '1' || input.receipts === true; this.put(this.key('chat_prefs'), p); return { prefs: p, msg: 'Gespeichert.' }; }
            case 'chat_devices': {
                const dev = await this.device(), mine = await this.ownDevices(), me = this.me().account.vrc_id;
                return { device: dev.id, own: this.ownNotices(), items: mine.map(d => ({ device: d.device, created: int(d.created), last_seen: int(d.last_seen), current: d.device === dev.id, st: d.device === dev.id ? 'ok' : (this.trust.pin(me, d.device) || { st: 'bad' }).st, by: (p => (p && p.how === 'cert' && p.st === 'ok' ? str(p.by) : ''))(this.trust.pin(me, d.device)) })) };
            }
            case 'chat_device_remove': {
                const dev = await this.device();
                if (str(input.device) === dev.id) throw new UserError('Dieses Gerät kann sich nicht selbst entfernen.');
                const me = this.me().account.vrc_id, id = str(input.device);
                // weitergemeldet wird nur ein Schlüssel, der nachweislich zu genau diesem Gerät gehört: erst der Pin, sonst die geprüfte Liste
                const fits = x => (x && x.ik_sig && E.deviceId(str(x.ik_sig)) === id ? str(x.ik_sig) : '');
                const ik = fits(this.trust.pin(me, id)) || fits((await this.ownDevices()).find(d => d.device === id));
                await this.call('remove', { device: id });
                if (this.trust.pin(me, id)) this.decide(me, id, false);   // meldet es sich wieder an, bekommt es trotzdem nichts
                if (ik && this.account() === me) { this.announceRemoval(id, ik, false); await this.revTick().catch(() => {}); }
                return Object.assign(await this.action('chat_devices', {}), { msg: ik ? 'Gerät entfernt – es bekommt keine Nachrichten mehr.' : 'Gerät beim Server entfernt. Die Kontakte wurden nicht benachrichtigt: Der Schlüssel dieses Geräts lässt sich nicht prüfen.' });
            }
            case 'chat_clear': { const c = this.convs(); delete c[str(input.uid).toLowerCase()]; this.put(this.key('chat_msgs'), c); return { items: this.list() }; }
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { Chat, BASE, gNewSession, ghmac, gKeys, gSign, gVerify };   // 9.5: Gruppen-Bausteine auch für 🔒-Kanäle (roomcrypt.js)
