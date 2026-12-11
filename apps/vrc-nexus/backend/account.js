'use strict';
/*
 * Nexus-Konto (GhostNode, nexusacct.php): ein zentrales Konto an der VRChat-User-ID – ohne eigenes Passwort.
 *   Verbinden (Besitzerin 2026-12-11) NUR über das GhostNode-Konto: die App meldet sich mit GhostNode an (gnaccount.js, OAuth + PKCE,
 *   Token gno_…) und ruft POST nexusacct.php?act=link_gn (Authorization: Bearer gno_…, {vrc_id, device}) → Geräte-Token. Die Webseite
 *   nimmt die VRChat-ID nur aus dem VRChat-Konto, das mit dem GhostNode-Konto verbunden ist (ein GhostNode-Konto je VRChat-Konto);
 *   die mitgeschickte ID dient nur zum Abgleich. Die frühere Prüfung per Code in der VRChat-Bio gibt es nicht mehr.
 *   Das VRChat-Passwort wird nie gespeichert.
 *   9.4 „Verified 18+“ wird NUR auf dem eigenen GhostNode-Profil bestätigt (Webseite prüft serverseitig) – die App meldet kein Alter mehr,
 *   sie liest den Stand nur vom Server und verweist zum Bestätigen auf <Webseite>/me.php#age.
 *   NSFW: standardmäßig aus, nur mit gültiger Freigabe einschaltbar, jederzeit ausschaltbar.
 * Online-Dienst = opt-in: ohne Verbinden passiert nichts.
 */
const { str, int, now, UserError } = require('./util');

const BASE = () => (process.env.NEXUS_ACCT_BASE || process.env.NEXUS_RELAY_BASE || require('./servers').nexus()).replace(/\/+$/, '');
const REFRESH = 3 * 3600 * 1000;
const MOBILE_HINT = 'Auf dem Handy geht „Mit GhostNode verbinden“ noch nicht (die GhostNode-Anmeldung braucht den PC). Verbinde das Nexus-Konto in VRC Nexus am PC – oder nutze Nexus Web im Browser.';

class Account {
    constructor(app, crypt) {
        this.app = app; this.crypt = crypt;
        this.error = ''; this.at = 0; this.busy = null;
    }
    // ---------- Speicher (Token verschlüsselt) ----------
    load() {
        const raw = this.app.db.setting('nexus_acct', '');
        // 5.1.1: nicht bei jedem Aufruf neu entschlüsseln (Spielzeug-Schleife fragt 4×/s); Kopie zurückgeben, damit niemand den Zwischenspeicher verändert
        if (!this.memo || this.memo.raw !== raw) { let j = '{}'; try { j = this.crypt.decrypt(raw) || '{}'; JSON.parse(j); } catch (e) { j = '{}'; } this.memo = { raw, j }; }
        try { return JSON.parse(this.memo.j) || {}; } catch (e) { return {}; }
    }
    store(o) { this.app.db.setSetting('nexus_acct', o && o.token ? this.crypt.encrypt(JSON.stringify(o)) : ''); if (this.app.nsfw) this.app.nsfw.accessMemo = null; }
    myId() { const a = this.app.vrc.account(); return a ? str(a.vrc_id).toLowerCase() : ''; }
    /** gespeichertes Konto – nur wenn es zum angemeldeten VRChat-Konto gehört */
    current() { const o = this.load(); return o.token && o.account && o.account.vrc_id === this.myId() ? o : null; }
    /** Freigabe-Stand (zwischengespeichert vom Server; läuft lokal mit age_until ab) */
    age() {
        const o = this.current(), a = o ? o.account : null;
        const verified = !!(a && a.verified18 && int(a.age_until) > now());
        return { connected: !!a, verified, nsfw_on: verified && !!a.nsfw_on, age_until: a ? int(a.age_until) : 0, age_status: a ? str(a.age_status) : '', name: a ? str(a.name) : '' };
    }

    /** bearer: GhostNode-Zugangs-Token (nur für act=link_gn) – geht als Authorization-Kopf, nie in den Body */
    async call(a, body, token, retry = 1, bearer = '') {
        let r;
        const headers = { 'Content-Type': 'application/json' };
        if (bearer) headers.Authorization = 'Bearer ' + bearer;
        const opt = { method: 'POST', headers, body: JSON.stringify(Object.assign(token ? { token } : {}, body || {})), signal: AbortSignal.timeout(15000) };
        if (bearer) opt.redirect = 'error';   // GhostNode-Token nie an eine Weiterleitung mitgeben
        try { r = await fetch(BASE() + '/nexusacct.php?' + (/^link_/.test(a) ? 'act=' + a + '&a=' : 'a=') + a, opt); }
        catch (e) { throw new UserError('GhostNode-Webseite nicht erreichbar.'); }
        const d = await require('./servers').readJson(r, 'nexusacct.php');
        // 8.0.18: kurzer Aussetzer der Webseite (z. B. gerade aktualisiert) → einmal nach 1,5 s wiederholen
        if (d._nonjson && retry > 0 && (r.status >= 500 || r.status === 0 || r.status === 200)) { await new Promise(res => setTimeout(res, 1500)); return this.call(a, body, token, retry - 1, bearer); }
        if (r.status === 401 && token) this.expired();
        if (!r.ok || d.error) { const e = new UserError(str(d.error) || 'Fehler ' + r.status + '.'); e.info = d; e.status = r.status; throw e; }
        return d;
    }
    save(account) {
        const o = this.current();
        if (!o) return;
        o.account = account; o.at = Date.now();
        this.store(o);
        if (this.app.nsfw) this.app.nsfw.accessMemo = null;   // 8.3.3: Freischaltung sofort neu bewerten (sonst blieb der 🔞-Reiter nach dem Wiedereinschalten bis zu 1 s – also beim Neuzeichnen – versteckt)
        this.notifyAccess();
    }
    /** NSFW-Bereich neu bewerten (z. B. Freigabe entzogen → Spielzeuge stoppen) */
    /** 3.7.1: Zugang ungültig (auf der Webseite abgemeldet, Gerät entfernt) → hier automatisch abmelden und Grund merken */
    expired() {
        if (!this.load().token) return;
        this.store(null);
        this.app.db.setSetting('nexus_logout_reason', 'expired');
        this.notifyAccess();
    }
    notifyAccess() {
        const nsfw = this.app.nsfw;
        if (nsfw && !nsfw.access().unlocked) {
            if (this.app.toys && this.app.toys.stopAll) Promise.resolve().then(() => this.app.toys.stopAll()).catch(() => {});
        }
        if (this.app.voice2) this.app.voice2.onNsfwChange();   // Voice 2.0: 18+-Sprachkanäle sofort verlassen/ausblenden
    }
    /** Stand vom Server holen (beim Start und alle 6 h) */
    async refresh(force) {
        const o = this.current();
        if (!o) return null;
        if (!force && Date.now() - this.at < REFRESH) return o.account;
        if (this.busy) return this.busy;
        this.busy = (async () => {
            const before = this.age().verified;
            try {
                const d = await this.call('me', {}, o.token);   // 9.4: 18+ nur vom Server (bestätigt auf dem GhostNode-Profil)
                this.save(d.account); this.devices = d.devices || this.devices || []; this.error = '';
                if (this.app.nsfwhub && d.account) this.app.nsfwhub.fromWeb(d.account);   // 9.4: Ein-Klick-Privat von der Webseite / einem anderen Gerät
                if (before && !d.account.verified18) this.warnLost(d.account);
            }
            catch (e) { this.error = e.message; }
            finally { this.at = Date.now(); this.busy = null; }
            const c = this.current(); return c ? c.account : null;
        })();
        return this.busy;
    }
    /** nur bei Problemen melden: Freigabe ist weg */
    warnLost(a) {
        const title = '🔞 „Verified 18+“ ist abgelaufen', body = 'GhostNode meldet für dein Konto keine bestätigte Altersprüfung (18+) mehr (' + (str(a.age_status) || 'unbekannt') + '). NSFW ist gesperrt – auf deinem GhostNode-Profil neu bestätigen.';
        this.lost = { at: Date.now(), title, body };
        const t = this.app.tools;
        if (t) { t.log.unshift({ ts: now(), title, body }); t.log = t.log.slice(0, 50); if (t.host && t.host.notify) t.host.notify(title, body, false); }
    }
    start() {
        this.refresh(true).catch(() => {});
        this.timer = setInterval(() => this.refresh().catch(() => {}), 15 * 60000);
        if (this.timer.unref) this.timer.unref();
    }
    stop() { clearInterval(this.timer); }

    // ---------- Verbinden über das GhostNode-Konto (Besitzerin 2026-12-11: einziger Weg, keine Bio-Prüfung mehr) ----------
    deviceName(device) { return str(device) || (process.platform === 'win32' ? 'Windows-PC' : this.app.mobile ? 'Handy' : 'Gerät'); }
    /** GhostNode-Konto der App (gemeinsam mit Plugins/Sprachräumen) – auf dem Handy gibt es die Browser-Anmeldung (noch) nicht */
    gn() { try { return this.app.plugins && typeof this.app.plugins.gn === 'function' ? this.app.plugins.gn() : null; } catch (e) { return null; } }
    gnStatus() {
        const g = this.gn();
        if (!g) return { available: false, connected: false, name: '' };
        let s = {}; try { s = g.status() || {}; } catch (e) { s = {}; }
        return { available: true, connected: !!s.connected, name: str(s.user && (s.user.name || s.user.username)), busy: !!s.busy };
    }
    /**
     * „Mit GhostNode verbinden“: nicht bei GhostNode angemeldet → erst die Anmeldung im Browser starten, danach automatisch verbinden.
     * Ist das gespeicherte GhostNode-Token abgelaufen/widerrufen, einmal neu anmelden und noch einmal versuchen.
     */
    async connectGn(device) {
        const id = this.myId();
        if (!id) throw new UserError('Erst bei VRChat anmelden.');
        const g = this.gn();
        if (!g) throw new UserError(MOBILE_HINT);
        // Das GhostNode-Token geht nur an denselben Server, der es ausgestellt hat (Herkunft vergleichen)
        const origin = u => { try { return new URL(String(u)).origin; } catch (e) { return ''; } };
        const gnBase = typeof g.base === 'function' ? g.base() : '';
        if (!origin(gnBase) || origin(gnBase) !== origin(BASE())) throw new UserError('GhostNode-Konto und Nexus-Konto zeigen auf verschiedene Server (' + (origin(gnBase) || '?') + ' / ' + (origin(BASE()) || '?') + ') – so lässt sich nicht verbinden. Bitte die Server-Einstellungen prüfen.');
        for (let round = 0; round < 2; round++) {
            if (!g.token()) await g.login({ admin: false });   // für das Verbinden reicht das Recht „Lesen“
            const t = g.token();
            if (!t) throw new UserError('GhostNode-Anmeldung nicht abgeschlossen – bitte erneut versuchen.');
            let d;
            try { d = await this.call('link_gn', { vrc_id: id, device: this.deviceName(device) }, '', 1, t); }
            catch (e) {
                const info = (e && e.info) || {};
                if (info.gn_login && round === 0) { try { g.saveToken(null, null); } catch (x) { /* egal */ } continue; }   // Token ungültig → neu anmelden
                throw e;
            }
            if (!/^[0-9a-f]{64}$/.test(str(d.token)) || !d.account || str(d.account.vrc_id).toLowerCase() !== id) throw new UserError('GhostNode hat kein gültiges Konto-Token geliefert.');
            this.store({ token: d.token, account: d.account, at: Date.now() });
            this.app.db.setSetting('nexus_logout_reason', '');
            this.at = Date.now(); this.error = '';
            this.notifyAccess();
            return { account: d.account, msg: '🪪 Nexus-Konto über GhostNode verbunden.' };
        }
        throw new UserError('GhostNode-Anmeldung ungültig – bitte erneut versuchen.');
    }
    /** 9.4 Ein-Klick-Privat: Konto-Schalter „privat“ auf der Webseite (blendet dort 18+ aus; andere Geräte übernehmen ihn) */
    async setPrivate(on) {
        const o = this.current();
        if (!o) return null;
        const d = await this.call('private', { on: !!on }, o.token);
        if (d.account) this.save(d.account);
        return d.account || null;
    }
    /** 9.4: 18+ nur auf dem GhostNode-Profil bestätigen */
    agePage() { return BASE() + '/me.php#age'; }

    /** Ist die andere Person Verified 18+ mit NSFW an? (Server-Abfrage, 5 min zwischengespeichert) */
    async peer(uid) {
        uid = str(uid).toLowerCase();
        this.peers = this.peers || new Map();
        const c = this.peers.get(uid);
        if (c && Date.now() - c.at < 300000) return c.ok;
        const o = this.current();
        if (!o) throw new UserError('Erst das Nexus-Konto verbinden.');
        const d = await this.call('peer', { uid }, o.token);
        this.peers.set(uid, { ok: !!d.nsfw, at: Date.now() });
        return !!d.nsfw;
    }
    status() {
        const o = this.current();
        return { connected: !!o, expired: !o && this.app.db.setting('nexus_logout_reason', '') === 'expired', account: o ? o.account : null, age: this.age(), age_page: this.agePage(), devices: this.devices || [], error: this.error, lost: this.lost || null, server: BASE(),
            gn: this.gnStatus(), link_url: BASE() + '/nexus.php' };
    }
    async action(act, input) {
        const o = () => { const c = this.current(); if (!c) throw new UserError('Erst das Nexus-Konto verbinden.'); return c; };
        switch (act) {
            case 'acct_get': if (input.refresh === '1') await this.refresh(true); return this.status();
            case 'acct_connect': case 'acct_gn_connect': {   // acct_connect = alter Name, gleicher (einziger) Weg
                const r = await this.connectGn(input.device); return Object.assign(this.status(), r);
            }
            case 'acct_nsfw': {
                const on = input.on === '1' || input.on === true;
                const d = await this.call('nsfw', { on }, o().token);
                this.save(d.account);
                // 8.3.3: Wer NSFW bewusst wieder einschaltet, will den 🔞-Bereich sehen – den Privat-Modus einer vorherigen Panik beenden
                let extra = '';
                const n = this.app.nsfw;
                if (on && n && n.private) { if (this.app.nsfwsafe) this.app.nsfwsafe.setPrivate(false); else n.private = false; if (!n.private) extra = ' Privat-Modus der Panik beendet.'; }
                return Object.assign(this.status(), { msg: (on ? '🔞 NSFW eingeschaltet.' : 'NSFW ausgeschaltet.') + extra });
            }
            case 'acct_recheck': {   // 9.4: nur den Stand vom Server neu holen – bestätigt wird auf dem GhostNode-Profil
                const before = this.age().verified;
                await this.refresh(true);
                const g = this.age();
                if (before && !g.verified && this.current()) this.warnLost(this.current().account);
                return Object.assign(this.status(), { msg: g.verified ? '✔ Verified 18+' : '18+ wird nur auf deinem GhostNode-Profil bestätigt.' });
            }
            case 'acct_logout': {
                const c = this.current();
                if (c) await this.call('logout', { device: str(input.device) }, c.token).catch(() => {});
                if (!input.device) { this.store(null); this.notifyAccess(); }
                return Object.assign(this.status(), { msg: input.device ? 'Gerät abgemeldet.' : 'Nexus-Konto auf diesem Gerät abgemeldet.' });
            }
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { Account };
