'use strict';
/*
 * 9.0: ⏳ Instanz-Warteschlange – tritt (per Selbst-Einladung) bei, sobald in einer vollen Instanz ein Platz frei wird.
 *   • genau EINE Warteschlange gleichzeitig; Abfrage nur alle 30–300 s (Standard 45 s), bei Fehlern/429 exponentielles Zurückfahren
 *   • endet von selbst: Platz frei (Einladung gesendet), Zeitlimit (Standard 60 min), Instanz weg/geschlossen, du bist schon dort, Abmeldung, zu viele Fehler
 *   • Uhr, Zeitgeber und API-Aufruf sind einsetzbar (Tests ohne Netzwerk)
 */
const { str, UserError, VrcAuthError } = require('./util');

const MIN_S = 30, MAX_S = 300, DEF_S = 45;
const MIN_MIN = 5, MAX_MIN = 240, DEF_MIN = 60;
const BACKOFF_CAP_S = 600, MAX_ERRORS = 8;
/** wrld_<uuid>:<Instanz> – gleiche Prüfung wie die Selbst-Einladung in app.js */
const isLoc = l => /^wrld_[0-9a-f-]{36}:[\w~()\-.:]+$/i.test(str(l));
const clamp = (v, a, b, d) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.max(a, Math.min(b, Math.round(n))) : d; };
const REASONS = {
    free: 'Platz frei – Einladung an dich gesendet.', timeout: 'Zeitlimit erreicht – Warteschlange beendet.', cancelled: 'Warteschlange abgebrochen.',
    inside: 'Du bist schon in dieser Instanz.', gone: 'Die Instanz gibt es nicht mehr.', auth: 'Nicht bei VRChat angemeldet.', errors: 'Zu viele Fehler – Warteschlange beendet.',
};

class InstQueue {
    /** @param o { api(method, path) → Promise<json>, myLocation() → string, worldInfo(worldId) → Promise<{name, thumb}>, notify(title, body, sound),
     *             now() → ms, setTimer(fn, ms) → handle, clearTimer(handle) } */
    constructor(o) {
        this.api = o.api; this.myLocation = o.myLocation || (() => ''); this.worldInfo = o.worldInfo || (async () => null); this.notify = o.notify || (() => {});
        this.now = o.now || Date.now; this.setTimer = o.setTimer || ((f, ms) => { const t = setTimeout(f, ms); if (t.unref) t.unref(); return t; }); this.clearTimer = o.clearTimer || clearTimeout;
        this.q = null; this.last = null; this.timer = null; this.busy = false;
    }
    active() { return !!this.q; }
    async start(input) {
        input = input || {};
        const location = str(input.location).trim();
        if (!isLoc(location)) throw new UserError('Ungültige Instanz – erwartet wird wrld_…:Instanz.');
        if (this.q) throw new UserError('Es läuft schon eine Warteschlange – bitte erst abbrechen.');
        if (str(this.myLocation()) === location) throw new UserError(REASONS.inside);
        const interval = clamp(input.interval, MIN_S, MAX_S, DEF_S), maxMin = clamp(input.max_min, MIN_MIN, MAX_MIN, DEF_MIN);
        const t = this.now();
        const q = this.q = { location, world_id: location.split(':')[0], interval, max_min: maxMin, sound: input.sound === true || ['1', 'true', 'on'].includes(str(input.sound)), started: t, next_at: t, checks: 0, errors: 0,
            users: null, capacity: null, status: 'waiting', info: null, note: '' };
        this.last = null;
        try { q.info = await this.worldInfo(q.world_id); } catch (e) { if (e instanceof VrcAuthError) { if (this.q === q) this.q = null; throw e; } }
        if (this.q !== q) return this.state();   // währenddessen abgebrochen
        this.schedule(0);
        return this.state();
    }
    stop(reason = 'cancelled') {
        if (!this.q) return false;
        this.clearTimer(this.timer); this.timer = null;
        this.last = Object.assign({}, this.q, { status: reason === 'free' ? 'done' : reason === 'cancelled' ? 'stopped' : 'ended', reason, msg: REASONS[reason] || '', ended: this.now() });
        this.q = null;
        return true;
    }
    schedule(sec) {
        this.clearTimer(this.timer);
        this.q.next_at = this.now() + sec * 1000;
        const q = this.q;
        this.timer = this.setTimer(() => { if (this.q === q) this.tick().catch(() => {}); }, sec * 1000);
    }
    /** eine Abfrage (öffentlich für Tests) */
    async tick() {
        const q = this.q;
        if (!q || this.busy) return;
        this.busy = true;
        let delay = q.interval;
        try {
            if (this.now() - q.started >= q.max_min * 60000) return this.stop('timeout');
            if (str(this.myLocation()) === q.location) return this.stop('inside');
            let i = null;
            q.checks++;
            try { i = await this.api('GET', '/instances/' + q.location); }
            catch (e) {
                if (this.q !== q) return;
                if (e instanceof VrcAuthError || e.status === 401) return this.stop('auth');
                if (e.status === 404 || /^Nicht gefunden/.test(str(e.message))) return this.stop('gone');
                q.errors++; q.note = str(e.message).slice(0, 160);
                if (q.errors >= MAX_ERRORS) return this.stop('errors');
                const rate = e.status === 429 || /Zu viele Anfragen/.test(str(e.message));
                delay = Math.min(BACKOFF_CAP_S, q.interval * Math.pow(2, q.errors - (rate ? 0 : 1)));
                return;
            }
            if (this.q !== q) return;
            q.errors = 0; q.note = '';
            if (!i || typeof i !== 'object' || i.closedAt) return this.stop('gone');
            const users = [i.n_users, i.userCount].map(v => (typeof v === 'number' ? v : (typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN))).find(Number.isFinite);
            const cap = Number(i.capacity);
            q.users = Number.isFinite(users) ? users : null; q.capacity = Number.isFinite(cap) && cap > 0 ? cap : null;
            if (q.users === null || q.capacity === null || q.users >= q.capacity || i.full === true) return;   // unbekannt → als „nicht frei“ behandeln
            try { await this.api('POST', '/invite/myself/to/' + q.location); }
            catch (e) {
                if (this.q !== q) return;
                if (e instanceof VrcAuthError) return this.stop('auth');
                q.errors++; q.note = str(e.message).slice(0, 160);
                if (q.errors >= MAX_ERRORS) return this.stop('errors');
                delay = Math.min(BACKOFF_CAP_S, q.interval * Math.pow(2, q.errors - 1));
                return;
            }
            if (this.q !== q) return;
            const info = q.info, sound = q.sound;
            this.stop('free');
            try { this.notify('⏳ Platz frei!', (info && info.name ? info.name + ': ' : '') + 'Die Einladung an dich ist unterwegs – im Spiel annehmen.', sound); } catch (e) { /* egal */ }
        } finally {
            this.busy = false;
            if (this.q === q) this.schedule(delay);
        }
    }
    state() {
        const t = this.now();
        if (this.q) {
            const q = this.q;
            return { active: true, status: q.status, location: q.location, world_id: q.world_id, world: q.info && q.info.name || '', thumb: q.info && q.info.thumb || '', users: q.users, capacity: q.capacity,
                interval: q.interval, max_min: q.max_min, sound: q.sound, checks: q.checks, errors: q.errors, note: q.note, elapsed: Math.floor((t - q.started) / 1000),
                next_in: Math.max(0, Math.ceil((q.next_at - t) / 1000)), left: Math.max(0, Math.floor((q.max_min * 60000 - (t - q.started)) / 1000)) };
        }
        const l = this.last;
        return { active: false, status: l ? l.status : 'idle', reason: l ? l.reason : '', msg: l ? l.msg : '', location: l ? l.location : '', world: l && l.info && l.info.name || '', sound: !!(l && l.sound), checks: l ? l.checks : 0, ended: l ? l.ended : 0,
            defaults: { interval: DEF_S, max_min: DEF_MIN, min_interval: MIN_S, max_interval: MAX_S, min_max_min: MIN_MIN, max_max_min: MAX_MIN } };
    }
    async action(act, input) {
        switch (act) {
            case 'iq_start': { const s = await this.start(input); return Object.assign({ msg: 'In der Warteschlange – ich prüfe regelmäßig und lade dich ein, sobald ein Platz frei ist.' }, s); }
            case 'iq_stop': { const was = this.stop('cancelled'); return Object.assign({ msg: was ? REASONS.cancelled : 'Es läuft keine Warteschlange.' }, this.state()); }
            case 'iq_state': return this.state();
        }
        throw new UserError('Unbekannte Aktion.');
    }
}
module.exports = { InstQueue, isLoc, MIN_S, MAX_S, DEF_S, MIN_MIN, MAX_MIN, DEF_MIN };
