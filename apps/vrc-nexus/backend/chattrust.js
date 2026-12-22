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
 *   - „cert“/„pair“ (Geräte-Zertifikat, Kopplung) sind vorgesehen: certified() ist die eine Stelle dafür und sagt bis dahin immer nein.
 */
const E = require('./e2ee');
const { remoteCapable } = require('./signal');
const { str, int } = require('./util');

const raw = s => Buffer.from(str(s), 'base64');
const same = (a, b) => { const x = raw(a), y = raw(b); return x.length === 32 && x.equals(y); };
const HELD_MAX = 200, HELD_DEVS = 50, HELD_MS = 30 * 86400000;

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
    /** gültiges Geräte-Zertifikat (von einem schon bestätigten Gerät derselben Person)? Kommt mit der Browser-Kopplung. */
    certified() { return false; }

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
        let fresh = 0;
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
                if (Object.entries(k).some(([u, x]) => u !== uid && ((x.dev && x.dev[id]) || (x.keys || []).some(y => same(y, d.ik_sig))))) { bad(); continue; }
                const cert = this.certified(e, d);
                p = e.dev[id] = { ik_sig: str(d.ik_sig), ik_dh: '', at: Date.now(), how: cert ? 'cert' : 'tofu', st: cert || !(own || e.verified) ? 'ok' : 'new' };
                if (own && first) p.old = 1;   // war schon da, als dieses Gerät die Liste zum ersten Mal geprüft hat
                if (p.st === 'new') fresh++;
                else if (had && !cert) e.changed = true;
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
            p.st = on ? 'ok' : 'no'; p.how = 'user'; p.at = Date.now();
            if (on) delete e.warn[dev]; else e.warn[dev] = 'no';
            if (on && !own && e.verified) { e.verified = false; e.changed = true; }   // angenommen, aber die (neue) Sicherheitsnummer ist noch nicht verglichen
        });
    }
    /** Sicherheitsnummer verglichen: gilt genau für die Geräte, die dabei angezeigt wurden – alle anderen warten wieder auf eine Entscheidung.
     *  → { got: angenommene, lost: zurückgestufte Geräte } */
    verify(uid, on, shown) {
        const k = this.all(); uid = this.uid(uid);
        if (!k[uid]) return null;
        const e = this.entry(k, uid), got = [], lost = [];
        e.verified = !!on; e.changed = false;
        if (on) for (const [id, p] of Object.entries(e.dev)) {
            if (shown.includes(id)) { if (p.st === 'new') { p.st = 'ok'; p.how = 'user'; p.at = Date.now(); delete e.warn[id]; got.push(id); } }
            else if (p.st === 'ok') { p.st = 'new'; lost.push(id); }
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
