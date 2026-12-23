'use strict';
/*
 * 9.0: Welt-Automatik
 *  1) „Avatar je Welt“: Regeln Welt-ID → Avatar-ID (optional „beim Verlassen zurück zum vorherigen Avatar“).
 *     Gleiche Idee wie „Szene je Welt“ in obs.js: beim Betreten einer Welt (Spiel-Log-Ereignis world_join) wird der Avatar
 *     über PUT /avatars/{id}/select gewechselt. Schutzregeln (die Panik gewinnt immer):
 *       - nie bei aktiver Panik / im Privat-Modus,
 *       - nie auf einen 18+-Avatar, wenn NSFW gesperrt oder der Privat-Modus an ist (oder die Prüfung scheitert),
 *       - nichts, wenn der Avatar schon getragen wird,
 *       - höchstens ein automatischer Wechsel alle 20 Sekunden (zu schnelles Welten-Hüpfen: der letzte Wunsch wird gemerkt und nach der Sperre nachgeholt, wenn man noch in der Welt ist).
 *  2) „Merkliste“ für Welten mit Hinweis bei Updates: baut auf den Sammlungen (collections.js) auf – eine gemerkte Welt ist ein
 *     Sammlungs-Eintrag mit Markierung „watch“. Alle 6 Stunden (und 2 Minuten nach dem Start) wird jede gemerkte Welt
 *     nacheinander (mit Pause) abgefragt; ändert sich updated_at/version, gibt es eine Meldung und ein Kennzeichen „aktualisiert“,
 *     bis die Welt als gesehen markiert wird.
 * Alle Abhängigkeiten (API, Uhr, Pause) sind einsetzbar, damit die Tests ohne Netz und ohne echte Zeit laufen.
 */
const U = require('./util');
const { str, int, cut, arr, UserError, VrcAuthError } = U;
const { isAdult } = require('./nsfwcol');

const MIN_GAP_MS = 20000;            // zwischen zwei automatischen Wechseln
const CHECK_EVERY_MS = 6 * 3600e3;   // Merkliste prüfen
const FIRST_CHECK_MS = 120e3;        // nach dem Start
const REQ_GAP_MS = 2500;             // zwischen zwei Anfragen (mind. 2 s)
const MAX_RULES = 100, MAX_WATCH = 200;
const WID = /^wrld_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AID = /^avtr_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEF = { on: false, rules: [] };

class WorldAuto {
    /** @param opts { now(): ms, sleep(ms), call(method, path): Promise } – alles optional (Tests) */
    constructor(app, opts = {}) {
        this.app = app;
        this.clock = opts.now || (() => Date.now());
        this.sleep = opts.sleep || U.sleep;
        this.later = opts.later || ((fn, ms) => { const h = setTimeout(fn, ms); if (h.unref) h.unref(); return h; });
        this.unlater = opts.unlater || (h => clearTimeout(h));
        this.pending = '';            // Welt, deren Wechsel wegen der Sperre noch aussteht
        this.pendingTimer = null;
        this.callApi = opts.call || ((m, p, q, b) => { const acc = this.app.vrc.account(); if (!acc) throw new VrcAuthError('Kein VRChat-Konto verbunden.'); return this.app.vrc.call(acc, m, p, q, b); });
        this.lastSwitch = 0;          // ms der letzten automatischen Umschaltung
        this.restore = '';            // Avatar vor dem ersten automatischen Wechsel (für „zurück“)
        this.current = '';            // zuletzt von uns gewählter Avatar
        this.adultMemo = new Map();   // Avatar-ID → 18+?
        this.last = { at: 0, msg: '' };
        this.running = false;
    }

    // ---------- Einstellungen ----------
    cfg() { try { const c = Object.assign({}, DEF, JSON.parse(this.app.db.setting('worldauto_cfg', '{}')) || {}); c.rules = arr(c.rules); return c; } catch (e) { return Object.assign({}, DEF, { rules: [] }); } }
    save(c) { this.app.db.setSetting('worldauto_cfg', JSON.stringify(c)); return c; }
    setOn(on) { const c = this.cfg(); c.on = on === true || on === '1' || on === 1; return this.save(c); }
    setRule(input) {
        const world = str(input.world).trim().toLowerCase(), avatar = str(input.avatar).trim().toLowerCase();
        if (!WID.test(world)) throw new UserError('Ungültige Welt-Kennung.');
        if (!AID.test(avatar)) throw new UserError('Ungültige Avatar-Kennung.');
        const c = this.cfg(), old = c.rules.find(r => r.world === world);
        if (!old && c.rules.length >= MAX_RULES) throw new UserError('Zu viele Regeln.');
        const r = { world, avatar, wname: cut(str(input.wname || (old && old.wname)), 100), aname: cut(str(input.aname || (old && old.aname)), 100),
            back: input.back === undefined ? !!(old && old.back) : input.back === true || input.back === '1' || input.back === 1 };
        c.rules = c.rules.filter(x => x.world !== world).concat([r]);
        this.save(c);
        return r;
    }
    removeRule(world) { const c = this.cfg(); world = str(world).toLowerCase(); c.rules = c.rules.filter(r => r.world !== world); this.save(c); }

    // ---------- Sicherheit ----------
    /** Panik aktiv? Dann wird nichts automatisch gewechselt. */
    blocked() {
        const n = this.app.nsfw;
        if (!n) return '';
        if (typeof n.panicActive === 'function' ? n.panicActive() : n.private) return 'Panik/Privat-Modus aktiv';
        return '';
    }
    nsfwOk() { const n = this.app.nsfw; try { return !!(n && n.access().unlocked && !n.private); } catch (e) { return false; } }
    async isAdultAvatar(id) {
        if (this.adultMemo.has(id)) return this.adultMemo.get(id);
        const d = await this.callApi('GET', '/avatars/' + encodeURIComponent(id));
        const a = isAdult(d && d.tags);
        this.adultMemo.set(id, a);
        return a;
    }
    wearing() {
        let id = '';
        try { id = str(this.app.game && this.app.game.osc && this.app.game.osc.avatarId); } catch (e) { /* egal */ }
        if (!id) { try { const acc = this.app.vrc.account(); id = str(acc && acc.me && acc.me.currentAvatar); } catch (e) { /* egal */ } }
        return id.toLowerCase();
    }

    // ---------- Avatar je Welt ----------
    /** Spiel-Log-Ereignis (wie Obs.onGameEvent). Gibt ein Ergebnis zurück (für Tests), Fehler werden nie nach außen geworfen. */
    onGameEvent(e) {
        if (!e || e.kind !== 'world_join') return Promise.resolve('');
        if (this.app.p4EyeForWorld) this.app.p4EyeForWorld(str(e.world_id));   // 9.9.4: gespeicherte Größe dieser Welt
        return this.onWorld(str(e.world_id)).catch(err => { this.last = { at: this.clock(), msg: '\uE01E ' + (err && err.message) }; return 'fehler'; });
    }
    clearPending() { this.pending = ''; if (this.pendingTimer) { this.unlater(this.pendingTimer); this.pendingTimer = null; } }
    inWorld(id) {
        try { const w = this.app.game && this.app.game.state; const cur = str(w && w.worldId).toLowerCase(); return !cur || cur === id; } catch (e) { return true; }
    }
    /** Wechsel merken und nach Ablauf der Sperre nachholen (nur der neueste Wunsch; Panik/18+-Prüfungen laufen dann erneut) */
    defer(worldId, wait) {
        this.clearPending();
        this.pending = worldId;
        this.pendingTimer = this.later(() => {
            this.pendingTimer = null;
            const w = this.pending; this.pending = '';
            if (!w || !this.inWorld(w)) return;
            this.onWorld(w).catch(err => { this.last = { at: this.clock(), msg: '\uE01E ' + (err && err.message) }; });
        }, Math.max(1000, wait) + 200);
    }
    async onWorld(worldId) {
        this.clearPending();   // jeder neue Weltbeitritt ersetzt einen noch ausstehenden Wunsch
        const c = this.cfg();
        if (!c.on) return 'aus';
        worldId = worldId.toLowerCase();
        const rule = c.rules.find(r => r.world === worldId);
        let target = '', isBack = false;
        if (rule) target = rule.avatar;
        else if (this.restore) { target = this.restore; isBack = true; }   // Welt ohne Regel: ggf. zurück zum vorherigen Avatar
        if (!target) return 'keine Regel';
        const why = this.blocked();
        if (why) return this.note('blockiert', why);
        if (this.wearing() === target) { if (isBack) this.restore = ''; return this.note('schon getragen'); }
        const t = this.clock();
        if (this.lastSwitch && t - this.lastSwitch < MIN_GAP_MS) { this.defer(worldId, MIN_GAP_MS - (t - this.lastSwitch)); return this.note('zu schnell'); }
        // 18+-Schutz: auch beim Zurückschalten prüfen (der gemerkte Avatar kann 18+ sein); scheitert die Prüfung, wird nicht gewechselt
        let adult;
        try { adult = await this.isAdultAvatar(target); } catch (err) { if (err instanceof VrcAuthError) throw err; return this.note('Prüfung fehlgeschlagen', err.message); }
        if (adult && !this.nsfwOk()) return this.note('18+ gesperrt');
        const why2 = this.blocked();   // die Panik kann während der Prüfung gekommen sein
        if (why2) return this.note('blockiert', why2);
        const before = this.wearing();
        await this.callApi('PUT', '/avatars/' + encodeURIComponent(target) + '/select');
        this.lastSwitch = this.clock();
        this.current = target;
        try { const acc = this.app.vrc.account(); if (acc && acc.me) acc.me.currentAvatar = target; } catch (e2) { /* egal */ }
        if (isBack) this.restore = '';
        else if (rule.back && !this.restore && before && before !== target) this.restore = before;
        return this.note(isBack ? 'zurück' : 'gewechselt', target);
    }
    note(what, extra) { this.last = { at: this.clock(), msg: what + (extra ? ': ' + extra : '') }; return what; }

    // ---------- Merkliste (Sammlung + watch) ----------
    watched() { return this.app.coll.all().filter(x => x.kind === 'world' && x.watch); }
    async watch(id, on) {
        id = str(id).trim().toLowerCase();
        if (!WID.test(id)) throw new UserError('Ungültige Welt-Kennung.');
        const coll = this.app.coll;
        if (!on) {
            const l = coll.all(), it = l.find(x => x.id === id);
            if (it) { it.watch = false; it.wnew = false; coll.write(l); }
            return { watch: false };
        }
        if (this.watched().length >= MAX_WATCH && !this.watched().some(x => x.id === id)) throw new UserError('Die Merkliste ist voll.');
        const d = await this.callApi('GET', '/worlds/' + encodeURIComponent(id));
        const item = await coll.add(id, '', undefined, d);
        const l = coll.all(), it = l.find(x => x.id === item.id);
        Object.assign(it, { watch: true, wnew: false, wupd: str(d.updated_at), wver: int(d.version), wchk: Math.floor(this.clock() / 1000), adult: isAdult(d.tags) });
        coll.write(l);
        return { watch: true, item: it };
    }
    seen(id) { const l = this.app.coll.all(), it = l.find(x => x.id === str(id).toLowerCase()); if (it) { it.wnew = false; this.app.coll.write(l); } }
    /** Eine gemerkte Welt prüfen; true = geändert */
    async checkOne(id) {
        const d = await this.callApi('GET', '/worlds/' + encodeURIComponent(id));
        const l = this.app.coll.all(), it = l.find(x => x.id === id);
        if (!it) return false;
        const upd = str(d.updated_at), ver = int(d.version);
        const changed = (upd && it.wupd && upd !== it.wupd) || (ver && it.wver && ver > int(it.wver));
        it.wchk = Math.floor(this.clock() / 1000);
        if (!it.wupd && upd) it.wupd = upd;
        if (!it.wver && ver) it.wver = ver;
        if (changed) {
            it.wupd = upd || it.wupd; it.wver = ver || it.wver; it.wnew = true; it.name = str(d.name) || it.name; it.thumb = str(d.thumbnailImageUrl) || it.thumb; it.adult = isAdult(d.tags);
            this.app.coll.write(l);
            this.notify(it);
            return true;
        }
        this.app.coll.write(l);
        return false;
    }
    notify(it) {
        if (it.adult && !this.nsfwOk()) return;   // 18+-Welt: Name nie in eine Meldung, solange NSFW gesperrt/Privat-Modus
        try { this.app.tools.alert('🌐 Welt aktualisiert', str(it.name) || it.id, '', { loc: it.id }); } catch (e) { /* egal */ }
    }
    /** Alle gemerkten Welten nacheinander prüfen (niedrige Rate: Pause zwischen den Anfragen) */
    async checkAll() {
        if (this.running) return { n: 0, changed: 0 };
        this.running = true;
        let n = 0, changed = 0;
        try {
            const ids = this.watched().map(x => x.id);
            for (const id of ids) {
                if (n > 0) await this.sleep(REQ_GAP_MS);
                try { if (await this.checkOne(id)) changed++; } catch (e) { if (e instanceof VrcAuthError) break; if (e && /429|zu viele|rate/i.test(str(e.message))) break; }
                n++;
            }
        } finally { this.running = false; }
        return { n, changed };
    }
    start() {
        if (this.timer || this.first) return;
        const run = () => { if (this.app.vrc.account && !this.app.vrc.account()) return; this.checkAll().catch(() => {}); };
        this.first = setTimeout(run, FIRST_CHECK_MS); if (this.first.unref) this.first.unref();
        this.timer = setInterval(run, CHECK_EVERY_MS); if (this.timer.unref) this.timer.unref();
    }
    stop() { this.clearPending(); clearTimeout(this.first); clearInterval(this.timer); this.first = this.timer = null; }

    // ---------- Oberfläche ----------
    state() {
        const w = this.app.game && this.app.game.state;
        return { cfg: this.cfg(), last: this.last, blocked: this.blocked(), wearing: this.wearing(),
            world: w && w.worldId ? { id: str(w.worldId), name: str(w.worldName) } : null,
            watch: this.watched().map(x => ({ id: x.id, name: x.name, author: x.author, thumb: x.thumb, wnew: !!x.wnew, wupd: x.wupd || '', wchk: x.wchk || 0, adult: !!x.adult })),
            new_count: this.watched().filter(x => x.wnew).length };
    }
    async action(act, input) {
        switch (act) {
            case 'wauto_get': return this.state();
            case 'wauto_on': this.setOn(input.on); return Object.assign(this.state(), { msg: 'Gespeichert.' });
            case 'wauto_rule': this.setRule(input); return Object.assign(this.state(), { msg: 'Regel gespeichert.' });
            case 'wauto_rule_del': this.removeRule(input.world); return Object.assign(this.state(), { msg: 'Regel entfernt.' });
            case 'wauto_watch': { const r = await this.watch(input.id, input.on === '1' || input.on === true); return Object.assign(this.state(), { msg: r.watch ? 'Auf der Merkliste.' : 'Von der Merkliste entfernt.' }); }
            case 'wauto_seen': this.seen(input.id); return this.state();
            case 'wauto_check': { const r = await this.checkAll(); return Object.assign(this.state(), { msg: r.changed ? r.changed + ' Welt(en) aktualisiert.' : 'Keine Änderungen.' }); }
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { WorldAuto, MIN_GAP_MS, CHECK_EVERY_MS, REQ_GAP_MS };
