'use strict';
/*
 * 9.2 Push ohne Google (Android): Die App hält selbst eine WebSocket-Verbindung zum eigenen Dienst GhostNode Live
 * (apps/nexus-live, /live/ws) – als reine Empfangs-Verbindung ({"t":"hello","scope":"push"}). Kein Firebase/FCM.
 * Live schickt nur die ART ({"t":"notify","kind"}), nie Inhalte; den Text macht die App aus einer festen Liste.
 * Regeln: nie 18+ (Arten mit nsfw/toy/adult… werden verworfen, für sie gibt es keinen Text), im Privat-Modus/nach Panik keine
 * Anzeige, Nicht-stören/„Nie melden“/„Benachrichtigungen aus“ über tools.alert. Nur mit verbundenem Nexus-Konto und Schalter
 * „notify.push“. Läuft nur, solange Android die App laufen lässt (docs/update-9.2-android.md).
 */
const { str } = require('./util');

const RELAY = () => (process.env.NEXUS_RELAY_BASE || require('./servers').nexus()).replace(/\/+$/, '');
const ADULT = /nsfw|toy|adult|lewd|18/;
// Art → Text (deutsche Originale, übersetzt über renderer/i18n) und was sofort abgeholt wird
const KINDS = {
    chat: { text: '💬 Neue Nachricht im Nexus-Chat', fetch: 'chat' },
    call: { text: '', fetch: 'chat' },            // Klingeln meldet voice.js selbst, sobald der Chat abgeholt ist
    community: { text: '🫂 Neues in der Community' },
    club: { text: '🏠 Neues in deinem Club' },
    event: { text: '📅 Neues Event' },
};
const MIN_BACKOFF = 5000, MAX_BACKOFF = 10 * 60000, SAME_KIND = 30000;

class LivePush {
    constructor(app, opts = {}) {
        this.app = app;
        this.ws = null; this.ok = false; this.tok = ''; this.retryAt = 0; this.backoff = MIN_BACKOFF;
        this.error = ''; this.last = null; this.shownAt = {}; this.count = 0;
        if (opts.timers !== false) { this.timer = setInterval(() => this.tick(), 15000); if (this.timer.unref) this.timer.unref(); }
    }
    enabledSetting() { try { return this.app.settings.get('notify.push') !== false; } catch (e) { return true; } }
    /** Token, wenn Push gerade laufen soll – sonst '' */
    wanted() {
        if (process.env.NEXUS_NO_LIVE || typeof WebSocket !== 'function' || !this.enabledSetting()) return '';
        const acc = this.app.account ? this.app.account.current() : null;
        return acc && /^[0-9a-f]{64}$/.test(str(acc.token)) ? acc.token : '';
    }
    tick() {
        const tok = this.wanted();
        if (!tok || (this.ws && this.tok !== tok)) { if (this.ws) this.close(); if (!tok) return; }
        if (this.ws || Date.now() < this.retryAt) return;
        let ws;
        try { ws = new WebSocket(RELAY().replace(/^http/, 'ws') + '/live/ws'); } catch (e) { this.retryLater(String(e.message || e)); return; }
        this.ws = ws; this.tok = tok;
        ws.onopen = () => { try { ws.send(JSON.stringify({ t: 'hello', token: tok, scope: 'push' })); } catch (e) { /* zu */ } };
        ws.onmessage = ev => {
            let m; try { m = JSON.parse(String(ev.data)); } catch (e) { return; }
            if (m.t === 'ready') { this.ok = true; this.backoff = MIN_BACKOFF; this.error = ''; return; }
            if (m.t === 'notify') { this.onNotify(str(m.kind)); return; }
            if (m.t === 'error') this.error = str(m.error).slice(0, 200);
        };
        const gone = () => { if (this.ws !== ws) return; this.ws = null; this.ok = false; this.retryLater(this.error); };
        ws.onclose = gone; ws.onerror = gone;
    }
    retryLater(err) { if (err) this.error = err; this.retryAt = Date.now() + this.backoff; this.backoff = Math.min(this.backoff * 2, MAX_BACKOFF); }
    close() { const ws = this.ws; this.ws = null; this.ok = false; if (ws) { try { ws.close(); } catch (e) { /* egal */ } } }
    stop() { clearInterval(this.timer); this.close(); }
    /** eine Meldung von Live: nur die Art – Text kommt aus KINDS */
    onNotify(kind) {
        if (!/^[a-z_]{1,30}$/.test(kind) || ADULT.test(kind)) return false;
        this.last = { kind, at: Date.now() };
        const k = KINDS[kind];
        if (k && k.fetch === 'chat' && this.app.chat) this.app.chat.poll().catch(() => {});
        if (!k || !k.text) return false;
        const n = this.app.nsfw;
        if (n && (n.private || (typeof n.panicActive === 'function' && n.panicActive()))) return false;   // Privat-Modus / Panik: nichts anzeigen
        if (Date.now() - (this.shownAt[kind] || 0) < SAME_KIND) return false;
        this.shownAt[kind] = Date.now();
        this.count++;
        const t = this.app.tools;
        if (t && typeof t.alert === 'function') t.alert(k.text, '');
        return true;
    }
    status() { return { enabled: this.enabledSetting(), account: !!(this.app.account && this.app.account.current()), connected: this.ok, error: this.error, last: this.last, shown: this.count }; }
}

module.exports = { LivePush, KINDS, ADULT };
