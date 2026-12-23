'use strict';
/*
 * 9.9.4 – VRChat-Anmeldung, Teil 2: gespeicherte Konten, Kontowechsel, QR-Anmeldung (Device-Code), E-Mail-Code erneut senden,
 * „Passwort vergessen?“ und – NUR auf ausdrücklichen Wunsch der Person – ein gespeichertes VRChat-Passwort.
 *
 * Ablauf (Device-Code-Schleife, erneutes Senden des E-Mail-Codes durch erneutes Anmelden) angelehnt an VRCX, eigene Umsetzung:
 * Adapted from VRCX (src/views/Login/components/QrLogin.vue, src/api/auth.ts:72-95, src/stores/auth.js resendEmail2fa, f61760d), MIT, (c) 2019-2026 pypy and individual contributors
 * Abweichungen von VRCX (bewusst): Passwort nie im Klartext und nie mit selbst abgeleitetem Schlüssel, nur über den Schlüsselspeicher
 * des Betriebssystems (Electron safeStorage → Windows DPAPI); Sitzungen ebenfalls nur verschlüsselt; Standard „Passwort speichern“ AUS.
 *
 * Datei vrc-accounts.json im Datenordner (NICHT in der Datenbank → nie in der lokalen Sicherung, Cloud-Sicherung, Einstellungs-Export,
 * LAN-Abgleich oder Plugin-Daten). Je Eintrag: Profil (Familien-Profil, siehe profiles.js – jedes Konto hat seine eigene Datenbank),
 * VRChat-ID, Anzeigename, Bild-Adresse (öffentlich), Anmeldename (verschlüsselt), Sitzung (verschlüsselt) und optional das Passwort
 * (verschlüsselt, nur wenn crypt.secure() – sonst wird die Option gar nicht angeboten).
 * Das Passwort verlässt nie den Hauptprozess: die Oberfläche sieht nur „has_pw“. Klartext nur kurz im Speicher für die Anmeldung;
 * während einer laufenden 2FA-Abfrage (höchstens 10 min) liegt es mit einem flüchtigen Zufallsschlüssel versiegelt im Speicher.
 * Abmelden, Konto entfernen, „Passwort vergessen lassen“ und Panik löschen gespeicherte Passwörter sofort.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { str, int, now, cut, UserError, userImage } = require('./util');

const FILE = 'vrc-accounts.json';
const MAX = 12;
const HANDOFF_TTL = 600;          // Sitzung, die beim Wechsel in ein anderes Profil übergeben wird, gilt 10 min
const RESEND_GAP = 30;            // E-Mail-Code höchstens alle 30 s neu anfordern
const PW_RESET_URL = 'https://vrchat.com/home/password';
const REGISTER_URL = 'https://vrchat.com/home/register';
const OFFICIAL_API = 'https://api.vrchat.cloud/api/1';
const VRC_HOST = /(^|\.)vrchat\.(com|cloud)$/i;
const SECURE_PW = /^dpapi:/;      // nur so verschlüsselte Passwörter werden je entschlüsselt (main.js: safeStorage)

// ---------- flüchtige Versiegelung (nur im Speicher, Schlüssel lebt nur bis zum Programmende) ----------
const EPH = crypto.randomBytes(32);
function seal(obj) {
    const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', EPH, iv);
    const body = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), body]);
}
function unseal(buf) {
    try {
        const d = crypto.createDecipheriv('aes-256-gcm', EPH, buf.subarray(0, 12));
        d.setAuthTag(buf.subarray(12, 28));
        return JSON.parse(Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8'));
    } catch (e) { return null; }
}

/** QR-Matrix (Zeilen aus „0“/„1“) – qrcode-generator 1.4.4 (MIT, backend/vendor), Fehlerkorrektur M, Größe automatisch */
function qrMatrix(text) {
    const qrcode = require('./vendor/qrcode-generator');
    qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
    const q = qrcode(0, 'M');
    q.addData(String(text), 'Byte');
    q.make();
    const n = q.getModuleCount(), rows = [];
    for (let r = 0; r < n; r++) { let s = ''; for (let c = 0; c < n; c++) s += q.isDark(r, c) ? '1' : '0'; rows.push(s); }
    return rows;
}

const httpsUrl = u => { try { const x = new URL(str(u)); return x.protocol === 'https:' && !x.username && !x.password ? x.href : ''; } catch (e) { return ''; } };
const errMsg = j => { const m = j && (j.error && (j.error.message || j.error) || j.message); return typeof m === 'string' ? m : ''; };

class VrcAccounts {
    /** app: NexusApp, crypt: { encrypt, decrypt, secure?() } (main.js: safeStorage/DPAPI) */
    constructor(app, crypt) {
        this.app = app;
        this.crypt = crypt;
        this.qr = null;          // laufende QR-Anmeldung { jar, deviceCode, until, interval, next, opts }
        this.lastResend = 0;
        this.panicGen = 0;       // zählt Paniken: eine Anmeldung, die vor einer Panik begann, speichert danach kein Passwort mehr
        this.autoDone = false;   // automatisches Neu-Anmelden nach Ablauf höchstens einmal je Programmstart
    }
    get vrc() { return this.app.vrc; }
    get dir() { return (this.app.tools && this.app.tools.userData) || ''; }
    get file() { return this.dir ? path.join(this.dir, FILE) : ''; }
    mobile() { return !!this.app.mobile; }
    /** Passwort-Speichern nur mit echtem Schlüsselspeicher des Betriebssystems (nie am Handy ohne Keystore-Anbindung) */
    /** gespeichertes Passwort nur an die offizielle VRChat-API (nie Basic-Auth an eigene/HTTP-Adressen) */
    officialApi() { try { return this.vrc.apiBase() === OFFICIAL_API; } catch (e) { return false; } }
    canSavePw() {
        if (this.mobile() || !this.officialApi()) return false;
        try { return !!(this.crypt && typeof this.crypt.secure === 'function' && this.crypt.secure()); } catch (e) { return false; }
    }
    me() { try { return this.app.profiles ? this.app.profiles.me() : null; } catch (e) { return null; } }
    profileId() { try { return this.app.profiles ? str(this.app.profiles.me().id) || 'main' : 'main'; } catch (e) { return 'main'; } }
    profiles() {
        try { if (this.app.profiles) return this.app.profiles.data().list.map(p => ({ id: p.id, label: p.label || p.name || '' })); } catch (e) { /* ohne Profile */ }
        return [{ id: 'main', label: '' }];
    }

    // ---------- Verschlüsselung ----------
    enc(s) { return this.crypt.encrypt(String(s)); }
    dec(s) { if (!s) return ''; try { return this.crypt.decrypt(String(s)); } catch (e) { return ''; } }
    /** Passwort verschlüsseln – bricht ab, wenn kein sicherer Speicher da ist oder das Ergebnis lesbar wäre */
    encPw(pw) {
        if (!this.canSavePw()) throw new UserError('Kein sicherer Schlüsselspeicher – das Passwort kann auf diesem Gerät nicht gespeichert werden.');
        const e = this.crypt.encrypt(String(pw));
        const b64 = Buffer.from(String(pw)).toString('base64');
        if (!e || !SECURE_PW.test(e) || /^plain:/.test(e) || e.includes(pw) || e.includes(b64)) throw new UserError('Kein sicherer Schlüsselspeicher – das Passwort kann auf diesem Gerät nicht gespeichert werden.');
        return e;
    }

    // ---------- Datei ----------
    load() {
        const def = { v: 1, list: [] };
        if (!this.file) return def;
        let j;
        try { j = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (e) { return def; }
        if (!j || !Array.isArray(j.list)) return def;
        // keine Aufräum-Arbeit hier (profiles.json könnte kurz nicht lesbar sein) – gelöschte Profile räumt dropProfile() auf
        const kept = j.list.filter(e => e && /^usr_[\w-]{1,64}$/.test(str(e.vrc_id)) && /^[\w-]{1,20}$/.test(str(e.profile)));
        return { v: 1, list: kept.map(e => ({ key: e.profile + ':' + e.vrc_id, profile: e.profile, vrc_id: e.vrc_id, name: cut(str(e.name), 64), image: httpsUrl(e.image),
            user: str(e.user), session: str(e.session), pw: str(e.pw), at: int(e.at), handoff: int(e.handoff) })) };
    }
    /** einen Eintrag frisch laden, ändern und speichern (nach jedem await – sonst würden Panik/Abmelden dazwischen überschrieben) */
    patch(key, fn) {
        const j = this.load(), e = j.list.find(x => x.key === key);
        if (!e) return null;
        if (fn(e) === false) return e;
        this.save(j);
        return e;
    }
    /** Profil gelöscht (profiles.js remove) → seine Einträge samt Sitzung/Passwort weg */
    dropProfile(id) {
        const j = this.load(), n = j.list.length;
        j.list = j.list.filter(e => e.profile !== str(id));
        if (j.list.length !== n) this.save(j);
        return n - j.list.length;
    }
    /** Passwort nur aus sicher verschlüsselter Form lesen */
    decPw(v) { return v && SECURE_PW.test(v) && this.canSavePw() ? this.dec(v) : ''; }
    /** atomar (Temp-Datei + Umbenennen), nur für den eigenen Benutzer lesbar */
    save(j) {
        if (!this.file) throw new UserError('Kein Datenordner.');
        fs.mkdirSync(this.dir, { recursive: true });
        const tmp = this.file + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify({ v: 1, list: j.list.map(e => ({ profile: e.profile, vrc_id: e.vrc_id, name: e.name, image: e.image, user: e.user, session: e.session, pw: e.pw, at: e.at, handoff: e.handoff || 0 })) }), { mode: 0o600 });
        fs.renameSync(tmp, this.file);
    }

    // ---------- Liste für die Anmeldeseite (nie Passwort/Sitzung) ----------
    list() {
        const j = this.load(), me = this.profileId(), profs = this.profiles();
        const label = id => { const p = profs.find(x => x.id === id); return p ? p.label : ''; };
        const reason = this.vrc.db.setting('vrc_logout_reason', ''), last = this.vrc.db.setting('vrc_last', '');
        const connected = !!this.vrc.account();
        const mine = this.me(), restricted = !!(mine && (mine.kids || mine.role === 'guest'));
        const known = new Set(profs.map(p => p.id));
        const items = j.list.filter(e => e.profile === me || (!restricted && known.has(e.profile))).sort((a, b) => b.at - a.at).map(e => {
            const here = e.profile === me;
            return { key: e.key, vrc_id: e.vrc_id, name: e.name, image: e.image, here, profile: here ? '' : (label(e.profile) || e.profile),
                username: here ? this.dec(e.user) : '', has_pw: here && !!e.pw, has_session: here && !!e.session && !this.mobile() };
        });
        // automatisch fortsetzen: Sitzung aus einem anderen Profil übergeben, oder abgelaufene Sitzung + gespeichertes Passwort
        let auto = '';
        if (!connected) {
            const h = j.list.find(e => e.profile === me && e.session && e.handoff && now() - e.handoff < HANDOFF_TTL);
            const x = reason === 'expired' && !this.autoDone && this.officialApi() && j.list.find(e => e.profile === me && e.vrc_id === last && e.pw);
            auto = h ? h.key : x ? x.key : '';
        }
        return { items, pw_option: this.canSavePw(), qr: true, mobile: this.mobile(), auto, register_url: REGISTER_URL, reset_url: PW_RESET_URL };
    }

    // ---------- Anmeldung ----------
    /** Benutzername + Passwort. opts: { remember, savePw } → { ok } | { need2fa } | { restart } */
    async login(username, password, opts = {}) {
        if (!username || !password) throw new UserError('Bitte Benutzername/E-Mail und Passwort eingeben.');
        if (opts.savePw && !this.canSavePw()) opts = Object.assign({}, opts, { savePw: false, pwRefused: true });
        const gen0 = this.panicGen;
        const r = await this.vrc.login(username, password);
        const panicked = this.panicGen !== gen0;   // Panik während der Anmeldung → Passwort weder speichern noch im Speicher halten
        const o = { remember: !!opts.remember, savePw: opts.savePw, pwRefused: !!opts.pwRefused, username, gen: gen0 };
        if (r.need2fa) {
            // für „Code erneut senden“ und fürs Speichern nach dem Code: nur flüchtig versiegelt im Speicher, höchstens 10 min
            this.vrc.pending = { cookies: r.cookies, types: r.need2fa, until: now() + 600, opts: o, creds: panicked ? null : seal({ u: username, p: password }) };
            return { need2fa: r.need2fa };
        }
        return this.finish(r.user, r.cookies, o, panicked ? '' : password);
    }
    /** nach dem 2FA-Code (app.js „verify“) */
    async verify(type, code) {
        const p = this.vrc.pending;
        if (!p || p.until < now()) { this.vrc.pending = null; throw new UserError('Die Anmeldung ist abgelaufen – bitte noch einmal Benutzername und Passwort eingeben.'); }
        const u = await this.vrc.verify2fa(p.cookies, str(type || 'totp'), str(code));
        this.vrc.pending = null;
        const c = p.creds ? unseal(p.creds) : null;
        return this.finish(u, p.cookies, p.opts || {}, c ? c.p : '');
    }
    cancel() { this.vrc.pending = null; this.qr = null; return { ok: true }; }

    /** Anmeldung abschließen: Konto in die Datenbank des Profils, Eintrag merken (oder in das Profil wechseln, dem das Konto gehört) */
    finish(user, cookies, opts = {}, password = '') {
        const routed = this.route(user, cookies, opts);
        if (routed) return routed;
        this.vrc.saveAccount(user, cookies);
        const out = { ok: true };
        try { const m = this.remember(user, cookies, opts, password); if (m) out.msg = m; }
        catch (e) { out.msg = e instanceof UserError ? e.message : 'Konto konnte nicht gemerkt werden.'; }   // nie die Anmeldung aufhalten; keine Geheimnisse in Meldungen
        return out;
    }
    /**
     * Gehört das Konto zu einem ANDEREN Profil (eigene Datenbank) und ist dieses Profil schon von einem anderen Konto belegt,
     * wird die frische Sitzung verschlüsselt übergeben und ins richtige Profil gewechselt – so werden keine Verlaufsdaten vermischt.
     * Die PIN des Ziel-Profils gilt weiterhin (Neustart → gesperrt bis zur Eingabe).
     */
    route(user, cookies, opts) {
        if (this.mobile() || !this.app.profiles || !user || !user.id) return null;
        const me = this.profileId(), j = this.load();
        if (j.list.some(e => e.profile === me && e.vrc_id === user.id)) return null;
        const last = this.vrc.db.setting('vrc_last', '');
        if (!last || last === user.id) return null;
        const other = j.list.find(e => e.profile !== me && e.vrc_id === user.id);
        if (!other) return null;
        other.session = this.enc(JSON.stringify(cookies || {}));
        other.handoff = now();
        other.at = now();
        if (opts.username) other.user = this.enc(opts.username);
        this.save(j);
        const r = this.app.profiles.switchTo(other.profile);
        return Object.assign({}, r, { ok: true, restart: true, msg: 'Dieses Konto hat ein eigenes Profil – wechsle dorthin …' });
    }
    /** Eintrag anlegen/auffrischen (nur mit „Konto merken“); ohne Häkchen wird ein vorhandener Eintrag samt Geheimnissen gelöscht */
    remember(user, cookies, opts, password) {
        const me = this.profileId(), key = me + ':' + user.id, j = this.load();
        let e = j.list.find(x => x.key === key);
        if (!opts.remember) {
            if (e) { j.list = j.list.filter(x => x !== e); this.save(j); }
            return '';
        }
        if (!e) { e = { key, profile: me, vrc_id: user.id, name: '', image: '', user: '', session: '', pw: '', at: 0, handoff: 0 }; j.list.push(e); }
        e.name = cut(str(user.displayName), 64);
        e.image = httpsUrl(userImage(user));
        const login = str(opts.username || user.username);
        if (login) e.user = this.enc(login);
        e.session = this.mobile() ? '' : this.enc(JSON.stringify(cookies || {}));   // Handy: Cookies liegen im nativen Netz
        e.handoff = 0;
        e.at = now();
        let msg = '';
        const panicked = opts.gen !== undefined && opts.gen !== this.panicGen;
        if (opts.savePw === true && password && !panicked) e.pw = this.encPw(password);
        else if (opts.savePw === false) e.pw = '';      // Häkchen bewusst aus → altes Passwort vergessen
        if (opts.pwRefused) msg = 'Das Passwort wurde nicht gespeichert – auf diesem Gerät gibt es keinen sicheren Schlüsselspeicher.';
        // höchstens MAX Einträge: älteste ohne Passwort zuerst
        if (j.list.length > MAX) { j.list.sort((a, b) => (!!b.pw - !!a.pw) || (b.at - a.at)); j.list = j.list.slice(0, MAX); }
        this.save(j);
        return msg;
    }

    /** Gespeichertes Konto benutzen: anderes Profil → wechseln; gültige Sitzung → anmelden; sonst gespeichertes Passwort; sonst Name vorausfüllen */
    async use(key) {
        key = str(key);
        const e = this.load().list.find(x => x.key === key);
        if (!e) throw new UserError('Gespeichertes Konto nicht gefunden.');
        const me = this.profileId();
        if (e.profile !== me) {
            const mine = this.me();
            if (!this.app.profiles || !this.profiles().some(p => p.id === e.profile) || (mine && (mine.kids || mine.role === 'guest'))) throw new UserError('Profil nicht gefunden.');
            return Object.assign({}, this.app.profiles.switchTo(e.profile), { ok: true, restart: true });
        }
        if (this.vrc.account()) throw new UserError('Du bist schon angemeldet – bitte zuerst abmelden.');
        if (e.session && !this.mobile()) {
            let jar = {};
            try { jar = JSON.parse(this.dec(e.session)) || {}; } catch (x) { jar = {}; }
            let code = 0, user = null;
            if (Object.keys(jar).length) [code, user] = await this.vrc.http(jar, 'GET', '/auth/user');
            if (code === 200 && user && user.id === e.vrc_id && !user.requiresTwoFactorAuth) {
                this.vrc.db.setSetting('vrc_logout_reason', '');
                this.vrc.saveAccount(user, jar);
                this.patch(key, x => { x.session = this.enc(JSON.stringify(jar)); x.handoff = 0; x.at = now(); });
                return { ok: true };
            }
            this.patch(key, x => { x.session = ''; x.handoff = 0; });   // ungültig → weg
        }
        const cur = this.load().list.find(x => x.key === key) || e;   // frischer Stand (Panik/Abmelden könnten dazwischen gewesen sein)
        const username = this.dec(cur.user);
        if (cur.pw && username) {
            this.autoDone = true;
            if (!this.officialApi()) return { prefill: username, msg: 'Mit eigener API-Adresse wird das gespeicherte Passwort nicht benutzt – bitte von Hand anmelden.' };
            const pw = this.decPw(cur.pw);
            if (!pw) { this.patch(key, x => { x.pw = ''; }); return { prefill: username, msg: 'Das gespeicherte Passwort ist auf diesem Gerät nicht mehr lesbar und wurde gelöscht.' }; }
            try {
                return await this.login(username, pw, { remember: true });   // savePw bleibt wie gespeichert
            } catch (x) {
                if (x && x.badCredentials) {
                    this.patch(key, y => { y.pw = ''; });
                    return { prefill: username, msg: 'Das gespeicherte Passwort stimmt nicht mehr und wurde gelöscht. Bitte neu eingeben.' };
                }
                throw x;
            }
        }
        return { prefill: username, msg: username ? '' : 'Bitte Benutzername und Passwort eingeben.' };
    }

    /** „Passwort vergessen lassen“ (nur Einträge des eigenen Profils) */
    forgetPw(key) {
        const j = this.load(), e = j.list.find(x => x.key === str(key) && x.profile === this.profileId());
        if (!e) throw new UserError('Gespeichertes Konto nicht gefunden.');
        e.pw = '';
        this.save(j);
        return Object.assign(this.list(), { msg: '\uE028 Gespeichertes Passwort gelöscht.' });
    }
    /** Konto entfernen: Sitzung (bei VRChat abmelden, wenn sie nicht gerade benutzt wird), Passwort und Eintrag löschen */
    async remove(key) {
        const j = this.load(), e = j.list.find(x => x.key === str(key) && x.profile === this.profileId());
        if (!e) throw new UserError('Gespeichertes Konto nicht gefunden (Konten anderer Profile bitte dort entfernen).');
        const acc = this.vrc.account();
        if (e.session && !this.mobile() && !(acc && acc.vrc_id === e.vrc_id)) {
            let jar = {};
            try { jar = JSON.parse(this.dec(e.session)) || {}; } catch (x) { jar = {}; }
            if (Object.keys(jar).length) { try { await this.vrc.http(jar, 'PUT', '/logout'); } catch (x) { /* egal – lokal wird trotzdem gelöscht */ } }
        }
        const j2 = this.load();   // nach dem Warten frisch laden – nichts Älteres zurückschreiben
        j2.list = j2.list.filter(x => x.key !== e.key);
        this.save(j2);
        return Object.assign(this.list(), { msg: 'Gespeichertes Konto entfernt.' });
    }
    /** Abmelden: Sitzung ist bei VRChat beendet → Sitzung des Eintrags und das gespeicherte Passwort dieses VRChat-Kontos
     *  in ALLEN Profilen sofort löschen (Einträge mit Name bleiben) */
    onLogout(vrcId) {
        const j = this.load(), me = this.profileId();
        let n = 0;
        for (const e of j.list) {
            if (e.vrc_id !== vrcId) continue;
            if (e.pw) { e.pw = ''; n++; }
            if (e.profile === me && (e.session || e.handoff)) { e.session = ''; e.handoff = 0; n++; }
        }
        if (n) this.save(j);
        return n;
    }
    /** Sitzung abgelaufen: nur die Sitzung ist ungültig (Passwort bleibt für das automatische Neu-Anmelden) */
    onExpire(vrcId) {
        const j = this.load(), me = this.profileId();
        let n = 0;
        for (const e of j.list) if (e.profile === me && e.vrc_id === vrcId && e.session) { e.session = ''; e.handoff = 0; n++; }
        if (n) this.save(j);
        return n;
    }
    /** Panik: ALLE gespeicherten Passwörter (aller Profile) sofort löschen. Synchron, wirft nie. */
    panic() {
        try {
            this.panicGen++;
            if (this.vrc) this.vrc.pending = null;
            this.qr = null;
            const j = this.load();
            let n = 0;
            for (const e of j.list) if (e.pw) { e.pw = ''; n++; }
            if (n) this.save(j);
            return n;
        } catch (e) { return 0; }
    }

    // ---------- E-Mail-Code erneut senden ----------
    async resend() {
        const p = this.vrc.pending;
        if (!p || p.until < now()) throw new UserError('Die Anmeldung ist abgelaufen – bitte noch einmal Benutzername und Passwort eingeben.');
        if (!p.types.includes('emailOtp')) throw new UserError('Für diese Anmeldung schickt VRChat keinen E-Mail-Code.');
        if (now() - this.lastResend < RESEND_GAP) throw new UserError('Bitte ' + (RESEND_GAP - (now() - this.lastResend)) + ' s warten, dann kannst du den Code erneut anfordern.');
        const c = p.creds ? unseal(p.creds) : null;
        if (!c || !c.u || !c.p) throw new UserError('Zum erneuten Senden bitte die Anmeldung neu starten (Benutzername und Passwort).');
        this.lastResend = now();
        // VRChat schickt den E-Mail-Code bei jeder neuen Anmeldung – also neu anmelden (frische Sitzung)
        const r = await this.vrc.login(c.u, c.p);
        if (r.need2fa) {
            this.vrc.pending = { cookies: r.cookies, types: r.need2fa, until: now() + 600, opts: p.opts, creds: p.creds };
            return { need2fa: r.need2fa, msg: '\uE040 Neuer Code ist unterwegs – schau in dein E-Mail-Postfach.' };
        }
        this.vrc.pending = null;
        return this.finish(r.user, r.cookies, p.opts || {}, c.p);
    }

    // ---------- Passwort vergessen ----------
    async pwReset(email) {
        email = str(email).trim();
        if (!/^[^@\s]{1,64}@[^@\s]{1,255}\.[^@\s]{2,}$/.test(email)) return { link: PW_RESET_URL, msg: 'Gib deine E-Mail-Adresse ein – oder setze das Passwort auf vrchat.com zurück.' };
        let code = 0;
        try { [code] = await this.vrc.http({}, 'PUT', '/auth/password', {}, { email }); } catch (e) { code = 0; }
        if (code === 200) return { ok: true, msg: '\uE040 Wenn es zu dieser E-Mail ein VRChat-Konto gibt, kommt gleich eine E-Mail zum Zurücksetzen.' };
        return { link: PW_RESET_URL, msg: 'Das ging gerade nicht – bitte das Passwort auf vrchat.com zurücksetzen.' };
    }

    // ---------- QR-Anmeldung (Device-Code, laut VRChat-API-Spezifikation /auth/device/*) ----------
    async qrStart(opts = {}) {
        if (this.vrc.account()) throw new UserError('Du bist schon angemeldet.');
        const jar = {};
        const [code, d] = await this.vrc.http(jar, 'POST', '/auth/device/code');
        const url = d && httpsUrl(d.verificationUrlComplete);
        let host = ''; try { host = url ? new URL(url).hostname : ''; } catch (e) { host = ''; }
        if (code !== 200 || !d || !d.deviceCode || !url || !VRC_HOST.test(host)) { this.qr = null; throw new UserError('Die QR-Anmeldung ist bei VRChat gerade nicht verfügbar – bitte mit Benutzername und Passwort anmelden.'); }
        const interval = Math.min(60, Math.max(1, int(d.interval) || 5)), expires = Math.min(3600, Math.max(30, int(d.expiresIn) || 300));
        this.qr = { jar, deviceCode: str(d.deviceCode), until: now() + expires, interval, next: now() + interval, opts: { remember: !!opts.remember } };
        return { rows: qrMatrix(url), url, user_code: cut(str(d.userCode), 32), interval, expires_in: expires };
    }
    /** Ein Abfrageschritt (die Oberfläche ruft ihn alle „interval“ Sekunden). Zu frühe Abfragen gehen nicht an VRChat. */
    async qrPoll() {
        const q = this.qr;
        if (!q) return { cancelled: true };
        if (now() >= q.until) { this.qr = null; return { expired: true }; }
        if (now() < q.next) return { pending: true, interval: q.interval };
        q.next = now() + q.interval;
        let code = 0, j = null;
        try { [code, j] = await this.vrc.http(q.jar, 'POST', '/auth/device/status', {}, { deviceCode: q.deviceCode }); }
        catch (e) { return { pending: true, interval: q.interval, offline: true }; }   // kurz kein Netz → weiter warten
        if (this.qr !== q) return { cancelled: true };   // inzwischen abgebrochen
        if (code === 200 && j && j.user) {
            this.qr = null;
            const [c2, me] = await this.vrc.http(q.jar, 'GET', '/auth/user');
            const user = c2 === 200 && me && me.id ? me : j.user;
            if (!user || !user.id) throw new UserError('QR-Anmeldung fehlgeschlagen – bitte erneut versuchen.');
            if (user.requiresTwoFactorAuth) { this.vrc.pending = { cookies: q.jar, types: user.requiresTwoFactorAuth, until: now() + 600, opts: q.opts }; return { need2fa: user.requiresTwoFactorAuth }; }
            this.vrc.db.setSetting('vrc_logout_reason', '');
            return this.finish(user, q.jar, q.opts, '');
        }
        const m = errMsg(j);
        if ((code === 200 && j && str(j.status) === 'pending') || /authorization_pending/i.test(m)) return { pending: true, interval: q.interval };
        if (/slow_down/i.test(m) || code === 429) { q.interval = Math.min(60, q.interval + 5); q.next = now() + q.interval; return { pending: true, interval: q.interval, slow: true }; }
        if (/expired/i.test(m)) { this.qr = null; return { expired: true }; }
        this.qr = null;
        console.warn('[nexus] QR-Anmeldung: Antwort ' + code);   // ohne Gerätecode/Token
        throw new UserError('QR-Anmeldung fehlgeschlagen (' + (code || 'keine Antwort') + ') – bitte erneut versuchen oder mit Passwort anmelden.');
    }
    qrCancel() { this.qr = null; return { cancelled: true }; }

    async action(act, input = {}) {
        switch (act) {
            case 'vacc_list': return this.list();
            case 'vacc_use': return await this.use(input.key);
            case 'vacc_forget_pw': return this.forgetPw(input.key);
            case 'vacc_remove': return await this.remove(input.key);
            case 'vacc_qr_start': return await this.qrStart({ remember: input.remember === '1' || input.remember === true });
            case 'vacc_qr_poll': return await this.qrPoll();
            case 'vacc_qr_cancel': return this.qrCancel();
            case 'vacc_pw_reset': return await this.pwReset(input.email);
            case 'vacc_resend': return await this.resend();
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { VrcAccounts, qrMatrix, FILE, PW_RESET_URL, REGISTER_URL };
