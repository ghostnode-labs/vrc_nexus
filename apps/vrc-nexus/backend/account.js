'use strict';
/*
 * Nexus-Konto (GhostNode, nexusacct.php): ein zentrales Konto an der VRChat-User-ID – ohne eigenes Passwort.
 *   9.4 Verbinden nur mit Nachweis, dass das VRChat-Konto dir gehört: POST nexusacct.php?act=link_start → {code, expires},
 *   der Code kommt kurz in die eigene VRChat-Bio (von Hand oder auf Klick „automatisch eintragen“ über die eigene VRChat-Sitzung,
 *   danach wird die alte Bio wiederhergestellt), dann POST act=link_finish → Geräte-Token. Das VRChat-Passwort wird nie gespeichert.
 *   9.4 „Verified 18+“ wird NUR auf dem eigenen GhostNode-Profil bestätigt (Webseite prüft serverseitig) – die App meldet kein Alter mehr,
 *   sie liest den Stand nur vom Server und verweist zum Bestätigen auf <Webseite>/me.php#age.
 *   NSFW: standardmäßig aus, nur mit gültiger Freigabe einschaltbar, jederzeit ausschaltbar.
 * Online-Dienst = opt-in: ohne Verbinden passiert nichts.
 */
const { str, int, now, UserError } = require('./util');

const BASE = () => (process.env.NEXUS_ACCT_BASE || process.env.NEXUS_RELAY_BASE || require('./servers').nexus()).replace(/\/+$/, '');
const REFRESH = 3 * 3600 * 1000;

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

    async call(a, body, token, retry = 1) {
        let r;
        try { r = await fetch(BASE() + '/nexusacct.php?' + (/^link_/.test(a) ? 'act=' + a + '&a=' : 'a=') + a, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign(token ? { token } : {}, body || {})), signal: AbortSignal.timeout(15000) }); }
        catch (e) { throw new UserError('GhostNode-Webseite nicht erreichbar.'); }
        const d = await require('./servers').readJson(r, 'nexusacct.php');
        // 8.0.18: kurzer Aussetzer der Webseite (z. B. gerade aktualisiert) → einmal nach 1,5 s wiederholen
        if (d._nonjson && retry > 0 && (r.status >= 500 || r.status === 0 || r.status === 200)) { await new Promise(res => setTimeout(res, 1500)); return this.call(a, body, token, retry - 1); }
        if (r.status === 401 && token) this.expired();
        if (!r.ok || d.error) throw new UserError(str(d.error) || 'Fehler ' + r.status + '.');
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

    // ---------- 9.4: Verbinden mit Nachweis (Code in der VRChat-Bio) ----------
    deviceName(device) { return str(device) || (process.platform === 'win32' ? 'Windows-PC' : this.app.mobile ? 'Handy' : 'Gerät'); }
    /** Schritt 1: Code holen (gilt kurz), wird in der Oberfläche mit Kopier-Knopf gezeigt */
    async connect(auto, device) {
        const id = this.myId();
        if (!id) throw new UserError('Erst bei VRChat anmelden.');
        const acc = this.app.vrc.account() || {};
        const d = await this.call('link_start', { vrc_id: id, name: str(acc.display_name), device: this.deviceName(device) });
        if (!/^[\w-]{4,40}$/.test(str(d.code))) throw new UserError('GhostNode hat keinen Code geliefert – Webseite aktualisiert?');
        this.pending = { code: str(d.code), expires: int(d.expires), vrc_id: id, id: str(d.id || d.link || '') };
        return { pending: this.pending, msg: '🪪 Trage diesen Code kurz in deine VRChat-Bio ein und klicke dann „Prüfen“.' };
    }
    /** Schritt 2: Webseite prüft die Bio → Geräte-Token */
    async finish(device) {
        const id = this.myId(), p = this.pending;
        if (!id) throw new UserError('Erst bei VRChat anmelden.');
        if (!p || p.vrc_id !== id) throw new UserError('Erst „Nexus-Konto verbinden“ klicken – dann bekommst du einen Code.');
        const d = await this.call('link_finish', Object.assign({ vrc_id: id, code: p.code, device: this.deviceName(device) }, p.id ? { id: p.id } : {}));
        if (!/^[0-9a-f]{64}$/.test(str(d.token))) throw new UserError('GhostNode hat kein gültiges Konto-Token geliefert.');
        this.store({ token: d.token, account: d.account, at: Date.now() });
        this.app.db.setSetting('nexus_logout_reason', '');
        this.pending = null; this.at = Date.now();
        this.notifyAccess();
        return { account: d.account, msg: '🪪 Nexus-Konto verbunden. Den Code kannst du jetzt wieder aus der Bio löschen.' };
    }
    /** Nur auf Klick: Code mit der EIGENEN VRChat-Sitzung in die Bio schreiben, prüfen lassen, alte Bio wiederherstellen */
    async autoBio(device) {
        const id = this.myId(), p = this.pending, t = this.app.tools;
        if (!id || !p || p.vrc_id !== id) throw new UserError('Erst „Nexus-Konto verbinden“ klicken – dann bekommst du einen Code.');
        if (!t || typeof t.call !== 'function') throw new UserError('Automatisch eintragen geht nur mit VRChat-Anmeldung in der App.');
        const enc = encodeURIComponent(id);
        let me;
        try { me = await t.call('GET', '/users/' + enc); } catch (e) { throw new UserError('VRChat nicht erreichbar – Code bitte von Hand eintragen.'); }
        const old = str(me && me.bio);
        const withCode = (old ? old.replace(/\s+$/, '') + '\n' : '') + p.code;
        if ([...withCode].length > 512) throw new UserError('Deine Bio ist zu lang für den Code – bitte kurz von Hand eintragen.');
        try { await t.call('PUT', '/users/' + enc, {}, { bio: withCode }); } catch (e) { throw new UserError('Bio ließ sich nicht ändern – Code bitte von Hand eintragen.'); }
        let r, err = null;
        try { r = await this.finish(device); } catch (e) { err = e; }
        let restored = true;
        try { await t.call('PUT', '/users/' + enc, {}, { bio: old }); } catch (e) { restored = false; }
        if (err) throw new UserError(err.message + (restored ? '' : ' (Bio bitte selbst zurücksetzen.)'));
        return Object.assign(r, { msg: restored ? '🪪 Nexus-Konto verbunden – deine Bio ist wieder wie vorher.' : '🪪 Nexus-Konto verbunden – bitte den Code selbst wieder aus der Bio löschen.' });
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
        const p = this.pending && this.pending.vrc_id === this.myId() ? { code: this.pending.code, expires: this.pending.expires } : null;
        return { connected: !!o, expired: !o && this.app.db.setting('nexus_logout_reason', '') === 'expired', account: o ? o.account : null, age: this.age(), age_page: this.agePage(), devices: this.devices || [], error: this.error, pending: p, lost: this.lost || null, server: BASE() };
    }
    async action(act, input) {
        const o = () => { const c = this.current(); if (!c) throw new UserError('Erst das Nexus-Konto verbinden.'); return c; };
        switch (act) {
            case 'acct_get': if (input.refresh === '1') await this.refresh(true); return this.status();
            case 'acct_connect': { const r = await this.connect(input.auto === '1', input.device); return Object.assign(this.status(), r); }
            case 'acct_verify': { const r = await this.finish(input.device); return Object.assign(this.status(), r); }
            case 'acct_bio_auto': { const r = await this.autoBio(input.device); return Object.assign(this.status(), r); }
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
