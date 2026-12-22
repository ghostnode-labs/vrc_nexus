// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
/*
 * Nexus-Privat-Chat: Sitzungs-Ablage für nexus-v1 – mehrere Sitzungen je Gerätepaar („nexus-ses2“), eigene Umsetzung.
 * Beginnen beide Seiten gleichzeitig, entstehen zwei Sitzungen. Beide bleiben gültig, bis klar ist, welche weiterläuft – keine Nachricht geht verloren.
 * Am Nachrichtenformat und an der Verschlüsselung (e2ee.js) ändert sich nichts.
 *   - Schlüssel einer Sitzung ist der flüchtige Schlüssel ek aus dem Pre-Key-Kopf; höchstens MAX je Gerätepaar.
 *   - Empfang: bekannter ek → diese Sitzung; ohne Kopf → erst die mit passendem h.dh, dann die übrigen (e2ee.decrypt arbeitet auf einer Kopie).
 *   - Senden (pick): zuletzt bestätigte Sitzung; hat die Gegenseite danach neu begonnen, die neue; haben beide unbeantwortet begonnen, bei zwei
 *     nexus-ses2-Geräten der kleinere ek, sonst die eigene (ältere Apps haben ihre dann schon durch unsere ersetzt).
 *   - Merkliste: jeder angenommene ek gilt genau einmal, solange der zugehörige signierte Pre-Key auf dem Gerät liegt.
 * Ablage: „chat_sess“ behält das bisherige Format (die gerade benutzte Sitzung), weitere liegen in „chat_sess_x“.
 * Zusatzfelder je Sitzung: own (selbst begonnen), ek, rx (Zähler: zuletzt bestätigt, 0 = nie), born (Zähler: entstanden).
 */
const crypto = require('crypto');
const E = require('./e2ee');

const MAX = 4, MAX_EKS = 5000;
const raw = s => Buffer.from(String(s || ''), 'base64');
/** einheitliche Schreibweise eines X25519-Schlüssels (das oberste Bit zählt bei X25519 nicht) – '' = ungültig */
function canon(ek) { const b = Buffer.from(raw(ek)); if (b.length !== 32) return ''; b[31] &= 0x7f; return b.toString('base64'); }
const ekTag = ek => crypto.createHash('sha256').update(raw(canon(ek))).digest('base64');

class Sessions {
    /** main/extra/eks = gespeicherter Stand; spks = Nummern der vorhandenen signierten Pre-Keys dieses Geräts */
    constructor(main, extra, eks) {
        this.m = {}; this.eks = Object.assign({}, eks);
        const first = !eks;   // erster Start mit dieser Ablage: die laufenden Sitzungen der Gegenseite gelten als angenommen
        for (const [sk, st] of Object.entries(main || {})) if (st && st.v) this.m[sk] = [Sessions.norm(st)];
        for (const [sk, l] of Object.entries(extra || {})) for (const st of Array.isArray(l) ? l : []) if (st && st.v) (this.m[sk] = this.m[sk] || []).push(Sessions.norm(st));
        if (first) for (const l of Object.values(this.m)) for (const s of l) if (!s.own && s.ek) this.remember(s.ek, 0);
    }
    /** bisheriges Format ergänzen; own bleibt „null“, wenn unbekannt ist, wer begonnen hat (dann werden die Schlüssel wie bei fremden geprüft) */
    static norm(st) {
        if (st.born !== undefined) return st;
        const own = st.preEk ? false : st.pre ? true : null;
        return Object.assign(st, { own, ek: canon(st.preEk || (st.pre && st.pre.ek) || ''), rx: st.pre ? 0 : 1, born: 0 });
    }
    list(sk) { return this.m[sk] || []; }
    has(sk) { return this.list(sk).length > 0; }
    seq(sk) { return 1 + this.list(sk).reduce((n, s) => Math.max(n, s.rx, s.born), 0); }
    byEk(sk, ek) { const c = canon(ek); return c ? this.list(sk).find(s => s.own === false && s.ek === c) || null : null; }

    // ---------- Merkliste ----------
    seen(ek) { return !canon(ek) || this.eks[ekTag(ek)] !== undefined; }
    remember(ek, spk) { this.eks[ekTag(ek)] = [Math.floor(Date.now() / 1000), spk]; }
    /** Einträge fallen erst weg, wenn der signierte Pre-Key dazu gelöscht ist (vorher könnte die Nachricht noch einmal angenommen werden) */
    prune(dev) {
        const have = new Set([dev.spk.id].concat(Object.keys(dev.oldSpk || {}).map(Number)));
        for (const [k, v] of Object.entries(this.eks)) {
            if (v[1] === 0) v[1] = dev.spk.id;   // vor dieser Ablage angenommen: Nummer unbekannt → an den neuesten binden
            if (!have.has(v[1])) delete this.eks[k];
        }
        const ks = Object.keys(this.eks);
        if (ks.length > MAX_EKS) for (const k of ks.sort((a, b) => this.eks[a][0] - this.eks[b][0]).slice(0, ks.length - MAX_EKS)) delete this.eks[k];
    }

    // ---------- Sitzungen ----------
    /** neue Sitzung aufnehmen; prefer = ab sofort zum Senden benutzen (Neuaufbau) */
    add(sk, st, { own, ek, prefer }) {
        const n = this.seq(sk), l = this.m[sk] = this.list(sk);
        Object.assign(st, { own: !!own, ek: canon(ek), rx: prefer ? n : 0, born: n });
        if (!own) st.preEk = String(ek);   // Feld der bisherigen Ablage
        l.push(st);
        while (l.length > MAX) {
            const keep = this.pick(sk, false), old = l.filter(s => s !== st && s !== keep).reduce((m, s) => (!m || Math.max(s.rx, s.born) < Math.max(m.rx, m.born) ? s : m), null);
            l.splice(l.indexOf(old), 1);
        }
        return st;
    }
    replace(sk, was, st) { const l = this.list(sk), i = l.indexOf(was); if (i >= 0) l[i] = st; }
    drop(sk, st) { const l = this.list(sk).filter(s => s !== st); if (l.length) this.m[sk] = l; else delete this.m[sk]; }
    prefer(sk, st) { if (this.list(sk).includes(st)) st.rx = this.seq(sk); }
    /** Sitzung zum Senden wählen (null = keine) */
    pick(sk, ses2) {
        const l = this.list(sk), top = (a, f) => a.reduce((m, s) => (!m || f(s) > f(m) ? s : m), null);
        const est = top(l.filter(s => s.rx), s => s.rx), theirs = top(l.filter(s => s.own === false && !s.rx), s => s.born);
        if (est) return theirs && theirs.born > est.rx ? theirs : est;
        const mine = top(l.filter(s => s.own !== false), s => s.born);
        if (!mine || !theirs) return mine || theirs;
        return ses2 && Buffer.compare(raw(theirs.ek), raw(mine.ek)) < 0 ? theirs : mine;
    }
    /** Nachricht ohne Pre-Key-Kopf öffnen → { was, st, text }; gespeichert wird erst mit replace() */
    open(sk, env) {
        const dh = String((env.h || {}).dh), fits = s => s.dhr === dh || Object.keys(s.skipped || {}).some(k => k.startsWith(dh + ':'));
        const l = this.list(sk).slice().sort((a, b) => (fits(b) - fits(a)) || (Math.max(b.rx, b.born) - Math.max(a.rx, a.born)));
        const used = l.some(s => s.dhr === dh && (env.h || {}).n < s.nr);   // schon gelesen (Wiederholung) – kein Grund, neu aufzubauen
        let err = null;
        for (const was of l) { try { const r = E.decrypt(was, env); r.st.rx = this.seq(sk); return { was, st: r.st, text: r.text }; } catch (e) { err = err || e; } }
        throw Object.assign(err || new Error('Keine Sitzung.'), { heal: !used });
    }
    /** → { main, extra } zum Speichern */
    dump() {
        const main = {}, extra = {};
        for (const [sk, l] of Object.entries(this.m)) {
            if (!l.length) continue;
            const p = this.pick(sk, false);
            main[sk] = p;
            if (l.length > 1) extra[sk] = l.filter(s => s !== p);
        }
        return { main, extra };
    }
}

module.exports = { Sessions, canon, MAX };
