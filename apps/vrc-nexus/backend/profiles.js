'use strict';
/*
 * 👥 Multiaccount (3.4): mehrere VRChat-Konten in VRC Nexus – jedes Konto hat eine EIGENE Datenbank
 * (Sitzung, Freunde, Verlauf, Favoriten, Notizen, Chat-Schlüssel, Nexus-Konto … sauber getrennt).
 *   profiles.json im Datenordner: { v, current, list: [{ id, file, name, image, vrc_id, seed?, label, role, kids, hide, pin? }] }
 *   Das erste Konto bleibt „main“ mit der bisherigen nexus.sqlite – an vorhandenen Daten ändert sich nichts.
 *   Umschalten = Profil merken und die App neu laden (PC: Neustart, Handy: Seite neu laden).
 *   Passwörter werden nie gespeichert – jedes Konto meldet sich einmal an, danach gilt seine (verschlüsselte) Sitzung.
 *
 * 👪 9.4 Familien-/Gruppen-Freigaben für geteilte PCs (eigene Umsetzung):
 *   - Rollen je Profil: „owner“ (Verwalter: Profile anlegen/entfernen, Rechte und Einschränkungen festlegen),
 *     „member“ (eigenes Profil, eigene PIN) und „guest“ (Gast: keine Verwaltung, keine Sicherung/Dashboard-Verbindung).
 *     Das ist NICHT die Besitzer-Sperre der App (nsfw.isOwner) – die bleibt unverändert.
 *   - Lokale PIN je Profil: nur als scrypt-Hash mit Zufalls-Salz gespeichert (nie im Klartext), Vergleich in konstanter Zeit,
 *     Fehlversuche mit wachsender Wartezeit (übersteht Neustarts). Ein Profil mit PIN startet gesperrt.
 *   - „Kinder/Jugend“-Profil: 18+ ist dort unmöglich – unabhängig von Verified 18+ (Zugang, Aktionen und geteilte Schlüssel gesperrt);
 *     dazu ausgeblendete Werkzeug-Gruppen (Chat, Community, Stream, Plugins, Fernsteuerung).
 *   - 18+-Freischaltung und Verified 18+ bleiben je Person: sie liegen in der Datenbank des jeweiligen Profils und werden nie geteilt.
 *   - Panik/Safeword/Stopp sind NIE gesperrt (auch nicht im gesperrten oder eingeschränkten Profil).
 *   - Umstellung: alte profiles.json (ohne „v“) wird vorher als profiles.json.v1.bak kopiert; das erste Profil wird Verwalter.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { str, cut, UserError } = require('./util');

const MAX = 8;
const VER = 2;
const FILE = dir => path.join(dir, 'profiles.json');
const BAK = dir => path.join(dir, 'profiles.json.v1.bak');
const DEF = () => ({ v: VER, current: 'main', list: [norm({ id: 'main', file: 'nexus.sqlite', name: '', image: '', vrc_id: '', role: 'owner' })] });
/** Einstellungen, die ein neues Konto NICHT übernimmt (gehören zum jeweiligen Konto bzw. sind Schlüssel) */
const NO_SEED = /^(int\.api_token|int\.webhook|int\.rpc_client|adv\.api_base|adv\.user_agent|vr\.space_orig)$/;
const ROLES = ['owner', 'member', 'guest'];

/** Werkzeug-Gruppen, die ein Profil ausblenden kann (Backend sperrt die Aktionen, die Oberfläche blendet die Reiter aus) */
const GROUPS = {
    chat: { label: 'Chat & Sprachräume', re: /^(chat_|v2_|voice_)/ },
    community: { label: 'Community, Clubs & Steckbriefe', re: /^(comm_|club_|sb_|pulse_)/ },
    stream: { label: 'Stream-Bot, Stream-Studio & OBS', re: /^(stream_|studio_|obs_)/ },
    plugins: { label: 'Plugins', re: /^plug_/ },
    remote: { label: 'Fernsteuerung & gekoppelte Geräte', re: /^(remote_|pclink_|lsync_)/ },
};
/** Kinder/Jugend: Standard-Auswahl der ausgeblendeten Gruppen */
const KIDS_HIDE = ['chat', 'stream', 'plugins', 'remote'];
/** Panik, Safeword, Stopp: dürfen NIE gesperrt werden */
const NEVER_BLOCK = /^(nsfw_panic|nsfw_panic_full|nsfwx_safeword|toys_stop|toys_stop_dev|hm_panic|hm_stop|dance_stop)$/;
/** Im gesperrten Zustand erlaubt: entsperren, wechseln, Liste (für den Sperr-Bildschirm) */
const LOCKED_OK = /^(prof_list|prof_unlock|prof_switch)$/;
/** 18+-Aktionen (im Kinder-/Jugendprofil immer gesperrt; nsfw_state bleibt lesbar – meldet dort „nicht freigeschaltet“) */
const ADULT = /^(nsfw_|nsfwc_|nsfwx_|nsfwt_|nsfwk_|sdadult_|toys_|toys3_|tremote_)/;
const ADULT_OK = /^(nsfw_state|nsfw_cfg|nsfw_allclear|nsfw_private)$/;   // Panik-Einstellungen, Entwarnung und Privat-Modus bleiben bedienbar
/** Gäste: keine Verwaltung, keine Sicherung, keine Dashboard-Verbindung, kein Abgleich */
const GUEST_BLOCK = /^(prof_(add|remove|set|pin_reset)|backup_|link_|tools_link|sync_|lsync_)/;

const PIN_RE = /^\d{4,12}$/;
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function norm(p) {
    const o = Object.assign({}, p);
    o.label = cut(str(o.label).replace(/[\r\n<>]/g, '').trim(), 30);
    o.role = ROLES.includes(o.role) ? o.role : 'member';
    o.kids = o.kids === true;
    if (o.kids && o.role === 'owner') o.role = 'member';   // ein Verwalter-Profil ist nie eingeschränkt
    o.hide = Array.isArray(o.hide) ? [...new Set(o.hide.filter(g => GROUPS[g]))] : [];
    const pin = o.pin;
    o.pin = pin && /^[0-9a-f]{32}$/.test(str(pin.s)) && /^[0-9a-f]{64}$/.test(str(pin.h)) ? { s: pin.s, h: pin.h, N: [16384, 32768].includes(pin.N) ? pin.N : SCRYPT.N } : null;
    if (!o.pin) delete o.pin;
    o.fails = Math.max(0, Math.min(1000, parseInt(o.fails, 10) || 0));
    o.until = Math.max(0, parseInt(o.until, 10) || 0);
    return o;
}

function load(dir) {
    if (!dir) return DEF();
    try {
        const j = JSON.parse(fs.readFileSync(FILE(dir), 'utf8'));
        if (j && Array.isArray(j.list) && j.list.length && j.list.every(p => p && /^[\w-]{1,20}$/.test(str(p.id)) && /^nexus(-[\w-]{1,20})?\.sqlite$/.test(str(p.file)))) {
            const old = j.v !== VER;
            j.list = j.list.map((p, i) => norm(old ? Object.assign({}, p, { role: i === 0 ? 'owner' : 'member' }) : p));
            if (!j.list.some(p => p.role === 'owner')) j.list[0].role = 'owner', j.list[0].kids = false;   // es gibt immer einen Verwalter
            if (!j.list.some(p => p.id === j.current)) j.current = j.list[0].id;
            j.v = VER;
            return j;
        }
    } catch (e) { /* noch keine Datei */ }
    return DEF();
}
/** Schreibt atomar (Temp-Datei + Umbenennen). Vor dem ersten Schreiben im neuen Format wird die alte Datei gesichert. */
function save(dir, j) {
    fs.mkdirSync(dir, { recursive: true });
    migrateCopy(dir);
    j.v = VER;
    const tmp = FILE(dir) + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(j, null, 1));
    fs.renameSync(tmp, FILE(dir));
}
/** 9.4: alte profiles.json (Format 1) einmal als profiles.json.v1.bak behalten, bevor sie umgeschrieben wird */
function migrateCopy(dir) {
    try {
        const raw = fs.readFileSync(FILE(dir), 'utf8');
        let j = null; try { j = JSON.parse(raw); } catch (e) { j = null; }
        if ((!j || j.v !== VER) && !fs.existsSync(BAK(dir))) fs.writeFileSync(BAK(dir), raw);
    } catch (e) { /* keine alte Datei */ }
}
/** 9.4: beim Start – Format 1 → 2 (Kopie wird vorher angelegt, Datenbanken bleiben unberührt) */
function migrate(dir) {
    if (!dir) return false;
    let raw = null;
    try { raw = fs.readFileSync(FILE(dir), 'utf8'); } catch (e) { return false; }
    let j = null; try { j = JSON.parse(raw); } catch (e) { return false; }
    if (j && j.v === VER) return false;
    save(dir, load(dir));
    return true;
}
/** Datenbank-Datei des aktuellen Kontos (für main.js / boot.js beim Start) */
function currentFile(dir) {
    const j = load(dir), p = j.list.find(x => x.id === j.current) || j.list[0];
    return { id: p.id, file: path.join(dir, p.file) };
}
/** Neues Konto: Oberflächen-Einstellungen (Design, Sprache …) einmalig übernehmen */
function applySeed(dir, db) {
    const j = load(dir), p = j.list.find(x => x.id === j.current);
    if (!p || !p.seed) return false;
    if (!db.setting('app_settings', '')) db.setSetting('app_settings', JSON.stringify(p.seed));
    delete p.seed;
    save(dir, j);
    return true;
}

// ---------- PIN: scrypt (Node-crypto, auch im Handy-Shim) ----------
function scryptHex(pin, saltHex, N) {
    return new Promise((ok, bad) => crypto.scrypt(String(pin), Buffer.from(saltHex, 'hex'), 32, Object.assign({}, SCRYPT, { N: N || SCRYPT.N }), (e, k) => (e ? bad(e) : ok(Buffer.from(k).toString('hex')))));
}
async function hashPin(pin) {
    if (!PIN_RE.test(str(pin))) throw new UserError('Die PIN muss aus 4 bis 12 Ziffern bestehen.');
    const s = crypto.randomBytes(16).toString('hex');
    return { s, h: await scryptHex(pin, s, SCRYPT.N), N: SCRYPT.N };
}
async function checkPin(rec, pin) {
    if (!rec || !rec.s || !rec.h) return false;
    if (!PIN_RE.test(str(pin))) { await scryptHex('0000', rec.s, rec.N).catch(() => ''); return false; }   // gleiche Rechenzeit auch bei Unsinn
    const h = await scryptHex(pin, rec.s, rec.N);
    const a = Buffer.from(h, 'hex'), b = Buffer.from(rec.h, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}
/** Wartezeit nach Fehlversuchen: ab dem 5. Fehlversuch 30 s, dann jeweils doppelt, höchstens 15 min */
const backoff = fails => (fails < 5 ? 0 : Math.min(15 * 60, 30 * Math.pow(2, fails - 5))) * 1000;

class Profiles {
    constructor(app) {
        this.app = app;
        try { migrate(this.dir); } catch (e) { /* Datenordner nicht beschreibbar – Format 1 wird weiter gelesen */ }
        const p = this.me();
        this.unlocked = !p.pin;   // ein Profil mit PIN startet gesperrt
    }
    get dir() { return (this.app.tools && this.app.tools.userData) || ''; }
    get host() { return (this.app.tools && this.app.tools.host) || {}; }
    data() { return load(this.dir); }
    /** aktuelles Profil (Kopie) */
    me() { const j = this.data(); return j.list.find(x => x.id === j.current) || j.list[0]; }
    restricted() { try { return !!this.me().kids; } catch (e) { return false; } }
    locked() { return !this.unlocked; }
    /** 9.4: Darf die Aktion im aktuellen Profil laufen? '' = ja, sonst der Grund. Panik/Safeword/Stopp gehen immer. */
    gate(act, input = {}) {
        if (NEVER_BLOCK.test(act)) return '';
        if (!this.unlocked) return LOCKED_OK.test(act) ? '' : 'Dieses Profil ist mit einer PIN geschützt – bitte zuerst entsperren.';
        let p; try { p = this.me(); } catch (e) { return ''; }
        if (p.kids) {
            if (ADULT.test(act) && !ADULT_OK.test(act)) return '18+ ist in einem Kinder-/Jugendprofil nicht möglich.';
            if (act === 'acct_nsfw' && (input.on === '1' || input.on === true)) return '18+ ist in einem Kinder-/Jugendprofil nicht möglich.';
            if (/^hm_adult/.test(act)) return '18+ ist in einem Kinder-/Jugendprofil nicht möglich.';
        }
        for (const g of p.hide) if (GROUPS[g].re.test(act)) return '„' + GROUPS[g].label + '“ ist in diesem Profil ausgeblendet.';
        if (p.role === 'guest' && GUEST_BLOCK.test(act)) return 'Gäste dürfen das nicht.';
        return '';
    }
    /** Name/Bild/ID des aktuellen Kontos auffrischen (aus der VRChat-Sitzung) */
    touch(j) {
        if (!this.unlocked) return false;
        const acc = this.app.vrc && this.app.vrc.account();
        const p = j.list.find(x => x.id === j.current);
        if (!acc || !p) return false;
        const n = { name: cut(str(acc.display_name), 40), image: str(acc.avatar).slice(0, 500), vrc_id: str(acc.vrc_id) };
        if (n.name === p.name && n.image === p.image && n.vrc_id === p.vrc_id) return false;
        Object.assign(p, n);
        return true;
    }
    pub(p, j) {
        return { id: p.id, name: p.name, label: p.label, image: p.image, vrc_id: p.vrc_id, current: p.id === j.current, role: p.role, kids: p.kids, hide: p.hide.slice(), pin: !!p.pin,
            wait: p.until > Date.now() ? Math.ceil((p.until - Date.now()) / 1000) : 0 };
    }
    list() {
        if (!this.dir) throw new UserError('Kein Datenordner.');
        const j = this.data();
        if (this.touch(j)) save(this.dir, j);
        const me = j.list.find(x => x.id === j.current) || j.list[0];
        return { current: j.current, max: MAX, locked: !this.unlocked, role: me.role, kids: me.kids, hide: me.hide.slice(), pin: !!me.pin,
            groups: Object.entries(GROUPS).map(([id, g]) => ({ id, label: g.label })), kids_default: KIDS_HIDE.slice(),
            items: j.list.map(p => this.pub(p, j)) };
    }
    restart(msg) {
        if (this.host.restart) { setTimeout(() => { try { this.host.restart(); } catch (e) { /* egal */ } }, 300); }
        return Object.assign(this.list(), { restart: true, msg });
    }
    needOwner() {
        const p = this.me();
        if (p.role !== 'owner') throw new UserError('Nur ein Verwalter-Profil darf Profile verwalten.');
        return p;
    }
    add(input = {}) {
        const j = this.data();
        this.touch(j);
        const me = j.list.find(x => x.id === j.current);
        if (me.role === 'guest') throw new UserError('Gäste dürfen keine Profile anlegen.');
        if (j.list.length >= MAX) throw new UserError('Höchstens ' + MAX + ' Konten.');
        const kind = str(input.kind);
        if ((kind === 'kids' || kind === 'guest') && me.role !== 'owner') throw new UserError('Nur ein Verwalter-Profil darf Kinder- oder Gast-Profile anlegen.');
        if ((kind === 'kids' || kind === 'guest') && !me.pin) throw new UserError('Bitte zuerst dein eigenes Profil mit einer PIN schützen – sonst könnte man die Einschränkung einfach umgehen.');
        const id = 'p' + crypto.randomBytes(4).toString('hex');
        const seed = {};
        for (const [k, v] of Object.entries(this.app.settings.all())) if (!NO_SEED.test(k)) seed[k] = v;
        j.list.push(norm({ id, file: 'nexus-' + id + '.sqlite', name: '', image: '', vrc_id: '', seed, label: input.label, role: kind === 'guest' ? 'guest' : 'member',
            kids: kind === 'kids', hide: kind === 'kids' ? KIDS_HIDE : [] }));
        j.current = id;
        save(this.dir, j);
        return this.restart('Neues Profil – VRC Nexus startet neu, dann bitte anmelden.');
    }
    switchTo(id) {
        const j = this.data();
        this.touch(j);
        if (!j.list.some(p => p.id === str(id))) throw new UserError('Konto nicht gefunden.');
        if (j.current === str(id)) return Object.assign(this.list(), { msg: '' });
        j.current = str(id);
        save(this.dir, j);
        const p = j.list.find(x => x.id === j.current);
        return this.restart('Wechsle zu ' + (p.label || p.name || 'neuem Konto') + ' …' + (p.pin ? ' (PIN nötig)' : ''));
    }
    remove(id) {
        const j = this.data(), p = j.list.find(x => x.id === str(id));
        if (!p) throw new UserError('Konto nicht gefunden.');
        if (p.id === j.current) throw new UserError('Das aktive Konto kann nicht entfernt werden – erst zu einem anderen wechseln.');
        if (p.id === 'main') throw new UserError('Das erste Konto bleibt erhalten (dort liegen deine bisherigen Daten).');
        this.needOwner();
        if (p.role === 'owner' && j.list.filter(x => x.role === 'owner').length < 2) throw new UserError('Der letzte Verwalter kann nicht entfernt werden.');
        for (const f of [p.file, p.file + '.tmp', p.file + '.chat']) { try { fs.unlinkSync(path.join(this.dir, f)); } catch (e) { /* schon weg */ } }
        j.list = j.list.filter(x => x !== p);
        save(this.dir, j);
        try { if (this.app.vaccounts) this.app.vaccounts.dropProfile(p.id); } catch (e) { /* 9.9.4: gespeicherte VRChat-Konten des Profils (Sitzung, Passwort) sofort mit entfernen */ }
        return Object.assign(this.list(), { msg: 'Konto „' + (p.label || p.name || p.id) + '“ und seine Daten auf diesem Gerät entfernt.' });
    }
    /** Verwalter: Name, Rolle, Kinder/Jugend und ausgeblendete Gruppen eines Profils */
    set(input) {
        const me = this.needOwner();
        const j = this.data(), p = j.list.find(x => x.id === str(input.id));
        if (!p) throw new UserError('Konto nicht gefunden.');
        const n = Object.assign({}, p);
        if (input.label !== undefined) n.label = input.label;
        if (input.role !== undefined) { if (!ROLES.includes(str(input.role))) throw new UserError('Unbekannte Rolle.'); n.role = str(input.role); }
        if (input.kids !== undefined) n.kids = input.kids === true || input.kids === '1';
        if (input.hide !== undefined) { let h = input.hide; if (typeof h === 'string') h = h ? h.split(',') : []; n.hide = Array.isArray(h) ? h.map(str) : []; }
        if (n.kids && n.role === 'owner') throw new UserError('Ein Verwalter-Profil kann nicht eingeschränkt sein.');
        const restricting = (n.kids && !p.kids) || (n.role === 'guest' && p.role !== 'guest') || n.hide.some(g => !p.hide.includes(g));
        if (restricting && !me.pin) throw new UserError('Bitte zuerst dein eigenes Profil mit einer PIN schützen – sonst könnte man die Einschränkung einfach umgehen.');
        if (p.id === me.id && n.role !== 'owner' && j.list.filter(x => x.role === 'owner').length < 2) throw new UserError('Es muss immer ein Verwalter-Profil geben.');
        Object.assign(p, norm(n));
        save(this.dir, j);
        return Object.assign(this.list(), { msg: 'Gespeichert.' });
    }
    /** eigene PIN setzen/ändern (alte PIN nötig, wenn schon eine gesetzt ist) */
    async pinSet(input) {
        const j = this.data(), p = j.list.find(x => x.id === j.current);
        if (p.pin && !(await this.tryPin(j, p, input.old))) throw new UserError('Die bisherige PIN stimmt nicht.');
        p.pin = await hashPin(input.pin);
        p.fails = 0; p.until = 0;
        save(this.dir, j);
        this.unlocked = true;
        return Object.assign(this.list(), { msg: '\uE026 PIN gespeichert. Dieses Profil startet ab jetzt gesperrt.' });
    }
    async pinClear(input) {
        const j = this.data(), p = j.list.find(x => x.id === j.current);
        if (!p.pin) return Object.assign(this.list(), { msg: 'Keine PIN gesetzt.' });
        if (!(await this.tryPin(j, p, input.old))) throw new UserError('Die PIN stimmt nicht.');
        if (p.role === 'owner' && j.list.some(x => x.kids || x.role === 'guest')) throw new UserError('Solange es Kinder- oder Gast-Profile gibt, braucht das Verwalter-Profil eine PIN.');
        delete p.pin;
        save(this.dir, j);
        return Object.assign(this.list(), { msg: 'PIN entfernt.' });
    }
    /** Verwalter: PIN eines Kinder- oder Gast-Profils zurücksetzen (nie die eines anderen Erwachsenen) */
    pinReset(id) {
        this.needOwner();
        const j = this.data(), p = j.list.find(x => x.id === str(id));
        if (!p) throw new UserError('Konto nicht gefunden.');
        if (p.id === j.current) throw new UserError('Die eigene PIN bitte über „PIN ändern“ ändern.');
        if (!p.kids && p.role !== 'guest') throw new UserError('Nur die PIN von Kinder- oder Gast-Profilen kann zurückgesetzt werden.');
        delete p.pin; p.fails = 0; p.until = 0;
        save(this.dir, j);
        return Object.assign(this.list(), { msg: 'PIN zurückgesetzt.' });
    }
    /** PIN prüfen mit Wartezeit nach Fehlversuchen (zählt dauerhaft in profiles.json) */
    async tryPin(j, p, pin) {
        if (p.until > Date.now()) throw new UserError('Zu viele falsche Versuche – bitte ' + Math.ceil((p.until - Date.now()) / 1000) + ' s warten.');
        const ok = await checkPin(p.pin, pin);
        if (ok) { p.fails = 0; p.until = 0; }
        else { p.fails++; const w = backoff(p.fails); p.until = w ? Date.now() + w : 0; }
        save(this.dir, j);
        return ok;
    }
    async unlock(pin) {
        const j = this.data(), p = j.list.find(x => x.id === j.current);
        if (!p.pin) { this.unlocked = true; return Object.assign(this.list(), { msg: '' }); }
        if (!(await this.tryPin(j, p, pin))) throw new UserError('Falsche PIN.');
        this.unlocked = true;
        return Object.assign(this.list(), { msg: '\uE027 Entsperrt.' });
    }
    lock() {
        if (!this.me().pin) throw new UserError('Erst eine PIN festlegen.');
        this.unlocked = false;
        return Object.assign(this.list(), { msg: '\uE026 Gesperrt.' });
    }
    async action(act, input) {
        switch (act) {
            case 'prof_list': return this.list();
            case 'prof_add': return this.add(input);
            case 'prof_switch': return this.switchTo(input.id);
            case 'prof_remove': return this.remove(input.id);
            case 'prof_set': return this.set(input);
            case 'prof_unlock': return await this.unlock(input.pin);
            case 'prof_lock': return this.lock();
            case 'prof_pin_set': return await this.pinSet(input);
            case 'prof_pin_clear': return await this.pinClear(input);
            case 'prof_pin_reset': return this.pinReset(input.id);
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

/** 3.4.1: Freischalt-Schlüssel gelten für alle Konten dieser App – einmal eintragen reicht (verschlüsselt gespeichert, geprüft wird je Konto) */
function sharedKeys(dir) { try { return (load(dir).keys || []).filter(k => typeof k === 'string').slice(0, 20); } catch (e) { return []; } }
function setSharedKey(dir, enc, remove) {
    if (!dir) return;
    const j = load(dir);
    j.keys = (j.keys || []).filter(k => k !== enc);
    if (!remove && enc) j.keys.unshift(enc);
    j.keys = j.keys.slice(0, 20);
    try { save(dir, j); } catch (e) { /* egal */ }
}

module.exports = { Profiles, load, save, migrate, currentFile, applySeed, sharedKeys, setSharedKey, hashPin, checkPin, backoff, GROUPS, KIDS_HIDE, NEVER_BLOCK, MAX };
