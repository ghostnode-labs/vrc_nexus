'use strict';
/*
 * 9.9 Nachrichten an VRChat-Nutzer ohne Nexus („Abruf nach Registrierung“) – App-Teil, eigene Umsetzung.
 * Entscheidung (Datenschutz/E2E, Variante 2 aus der Roadmap): Ohne Gerät der Gegenseite gibt es keinen Schlüssel – also verlässt der
 * Inhalt dieses Gerät NICHT. Die Nachricht bleibt lokal (verschlüsselte Einstellungen wie der Verlauf) in einer Warteschlange; der Server
 * (nexuschat.php a=wait_*, inc/modules/chatwait.php) kennt nur „ich warte auf <VRChat-ID>“.
 *   - Zugestellt wird erst, wenn die Person ein Nexus-Konto über GhostNode verbunden (VRChat-Besitz nachgewiesen), den Chat eingerichtet und
 *     die Anfrage angenommen hat – dann geht jede Nachricht ganz normal Ende-zu-Ende raus (X3DH/Double Ratchet bzw. signal-v1).
 *   - Ablehnen/Blockieren verrät der Server nicht: der Eintrag bleibt „wartet“, bis er nach 30 Tagen abläuft → hier „nicht zugestellt“.
 *   - Nur Text (keine Bilder/Sprach-Nachrichten: deren Chiffretext würde vor der Zustellung ablaufen), höchstens 20 je Person.
 *   - Kein Kontakt über VRChat selbst – es wird nie eine VRChat-Nachricht gesendet.
 * Empfänger-Seite: Anfragen (annehmen / ablehnen / blockieren / melden) und eine Blockliste, die auch für normale Nachrichten gilt.
 */
const { str, cut, UserError } = require('./util');

const TTL = 30 * 86400000;
const MAX_Q = 20;
const TICK_MS = 60000;
const REQ_MS = 120000;
const SETTLE_MS = 8000;   // so lange wartet Löschen/Bearbeiten höchstens auf eine laufende Zustellung

class ChatWait {
    constructor(chat) { this.chat = chat; this.lastTick = 0; this.lastReq = 0; this.reqs = []; this.reqErr = ''; this.ticking = null; this.settleMs = SETTLE_MS; }
    q() { return this.chat.get(this.chat.key('chat_waitq'), {}); }
    saveQ(v) { this.chat.put(this.chat.key('chat_waitq'), v); }
    has(uid, id) { const e = this.q()[uid]; return !!(e && e.msgs.some(m => m.id === id)); }
    info(uid) { const e = this.q()[uid]; return e ? { since: e.since, expires: e.expires, count: e.msgs.length } : null; }

    /** Nachricht für eine Person ohne Chat-Gerät zurückhalten. Liefert 'ready', wenn sie inzwischen doch ein Gerät hat (dann normal senden). */
    async queue(uid, msg) {
        if (msg.img || msg.voice || msg.hr || msg.t !== 'msg') throw new UserError('An Personen ohne Nexus gehen nur Textnachrichten – Bilder und Sprach-Nachrichten erst, wenn sie den Chat nutzt.');
        const all = this.q(), e = all[uid];
        if (e && e.msgs.length >= MAX_Q) throw new UserError('Höchstens ' + MAX_Q + ' wartende Nachrichten je Person.');
        const dev = await this.chat.device();
        const r = await this.chat.call('wait_put', { device: dev.id, to: uid });
        if (r.ready) return 'ready';
        const now = Date.now();
        const entry = e || { since: now, expires: Math.min(now + TTL, (Number(r.expires) || 0) * 1000 || now + TTL), msgs: [], tried: {} };
        if (!entry.tried) entry.tried = Object.fromEntries(entry.msgs.map(m => [m.id, 1]));   // älterer Eintrag: vorhandene gelten als versucht
        entry.msgs.push(Object.assign({}, msg));
        all[uid] = entry; this.saveQ(all);
        return 'queued';
    }
    /** Bearbeiten/Löschen einer noch wartenden Nachricht – nur lokal (der Server hat ja nichts) */
    local(uid, p) {
        const all = this.q(), e = all[uid];
        if (!e) return false;
        const i = e.msgs.findIndex(m => m.id === str(p.ref));
        // ein wartendes Zitat der gelöschten Nachricht geht ohne ihren Text
        let quoted = false;
        if (p.t === 'del') for (const m of e.msgs) if (m.reply && m.reply.id === str(p.ref) && m.reply.text) { m.reply = Object.assign({}, m.reply, { text: '' }); quoted = true; }
        if (i < 0) { if (quoted) this.saveQ(all); return false; }
        if (p.t === 'edit') e.msgs[i].text = cut(str(p.text), 4000);
        else if (p.t === 'del') e.msgs.splice(i, 1);
        if (!e.msgs.length) { delete all[uid]; this.chat.call('wait_cancel', { to: uid }).catch(() => {}); }
        this.saveQ(all);
        return true;
    }
    /** wurde die Zustellung dieser wartenden Nachricht schon versucht? Einträge ohne Merker (ältere Version) gelten als versucht */
    tried(uid, id) { const e = this.q()[uid]; return !!e && e.msgs.some(m => m.id === id) && (!e.tried || !!e.tried[id]); }
    /** Merker dauerhaft am Warteschlangen-Eintrag (nie in der gesendeten Nachricht) */
    mark(uid, id, on) {
        const all = this.q(), e = all[uid];
        if (!e || !e.tried) return;
        if (on) e.tried[id] = 1; else delete e.tried[id];
        this.saveQ(all);
    }
    /** auf eine laufende Zustellung warten, höchstens settleMs → false: sie läuft noch */
    async settle(run) {
        let timer;
        const late = new Promise(r => { timer = setTimeout(() => r(false), this.settleMs); });
        try { return await Promise.race([run.then(() => true, () => true), late]); }
        finally { clearTimeout(timer); }
    }
    /** Alle wartenden Nachrichten an uid als „nicht zugestellt“ markieren und die Warteschlange leeren */
    fail(uid, why) {
        const all = this.q(), e = all[uid];
        if (!e) return;
        const ids = new Set(e.msgs.map(m => m.id));
        delete all[uid]; this.saveQ(all);
        this.chat.patchConv(uid, l => { for (const m of l) if (ids.has(m.id)) { delete m.wait; m.waitFail = why || 'expired'; } });
    }
    /** zurückziehen (Absender) */
    async cancel(uid) {
        if (!this.q()[uid]) throw new UserError('Hier wartet nichts.');
        this.fail(uid, 'cancel');
        await this.chat.call('wait_cancel', { to: uid }).catch(() => {});
    }
    /** Stand abfragen und Bereites Ende-zu-Ende zustellen (höchstens 1×/Minute, außer force) */
    async tick(force) {
        const all = this.q();
        if (!Object.keys(all).length) return { sent: 0 };
        if (!force && Date.now() - this.lastTick < TICK_MS) return { sent: 0 };
        if (this.ticking) return this.ticking;
        this.lastTick = Date.now();
        this.ticking = (async () => {
            let sent = 0;
            const st = await this.chat.call('wait_status', {});
            const srv = {};
            for (const x of (st.items || [])) srv[str(x.to).toLowerCase()] = str(x.state);
            for (const uid of Object.keys(all)) {
                const e = all[uid];
                if (Date.now() > e.expires || !srv[uid]) { this.fail(uid, 'expired'); continue; }   // abgelaufen (oder Verknüpfung verfallen)
                if (srv[uid] !== 'ready') continue;
                // angenommen + Gerät da → jetzt E2E, in der ursprünglichen Reihenfolge
                for (const id of e.msgs.map(m => m.id)) {
                    const m = ((this.q()[uid] || {}).msgs || []).find(x => x.id === id);   // heutiger Stand: inzwischen gelöscht oder bearbeitet?
                    if (!m) continue;
                    const before = this.tried(uid, id);
                    this.mark(uid, id, true);   // VOR dem Senden: auch eine verlorene Antwort kann „angekommen“ heißen
                    try { await this.chat.sendPayload(uid, m, { wait: true }); }   // nur an Geräte des annehmenden GhostNode-Kontos
                    catch (err) {
                        if (err && (err.code === 'NODEV' || err.code === 'TRUST')) { if (!before) this.mark(uid, id, false); break; }   // sicher nicht gesendet; TRUST: wartet weiter, Hinweis steht im Chat
                        throw err;
                    }
                    const cur = this.q();
                    if (cur[uid]) { cur[uid].msgs = cur[uid].msgs.filter(x => x.id !== m.id); if (!cur[uid].msgs.length) delete cur[uid]; this.saveQ(cur); }
                    this.chat.patchConv(uid, l => { const x = l.find(y => y.id === m.id); if (x) delete x.wait; });
                    sent++;
                }
                if (!this.q()[uid]) await this.chat.call('wait_done', { to: uid }).catch(() => {});
            }
            return { sent };
        })().finally(() => { this.ticking = null; });
        return this.ticking;
    }
    // ---------- Empfänger: Anfragen ----------
    async requests(force) {
        if (!force && Date.now() - this.lastReq < REQ_MS) return this.reqs;
        this.lastReq = Date.now();
        try { this.reqs = (await this.chat.call('wait_inbox', {})).items || []; this.reqErr = ''; }
        catch (e) { this.reqs = []; this.reqErr = e.message; }
        return this.reqs;
    }
    async answer(from, answer, note) {
        from = str(from).toLowerCase();
        if (!['accept', 'decline', 'block', 'report'].includes(str(answer))) throw new UserError('Unbekannte Antwort.');
        if (answer === 'accept') await this.chat.device(true);   // Chat-Gerät neu veröffentlichen: der Server bindet es an das GhostNode-Konto dieses Tokens (nur solche Geräte bekommen Warte-Nachrichten)
        const r = await this.chat.call('wait_answer', { from, answer, note: cut(str(note), 300) });
        this.reqs = this.reqs.filter(x => x.from !== from);
        return r;
    }
    async blocks() { return (await this.chat.call('blocks', {})).items || []; }
    async block(uid, on) { return (await this.chat.call('block', { uid: str(uid).toLowerCase(), on: !!on })).items || []; }
}

module.exports = { ChatWait, TTL, MAX_Q };
