// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
/*
 * Nexus-Privat-Chat: Vertrauensliste der Geräte – eigene Umsetzung. Entscheidet, an welche Geräte gesendet und von welchen etwas angenommen wird.
 * Ablage wie bisher in „chat_known“ je Person: { keys, verified, changed } + neu dev: { <Geräte-ID>: Pin } und warn: { <Geräte-ID>: Grund }.
 *   Pin = { ik_sig, ik_dh ('' = noch nicht bestätigt), at, how: 'tofu' | 'user' | 'cert' | 'pair', st: 'ok' | 'new' | 'no', sig, ses2, weak, err, created }
 *     st   ok = senden/annehmen · new = wartet auf Entscheidung · no = abgelehnt/entfernt
 *     sig  zuletzt gültig gebundene libsignal-Identität (Gerät kann signal-v1); weak = Person hat dem einfacheren Verfahren zugestimmt
 * Regeln:
 *   - Geräte-ID = SHA-256(ik_sig), und die Signatur des signierten Pre-Keys verbindet ik_dh mit ik_sig. Passt etwas davon nicht oder weicht es vom
 *     Pin ab, wird an dieses Gerät nie gesendet und von ihm nichts angenommen.
 *   - Neues Gerät eines nicht verifizierten Kontakts: merken + Hinweis (wie bisher). Eines verifizierten Kontakts: erst nach „Annehmen“.
 *   - Neues EIGENES Gerät: bekommt nie Kopien, bis die Person „Das bin ich“ sagt.
 *   - „cert“: ein schon bestätigtes Gerät DERSELBEN Person hat das neue unterschrieben (devcert.js) → ohne Rückfrage angenommen. Wird der
 *     Aussteller abgelehnt, warten seine Bestätigten wieder. „pair“: diese App hat den Browser selbst gekoppelt (chatpair.js).
 *     Jedes so angenommene Gerät wird einmal gemeldet (chat.onCertDevice, Merker „told“). „rev“: von der Person selbst auf einem anderen
 *     Gerät entfernt (Ereignis „devrev“, revoke()) – nimmt nur Vertrauen weg und ist kein Besitz-Anspruch. Bei Kontakten gilt die
 *     Sicherheitsnummer danach als geändert (changed, renew: „verifiziert“ wird bis zum neuen Vergleich nicht angezeigt; der Schutz vor
 *     neuen Geräten bleibt). Eine Wiederholung derselben Nachricht verhindert die Sitzung (jeder Schlüssel gilt einmal). Ihr Feld „at“ ist
 *     die Uhr des Absenders: es wird NICHT gegen eigene Entscheidungen abgewogen – eine falsch gehende Uhr ließe sonst einen echten Widerruf
 *     verfallen. Wer ein Gerät nach dem Widerruf selbst wieder annimmt und dann eine verspätete Meldung bekommt, muss es erneut annehmen.
 */
const E = require('./e2ee');
const { remoteCapable } = require('./signal');
const DevCert = require('./devcert');
const { str, int } = require('./util');

const raw = s => Buffer.from(str(s), 'base64');
const same = (a, b) => { const x = raw(a), y = raw(b); return x.length === 32 && x.equals(y); };
const HELD_MAX = 200, HELD_DEVS = 50, HELD_MS = 30 * 86400000, REV_MAX = 20, REV_SEEN_MAX = 64;

class ChatTrust {
    /** chat: get/put/key/me (verschlüsselter Speicher je Konto) */
    constructor(chat) { this.chat = chat; this.checked = new Map(); }
    all() { return this.chat.get(this.chat.key('chat_known'), {}); }
    save(k) { this.chat.put(this.chat.key('chat_known'), k); }
    uid(u) { return str(u).toLowerCase(); }
    isOwn(u) { return this.uid(u) === this.uid(this.chat.me().account.vrc_id); }
    /** Eintrag der Person; bisherige Schlüssel-Liste einmalig als Pins übernehmen (dorthin wurde schon gesendet; eigene Geräte nie) */
    entry(k, uid) {
        const e = k[uid] = k[uid] || { keys: [], verified: false, changed: false };
        if (!e.dev) {
            e.dev = {};
            if (!this.isOwn(uid)) for (const x of e.keys || []) if (raw(x).length === 32) e.dev[E.deviceId(x)] = { ik_sig: x, ik_dh: '', at: Date.now(), how: 'tofu', st: 'ok' };
        }
        e.warn = e.warn || {};
        return e;
    }
    pin(uid, dev) { const e = this.all()[this.uid(uid)]; return (e && e.dev && Object.prototype.hasOwnProperty.call(e.dev, str(dev)) && e.dev[str(dev)]) || null; }
    /** öffentlicher Signaturschlüssel, gegen den eine Signatur dieses Geräts geprüft werden darf, sonst ''. Nur bestätigte Geräte (st „ok“).
     *  listed = Schlüssel laut aktueller Server-Liste ('' = nicht mehr gelistet, z. B. ehemaliges Mitglied: der Pin gilt weiter, bis er widerrufen ist) */
    signer(uid, dev, listed) {
        const p = this.pin(uid, dev);
        if (!p || p.st !== 'ok' || E.deviceId(p.ik_sig) !== str(dev) || (listed && !same(listed, p.ik_sig))) return '';
        return p.ik_sig;
    }
    /** einen Pin ändern */
    patch(uid, dev, fn) { if (!/^[0-9a-f]{16}$/.test(str(dev))) return null; const k = this.all(), e = this.entry(k, this.uid(uid)), p = e.dev[str(dev)]; if (!p) return null; fn(p, e); this.save(k); return p; }
    /** gültiges Geräte-Zertifikat von einem schon bestätigten Gerät derselben Person (e = ihr Eintrag)? → Aussteller-ID oder '' */
    certified(e, d, uid) {
        const c = d.cert;
        if (!c || typeof c.by !== 'string' || c.by === str(d.device)) return '';
        let issuer = Object.prototype.hasOwnProperty.call(e.dev, c.by) ? e.dev[c.by] : null;
        if (this.isOwn(uid)) {   // dieses Gerät selbst steht nicht in seiner eigenen Liste
            const self = this.chat.get(this.chat.key('chat_dev'), null);
            if (self && self.idSig && E.deviceId(self.idSig.pub) === c.by) issuer = { ik_sig: self.idSig.pub, st: 'ok' };
        }
        return issuer && issuer.st === 'ok' && DevCert.verify(uid, issuer.ik_sig, d, c) ? c.by : '';
    }

    /** Signatur des signierten Pre-Keys (Ergebnis kurz gemerkt – die Liste wird bei offenem Chat alle paar Sekunden geholt) */
    bound(d) {
        const id = [d.ik_sig, d.ik_dh, d.spk.pub, d.spk.sig].join('|');
        if (!this.checked.has(id)) { if (this.checked.size > 500) this.checked.clear(); this.checked.set(id, E.verifySpk(d)); }
        return this.checked.get(id);
    }
    /** Geräteliste vom Server prüfen und Pins fortschreiben. → Geräte, an die gesendet werden darf */
    assess(uid, devs) {
        uid = this.uid(uid);
        const k = this.all(), before = JSON.stringify(k), first = !(k[uid] && k[uid].dev), e = this.entry(k, uid), own = this.isOwn(uid), had = Object.keys(e.dev).length > 0, ok = [], warn = {};
        let fresh = 0, added = 0;
        const upgraded = [], told = [];
        const tell = (id, p) => { if (!p.told) { p.told = 1; told.push({ id, by: p.by }); } };
        for (const d of devs) {
            const id = str(d.device);
            const bad = () => { warn[id] = 'bad'; };
            if (!/^[0-9a-f]{16}$/.test(id) || raw(d.ik_sig).length !== 32 || E.deviceId(d.ik_sig) !== id) { warn[id.slice(0, 16) || '?'] = 'bad'; continue; }
            const bound = d.spk ? this.bound(d) : null;
            if (bound === false) { bad(); continue; }
            let p = e.dev[id];
            if (p && (!same(p.ik_sig, d.ik_sig) || (p.ik_dh && !same(p.ik_dh, d.ik_dh)))) { bad(); continue; }
            if (!p) {
                // ein Gerät gehört immer zu genau einem Konto
                if (Object.entries(k).some(([u, x]) => u !== uid && ((x.dev && x.dev[id] && x.dev[id].how !== 'rev') || (x.keys || []).some(y => same(y, d.ik_sig))))) { bad(); continue; }
                const cert = bound ? this.certified(e, d, uid) : '';
                p = e.dev[id] = { ik_sig: str(d.ik_sig), ik_dh: '', at: Date.now(), how: cert ? 'cert' : 'tofu', st: cert || !(own || e.verified) ? 'ok' : 'new' };
                if (cert) { p.by = cert; if (own || had) tell(id, p); }
                if (own && first) p.old = 1;   // war schon da, als dieses Gerät die Liste zum ersten Mal geprüft hat
                if (p.st === 'new') fresh++;
                else { added++; if (had && !cert) e.changed = true; }
            } else if (bound && p.st === 'new' && p.how === 'tofu') {   // das Zertifikat kam erst jetzt (oder sein Aussteller ist erst jetzt bestätigt)
                const by = this.certified(e, d, uid);
                if (by) { Object.assign(p, { st: 'ok', how: 'cert', by }); delete p.old; upgraded.push(id); tell(id, p); }
            }
            if (bound) p.ik_dh = str(d.ik_dh);
            if (remoteCapable(d)) { p.sig = str(d.sig_ik); if (this.chat.signalOn()) delete p.weak; }
            p.ses2 = Array.isArray(d.protos) && d.protos.includes('nexus-ses2');
            p.created = int(d.created);
            if (p.st === 'ok') { ok.push(d); if (p.err) warn[id] = p.err; }
            else warn[id] = p.st;
        }
        e.keys = devs.map(d => str(d.ik_sig)).filter(x => raw(x).length === 32).sort();
        e.warn = warn;
        if (JSON.stringify(k) !== before) this.save(k);
        if (own && fresh && this.chat.onOwnDevice) this.chat.onOwnDevice(first);
        if (upgraded.length && this.chat.onCertified) this.chat.onCertified(uid, upgraded);
        if (added && this.chat.onNewDevice) this.chat.onNewDevice(uid);
        if (told.length && this.chat.onCertDevice) this.chat.onCertDevice(uid, told);
        return ok;
    }
    /** Hinweis aus dem Senden: 'down' (signal-v1 fehlt plötzlich), 'bad' (Paket passt nicht), 'nokey' (kein Paket) – '' = wieder in Ordnung */
    mark(uid, dev, why) {
        const k = this.all(), e = this.entry(k, this.uid(uid)), p = e.dev[dev] || {}, keep = why === 'down' ? '' : why;
        if ((e.warn[dev] || '') === why && (p.err || '') === keep) return;
        if (why) e.warn[dev] = why; else delete e.warn[dev];
        if (keep) p.err = keep; else delete p.err;
        this.save(k);
    }
    /** offene Hinweise für die Oberfläche */
    notices(uid) {
        uid = this.uid(uid);
        const e = this.all()[uid];
        if (!e || !e.dev) return [];
        const warn = Object.assign({}, e.warn);
        // Gerät steht nicht mehr in der Liste, hat aber noch zurückgehaltene Nachrichten → weiter zur Entscheidung anbieten
        for (const id of Object.keys(this.held())) { const [u, d] = id.split('|'); if (u === uid && !warn[d] && (e.dev[d] || {}).st === 'new') warn[d] = 'new'; }
        return Object.entries(warn).map(([device, why]) => { const p = e.dev[device] || {}; return Object.assign({ device, why: this.isOwn(uid) && why === 'no' ? 'back' : why, created: int(p.created) }, p.old && why === 'new' ? { old: true } : {}); });
    }
    /** Hinweise, die eine Entscheidung oder Aufmerksamkeit brauchen (abgelehnte Geräte von Kontakten nicht) */
    open(uid) { return this.notices(uid).filter(x => x.why !== 'no'); }

    // ---------- Entscheidungen der Person ----------
    /** on: annehmen („Annehmen“, „Das bin ich“), sonst ablehnen; weak: dem einfacheren Verfahren zustimmen */
    decide(uid, dev, on, weak) {
        const own = this.isOwn(uid);
        return this.patch(uid, dev, (p, e) => {
            if (weak) { p.weak = 1; delete e.warn[dev]; return; }
            p.st = on ? 'ok' : 'no'; p.how = 'user'; p.at = Date.now(); delete p.by;
            if (!on) this.distrust(e, str(dev));
            if (on) delete e.warn[dev]; else e.warn[dev] = 'no';
            if (on && !own && e.verified) { e.verified = false; e.changed = true; }   // angenommen, aber die (neue) Sicherheitsnummer ist noch nicht verglichen
        });
    }
    /** „devrev“: ein bestätigtes Gerät DERSELBEN Person (from) meldet entfernte Geräte (keys = ihre ik_sig). Wie assets/js/gchat-trust.js:
     *  abgelehnt gewinnt immer, nie eine Freigabe, nie dieses Gerät selbst; auch nie gesehene werden gemerkt (begrenzt).
     *  → IDs der bisher bekannten Geräte, die dadurch entfernt wurden (nie gesehene ändern nichts Sichtbares und stehen nicht darin) */
    revoke(uid, keys, from) {
        uid = this.uid(uid);
        const k = this.all(), e = this.entry(k, uid), sender = Object.prototype.hasOwnProperty.call(e.dev, str(from)) ? e.dev[str(from)] : null;
        if (!sender || sender.st !== 'ok') return [];
        const me = this.chat.get(this.chat.key('chat_dev'), null), self = me && me.idSig ? E.deviceId(me.idSig.pub) : '';   // nie dieses Gerät
        const gone = [];
        let changed = false, unseen = Object.values(e.dev).filter(p => p.how === 'rev' && !p.ik_dh).length;
        for (const key of (Array.isArray(keys) ? keys : []).slice(0, REV_MAX)) {
            if (typeof key !== 'string' || raw(key).length !== 32 || raw(key).toString('base64') !== key) continue;
            const id = E.deviceId(key), p = Object.prototype.hasOwnProperty.call(e.dev, id) ? e.dev[id] : null;
            if (id === self || (p && p.st === 'no') || (!p && unseen >= REV_SEEN_MAX)) continue;
            if (!p) unseen++; else gone.push(id);
            e.dev[id] = Object.assign(p || { ik_sig: key, ik_dh: '' }, { st: 'no', how: 'rev', at: Date.now() });
            delete e.warn[id];
            this.distrust(e, id);
            this.take(uid, id);   // Zurückgehaltenes dieses Geräts wird verworfen
            changed = true;
        }
        if (gone.length && !this.isOwn(uid)) { e.changed = true; e.renew = true; }
        if (changed) this.save(k);
        return gone;
    }
    /** was ein abgelehntes Gerät bestätigt hat, wartet wieder auf eine Entscheidung (auch weiter in der Kette) */
    distrust(e, id) {
        for (const [k, q] of Object.entries(e.dev)) if (q.how === 'cert' && q.by === id && q.st === 'ok') { q.st = 'new'; q.how = 'user'; e.warn[k] = 'new'; this.distrust(e, k); }
    }
    /** eben gekoppelter eigener Browser (Zahl eingetippt): bestätigt */
    paired(uid, dev, ikSig, ikDh) {
        const k = this.all(), e = this.entry(k, this.uid(uid)), had = e.dev[dev];
        e.dev[dev] = { ik_sig: ikSig, ik_dh: ikDh, at: Date.now(), how: 'pair', st: 'ok', ses2: had ? had.ses2 : true, created: had ? had.created : 0 };
        delete e.warn[dev];
        this.save(k);
    }
    /** Sicherheitsnummer verglichen: gilt genau für die Geräte, die dabei angezeigt wurden – alle anderen warten wieder auf eine Entscheidung.
     *  → { got: angenommene, lost: zurückgestufte Geräte } */
    verify(uid, on, shown) {
        const k = this.all(); uid = this.uid(uid);
        if (!k[uid]) return null;
        const e = this.entry(k, uid), got = [], lost = [];
        e.verified = !!on; e.changed = false; delete e.renew;
        if (on) for (const [id, p] of Object.entries(e.dev)) {
            if (shown.includes(id)) { if (p.st === 'new') { p.st = 'ok'; p.how = 'user'; p.at = Date.now(); delete e.warn[id]; got.push(id); } }
            else if (p.st === 'ok') { p.st = 'new'; p.how = 'user'; p.at = Date.now(); delete p.by; e.warn[id] = 'new'; lost.push(id); }   // 'user': auch kein Zertifikat hebt das auf
        }
        this.save(k);
        return { got, lost };
    }

    /** Hinweis auf geänderte Schlüssel ausblenden (am Vertrauen ändert sich nichts) */
    seen(uid) { const k = this.all(), e = k[this.uid(uid)]; if (e && e.changed) { e.changed = false; this.save(k); } }

    // ---------- Zurückgehaltenes von noch nicht bestätigten Geräten (bleibt verschlüsselt auf diesem Gerät) ----------
    held() { return this.chat.get(this.chat.key('chat_held'), {}); }
    hold(uid, dev, m, p) {
        const h = this.held(), id = this.uid(uid) + '|' + dev, l = h[id] = h[id] || [];
        l.push({ m: { id: m.id, from: m.from, from_dev: m.from_dev, at: m.at }, p, t: Date.now() });
        if (l.length > HELD_MAX) l.splice(0, l.length - HELD_MAX);
        // aufräumen: 30 Tage ohne Entscheidung (länger hält auch der Briefkasten nichts), höchstens HELD_DEVS Geräte
        for (const [k, v] of Object.entries(h)) { h[k] = v.filter(x => Date.now() - (x.t || 0) < HELD_MS); if (!h[k].length) delete h[k]; }
        for (const k of Object.keys(h).filter(x => x !== id).slice(0, Math.max(0, Object.keys(h).length - HELD_DEVS))) delete h[k];
        this.chat.put(this.chat.key('chat_held'), h);
    }
    heldCount(uid) { const u = this.uid(uid) + '|'; return Object.entries(this.held()).reduce((n, [k, l]) => n + (k.startsWith(u) ? l.length : 0), 0); }
    take(uid, dev) { const h = this.held(), id = this.uid(uid) + '|' + dev, l = h[id] || []; delete h[id]; this.chat.put(this.chat.key('chat_held'), h); return l; }
}

module.exports = { ChatTrust, same };
