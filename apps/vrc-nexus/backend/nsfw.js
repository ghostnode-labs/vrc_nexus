'use strict';
/*
 * 🔞 NSFW-Bereich & Admin:
 *  - Besitzer: nur ein VRChat-Konto (im Code steht nur der SHA-256 der User-ID) bekommt Admin & Dashboard-Funktionen.
 *  - Freischalt-Schlüssel (NXK1): der Besitzer erzeugt sie (Ed25519-unterschrieben), jeder Schlüssel gilt nur für EINE VRChat-User-ID.
 *    Andere Apps prüfen die Unterschrift mit dem öffentlichen Schlüssel des Besitzers (TRUSTED) – fälschen oder weitergeben geht nicht.
 *    Seit 3.0 NUR noch für Rollen (Supporter, Moderator) – NXK1 schaltet KEIN NSFW mehr frei.
 *  - NSFW-Freigabe (seit 3.0): nur mit „Verified 18+“ (VRChat-Altersstatus, serverseitig geprüft über das Nexus-Konto, account.js)
 *    UND bewusst eingeschaltetem NSFW-Schalter. Das gilt für alle, auch für den Besitzer.
 *  - Werkzeuge: Panik-Knopf, Privat-Modus, SFW/NSFW-Avatarpaare, Grenzen-Karte, 18+-Instanz.
 * Inhalte (Bilder/Texte) bringt die App bewusst nicht mit – nur Werkzeuge.
 */
const crypto = require('crypto');
const { str, int, cut, arr, now, UserError } = require('./util');

/** SHA-256 der VRChat-User-ID des Besitzers (die ID selbst steht nicht im Code) */
const OWNER_HASH = '23e799d90cf62600203499e3f4d2712bb1a016e71dac64718b2c7d8267b2789e';
/** öffentliche Schlüssel (Ed25519, SPKI/DER base64), mit denen Freischalt-Schlüssel unterschrieben sein dürfen */
const TRUSTED = [
    'MCowBQYDK2VwAyEAg3Ejm0ec/StudDQryGwNGNr55UKQT3EQYvdPhL3dvo4=',   // Besitzer, erzeugt am 15.11.2026
];
/** 9.0: öffentliche Schlüssel der GhostNode-Webseite (Ed25519, SPKI/DER base64) – Schlüssel, die im Admin-Bereich der Webseite ausgestellt werden.
 *  Gleiche Liste wie NW_SERVER_TRUSTED auf der Webseite (inc/modules/nexuswarn.php). Server-Schlüssel gelten nie für das Besitzer-Konto
 *  und nie mit „mod“ (Moderator-Rechte stellt nur die Besitzerin hier in der App aus) – das prüft check().
 *  Normalfall ist das Zertifikat der Besitzerin (NXS1, siehe certState): die Besitzer-App bestätigt den Schlüssel der Webseite (Fingerabdruck),
 *  unterschreibt ein Zertifikat (2 Jahre) mit dem Besitzer-Schlüssel, die Webseite verteilt es, jede App prüft es selbst mit TRUSTED.
 *  Diese feste Liste ist nur eine zusätzliche Möglichkeit (gilt unabhängig vom Zertifikat).
 *  Wechsel: neuen Server-Schlüssel erzeugen („ghostnode update“ nach Löschen/Ersetzen der Schlüsseldatei) → Besitzerin bestätigt ihn in der App
 *  (ersetzt das alte Zertifikat) → alte Web-Schlüssel auf der Webseite neu ausstellen; Zurückziehen in der App wirkt nach dem nächsten Abgleich (≤ 6 h). */
const SERVER_TRUSTED = [];
/** 9.0: Zertifikat für den Server-Schlüssel */
const CERT_PURPOSE = 'nexus-lic', CERT_DAYS = 730, SPKI_ED25519 = '302a300506032b6570032100';
/** Fingerabdruck eines öffentlichen Schlüssels (SHA-256 über SPKI/DER, erste 16 Bytes) – gleich wie auf der Webseite (nl_fingerprint) */
const fingerprint = spki => { const d = Buffer.from(str(spki), 'base64'); return d.length ? crypto.createHash('sha256').update(d).digest('hex').slice(0, 32).toUpperCase().match(/.{4}/g).join(' ') : ''; };
const spkiOk = spki => { const d = Buffer.from(str(spki), 'base64'); return d.length === 44 && d.subarray(0, 12).toString('hex') === SPKI_ED25519 && Buffer.from(d).toString('base64') === str(spki); };
/** Bereiche, die mit der NSFW-Freigabe (Verified 18+ + Schalter) gemeinsam frei werden */
const FEATURES = { nsfw: 'NSFW-Werkzeuge', toys: 'Spielzeug-Steuerung (Intiface)', remote: 'Handy-Fernbedienung' };
/** Rollen, die ein NXK1-Schlüssel vergeben kann (keine Altersfreigabe!) */
const ROLES = { supporter: 'Supporter', mod: 'Moderator', creator: 'Creator', beta: 'Beta-Tester' };   // 5.6: Creator und Beta dazu
/** 8.4: rein optische Tags (Abzeichen) – geben KEINE Rechte und keine Altersfreigabe; Rechte gibt es nur über ROLES (z. B. „mod“).
 *  „Besitzer/Besitzerin“ ist bewusst KEIN Tag: das bleibt allein der Owner-Lock (OWNER_HASH). */
const TAGS = { vip: 'VIP', partner: 'Partner', event: 'Event-Team', artist: 'Künstler:in', translator: 'Übersetzer:in', dev: 'Entwickler:in', streamer: 'Streamer:in', og: 'Early Supporter' };   // 9.0: vier neue
const ALL_TAGS = Object.assign({}, ROLES, TAGS);
const NOT_ISSUABLE = /^(owner|besitzer|besitzerin|admin|root)$/i;
/** Tags (Rollen + optische Tags) aus einem Schlüssel-Inhalt, nur bekannte */
const tagsOf = p => [...new Set(arr(p && p.f).map(str).filter(f => ALL_TAGS[f]))];
const b64u = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const hashId = id => crypto.createHash('sha256').update(str(id)).digest('hex');
const DEF = { safe_avatar: '', pairs: [], yes: '', maybe: '', no: '', panic_avatar: true, panic_chat: true, panic_private: true, panic_toys: true, group: '', panic_we: 'off', panic_we_profile: '', panic_we_back: '', panic_we_path: '' };

class Nsfw {
    constructor(app, crypt) { this.app = app; this.crypt = crypt; this.private = false; this.trusted = TRUSTED.slice(); this.serverTrusted = SERVER_TRUSTED.slice(); }
    acc() { return this.app.vrc.account(); }
    myId() { const a = this.acc(); return a ? str(a.vrc_id) : ''; }
    isOwner(id) { const u = id || this.myId(); return !!u && (process.env.NEXUS_OWNER_HASH || OWNER_HASH) === hashId(u); }
    cfg() { try { return Object.assign({}, DEF, JSON.parse(this.app.db.setting('nsfw_cfg', '{}'))); } catch (e) { return Object.assign({}, DEF); } }

    // ---------- Schlüssel des Besitzers ----------
    ownerKey() {
        try { const k = JSON.parse(this.crypt.decrypt(this.app.db.setting('nsfw_owner_key', '')) || 'null'); return k && k.priv ? k : null; } catch (e) { return null; }
    }
    makeOwnerKey() {
        if (!this.isOwner()) throw new UserError('Nur für den Besitzer.');
        if (this.ownerKey()) throw new UserError('Es gibt schon ein Schlüsselpaar.');
        const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
        const k = { pub: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'), priv: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'), at: now() };
        this.app.db.setSetting('nsfw_owner_key', this.crypt.encrypt(JSON.stringify(k)));
        return k.pub;
    }
    keys() { const k = this.ownerKey(), l = this.trusted.slice(); if (k && this.isOwner() && !l.includes(k.pub)) l.push(k.pub); return l; }

    // ---------- Freischalt-Schlüssel ----------
    sign(payload, prefix = 'NXK1') {
        const k = this.ownerKey();
        if (!k) throw new UserError('Erst ein Schlüsselpaar erzeugen.');
        const body = b64u(JSON.stringify(payload));
        const priv = crypto.createPrivateKey({ key: Buffer.from(k.priv, 'base64'), format: 'der', type: 'pkcs8' });
        return prefix + '.' + body + '.' + b64u(crypto.sign(null, Buffer.from(body), priv));
    }
    // ---------- 9.0: Zertifikat der Besitzerin für den Schlüssel der Webseite ----------
    /** nur Besitzerin: Zertifikat für einen öffentlichen Server-Schlüssel unterschreiben */
    signCert(pub) {
        if (!this.isOwner()) throw new UserError('Nur für den Besitzer.');
        if (!spkiOk(pub)) throw new UserError('Ungültiger öffentlicher Schlüssel der Webseite.');
        if (this.keys().includes(str(pub))) throw new UserError('Das ist ein Besitzer-Schlüssel, kein Schlüssel der Webseite.');
        const t = now();
        return this.sign({ v: 1, pub: str(pub), iat: t, exp: t + CERT_DAYS * 86400, purpose: CERT_PURPOSE }, 'NXS1');
    }
    /** Zertifikat prüfen: Unterschrift mit einem Besitzer-Schlüssel (TRUSTED), Zweck, Ablauf, Ed25519-SPKI */
    verifyCert(cert) {
        const m = /^NXS1\.([\w-]+)\.([\w-]+)$/.exec(str(cert).trim());
        if (!m || str(cert).length > 2000) return { ok: false, pub: '', reason: 'Zertifikat der Webseite beschädigt.' };
        let p; try { p = JSON.parse(unb64u(m[1]).toString('utf8')) || {}; } catch (e) { return { ok: false, pub: '', reason: 'Zertifikat der Webseite beschädigt.' }; }
        const pub = str(p.pub);
        const signed = this.keys().some(k => { try { return crypto.verify(null, Buffer.from(m[1]), crypto.createPublicKey({ key: Buffer.from(k, 'base64'), format: 'der', type: 'spki' }), unb64u(m[2])); } catch (e) { return false; } });
        if (!signed) return { ok: false, pub, reason: 'Das Zertifikat der Webseite ist nicht von der Besitzerin unterschrieben.' };
        if (int(p.v) !== 1 || p.purpose !== CERT_PURPOSE || !spkiOk(pub)) return { ok: false, pub, reason: 'Das Zertifikat der Webseite ist ungültig.' };
        if (!int(p.exp) || int(p.exp) <= now()) return { ok: false, pub, reason: 'Das Zertifikat für den Schlüssel der Webseite ist abgelaufen – die Besitzerin muss ihn neu bestätigen.' };
        return { ok: true, pub, iat: int(p.iat), exp: int(p.exp), reason: '' };
    }
    /** zwischengespeichertes Zertifikat (kommt alle 6 h mit der Sperrliste) */
    certState() {
        let c; try { c = JSON.parse(this.app.db.setting('lic_server_cert', '{}')) || {}; } catch (e) { c = {}; }
        const hint = spkiOk(c.hint) ? str(c.hint) : '';   // nur für verständliche Fehlermeldungen – gibt nie Vertrauen
        if (c.revoked) return { ok: false, pub: str(c.pub), hint, reason: 'Die Besitzerin hat den Schlüssel der Webseite zurückgezogen.', revoked: true };
        if (!str(c.cert)) return { ok: false, pub: '', hint, reason: 'Der Schlüssel der Webseite ist (noch) nicht von der Besitzerin bestätigt.' };
        return Object.assign(this.verifyCert(c.cert), { hint });
    }
    /** Antwort der Webseite (a=revoked / a=sync) übernehmen: Zertifikat, zurückgezogen oder keins */
    storeCert(d) {
        if (!d || (!('server_cert' in d) && !('server_cert_revoked' in d))) return;   // ältere Webseite: Stand behalten
        const prev = this.certState();
        let v = {};
        if (d.server_cert_revoked) v = { revoked: true, pub: prev.pub || prev.hint };
        else if (typeof d.server_cert === 'string' && d.server_cert && d.server_cert.length <= 2000) v = { cert: d.server_cert };
        if (spkiOk(d.server_pub)) v.hint = str(d.server_pub);
        this.app.db.setSetting('lic_server_cert', JSON.stringify(v));
        this.accessMemo = null;
    }
    /** Schlüssel prüfen → Inhalt oder Fehlertext */
    check(token, uid) {
        const m = /^NXK1\.([\w-]+)\.([\w-]+)$/.exec(str(token).trim());
        if (!m) return { error: 'Das ist kein VRC-Nexus-Freischalt-Schlüssel.' };
        const ver = pub => { try { return crypto.verify(null, Buffer.from(m[1]), crypto.createPublicKey({ key: Buffer.from(pub, 'base64'), format: 'der', type: 'spki' }), unb64u(m[2])); } catch (e) { return false; } };
        let by = this.keys().some(ver) ? 'owner' : '';
        if (!by && this.serverTrusted.some(ver)) by = 'server';   // 9.0: auf der Webseite ausgestellt (fest angeheftet)
        if (!by) {   // 9.0: Schlüssel der Webseite, von der Besitzerin per Zertifikat bestätigt
            const cs = this.certState();
            if (cs.ok && ver(cs.pub)) by = 'server';
            else if ([cs.pub, cs.hint].some(k => k && spkiOk(k) && ver(k))) return { error: 'Schlüssel der Webseite nicht gültig: ' + (cs.ok ? 'Der Schlüssel der Webseite ist (noch) nicht von der Besitzerin bestätigt.' : cs.reason) };
        }
        const ok = !!by;
        if (!ok) return { error: 'Unterschrift ungültig – der Schlüssel stammt nicht vom Besitzer (oder diese App-Version kennt seinen Schlüssel noch nicht).' };
        let p;
        try { p = JSON.parse(unb64u(m[1]).toString('utf8')); } catch (e) { return { error: 'Schlüssel beschädigt.' }; }
        if (!p.uid || str(p.uid).toLowerCase() !== str(uid).toLowerCase()) return { error: 'Dieser Schlüssel gehört zu einem anderen VRChat-Konto.' };
        // 9.0: Server-Schlüssel der Webseite: nie Moderator-Rechte, nie für das Besitzer-Konto (Owner-Lock bleibt allein beim OWNER_HASH)
        if (by === 'server' && (arr(p.f).includes('mod') || this.isOwner(str(p.uid)))) return { error: 'Unterschrift ungültig – die Webseite darf diesen Schlüssel nicht ausstellen.' };   // 3.4.2: je Schlüssel genau ein Konto (Supporter/Moderator)
        if (p.exp && p.exp < now()) return { error: 'Der Schlüssel ist abgelaufen.' };
        if (this.revoked().includes(p.id)) return { error: 'Der Schlüssel wurde gesperrt.' };
        return { payload: p, by };
    }
    revokedLocal() { try { return JSON.parse(this.app.db.setting('nsfw_revoked', '[]')) || []; } catch (e) { return []; } }
    /** 5.6: eigene Sperren + Sperrliste der Webseite (gilt in jeder App, nicht nur beim Besitzer) */
    revoked() { const l = this.revokedLocal(); return this.app.license ? l.concat(this.app.license.remote().ids) : l; }
    myToken() {
        try { const t = this.crypt.decrypt(this.app.db.setting('nsfw_token', '')) || ''; if (t) return t; } catch (e) { /* weiter */ }
        // 3.4.1 Multiaccount: Schlüssel aus einem anderen Konto dieser App, wenn er (auch) für dieses VRChat-Konto gilt
        const uid = this.myId(), dir = this.app.tools && this.app.tools.userData;
        if (!uid || !dir) return '';
        if (this.app.profiles && this.app.profiles.restricted()) return '';   // 9.4: Kinder-/Jugendprofil bekommt keine geteilten Schlüssel
        for (const enc of require('./profiles').sharedKeys(dir)) {
            let t = ''; try { t = this.crypt.decrypt(enc) || ''; } catch (e) { continue; }
            if (t && !this.check(t, uid).error) return t;
        }
        return '';
    }
    /** Was ist für das eingeloggte Konto freigeschaltet? */
    /** Rollen aus dem NXK1-Schlüssel (Supporter/Moderator) */
    roles() {
        const uid = this.myId();
        if (!uid) return { key: false, roles: [], reason: '' };
        if (this.isOwner(uid)) return { key: true, roles: Object.keys(ROLES), tags: ['owner'], exp: 0 };
        const t = this.myToken();
        if (!t) return { key: false, roles: [], tags: [], reason: '' };
        const r = this.check(t, uid);
        if (r.error) return { key: false, roles: [], tags: [], reason: r.error };
        // Rechte NUR aus ROLES (optische Tags zählen hier nie mit)
        return { key: true, roles: arr(r.payload.f).filter(f => ROLES[f]), tags: tagsOf(r.payload), exp: int(r.payload.exp), note: str(r.payload.n) };
    }
    /** Was ist für das eingeloggte Konto freigeschaltet? NSFW nur mit Verified 18+ + Schalter (account.js) */
    /** 5.1.1: wird bei jeder OSC-Nachricht und 4×/s von der Spielzeug-Schleife gefragt → 1 s zwischenspeichern
     *  (sonst jedes Mal entschlüsseln, Schlüsseldateien lesen und die Signatur prüfen) */
    access() {
        const uid = this.myId(), m = this.accessMemo;
        if (m && m.uid === uid && Date.now() - m.at < 1000) return Object.assign({}, m.v, { features: m.v.features.slice(), roles: m.v.roles.slice(), tags: m.v.tags.slice() });
        const v = this.accessNow();
        this.accessMemo = { uid, at: Date.now(), v };
        return Object.assign({}, v, { features: v.features.slice(), roles: v.roles.slice(), tags: v.tags.slice() });
    }
    accessNow() {
        const uid = this.myId();
        if (!uid) return { owner: false, unlocked: false, features: [], roles: [], tags: [], reason: 'Nicht bei VRChat angemeldet.' };
        const owner = this.isOwner(uid), k = this.roles();
        const age = this.app.account ? this.app.account.age() : { connected: false, verified: false, nsfw_on: false, age_until: 0 };
        const kids = !!(this.app.profiles && this.app.profiles.restricted());   // 9.4: im Kinder-/Jugendprofil ist 18+ unmöglich – unabhängig von Verified 18+
        const unlocked = age.verified && age.nsfw_on && !kids;
        const reason = unlocked ? '' : kids ? 'Kinder-/Jugendprofil – 18+ ist hier nicht möglich.' : !age.connected ? 'Nexus-Konto nicht verbunden.' : !age.verified ? 'Kein gültiger „Verified 18+“-Status – 18+ wird nur auf deinem GhostNode-Profil bestätigt.' : 'NSFW ist ausgeschaltet.';
        return { owner, unlocked, features: unlocked ? Object.keys(FEATURES) : [], roles: k.roles, tags: (k.tags || []).slice(), key: k.key, mod: k.roles.includes('mod'), supporter: k.roles.includes('supporter'),
            verified18: age.verified, nsfw_on: age.nsfw_on, connected: age.connected, exp: age.age_until, reason, key_reason: k.reason || '' };
    }
    /** Schlüssel für Online-Dienste (Warnliste): eigener Freischalt-Schlüssel – die Besitzerin unterschreibt sich einen kurzlebigen selbst */
    serviceToken() {
        const uid = this.myId();
        if (!uid) return '';
        if (this.isOwner(uid)) {
            const k = this.ownerKey();
            if (!k) return '';
            return this.sign({ v: 1, id: 'own' + crypto.randomBytes(4).toString('hex'), uid, f: ['mod'], iat: now(), exp: now() + 900 });
        }
        const t = this.myToken();
        return t && !this.check(t, uid).error ? t : '';
    }
    /**
     * 9.4 Plugin-Schnittstelle (für Plugins 2.0): darf Plugin `pluginId` das 18+-Recht `perm` jetzt nutzen?
     * Rechte: 'nsfw.state' | 'nsfw.toys' | 'nsfw.events' (backend/nsfwhub.js PLUGIN_PERMS). Prüft: Plugin geprüft (plugins.reviewed),
     * Recht beim Plugin erteilt (plugins.has), Verified 18+ + NSFW, kein Privat-Modus, keine Panik, gemeinsame Grenzen „Plugins“ an,
     * Einverständnis „Plugins“ und die Erlaubnis je Plugin in der 18+-Zentrale. Vor JEDEM 18+-Aufruf eines Plugins fragen (nicht zwischenspeichern).
     * Spielzeug-Befehle eines Plugins laufen danach über die normalen Wege – Höchst-Stärke, Stopp und Panik gelten dort.
     */
    pluginAllowed(pluginId, perm) { return !!(this.app.nsfwhub && this.app.nsfwhub.pluginAllowed(pluginId, perm)); }
    /** wie pluginAllowed, mit Grund → { ok, why, text } */
    pluginGate(pluginId, perm) { return this.app.nsfwhub ? this.app.nsfwhub.pluginGate(pluginId, perm) : { ok: false, why: 'hub', text: 'Nicht verfügbar.' }; }
    need(f) { const a = this.access(); if (!a.unlocked || (f && !a.features.includes(f))) throw new UserError('Nicht freigeschaltet.'); return a; }

    // ---------- Admin: Schlüssel erzeugen, Liste, sperren ----------
    /** 3.4: Rechte-Protokoll (nur lokal beim Besitzer, letzte 300 Einträge) */
    permLog() { try { return JSON.parse(this.app.db.setting('nsfw_permlog', '[]')) || []; } catch (e) { return []; } }
    logPerm(what, detail) { const l = this.permLog(); l.unshift({ at: now(), what: cut(str(what), 60), detail: cut(str(detail), 200) }); this.app.db.setSetting('nsfw_permlog', JSON.stringify(l.slice(0, 300))); }
    issued() { try { return JSON.parse(this.app.db.setting('nsfw_issued', '[]')) || []; } catch (e) { return []; } }
    /** 8.4: Liste für die Oberfläche – ohne die (verschlüsselt gemerkten) Schlüssel selbst */
    issuedPublic() {
        const web = this.webKeys(), byId = new Map(web.map(w => [w.id, w]));
        const out = this.issued().map(e => {
            const o = Object.assign({}, e); delete o.tok; o.has_tok = !!e.tok; o.deliver = this.deliverable(e);
            const w = byId.get(e.id);
            if (w) { Object.assign(o, { f: w.f, exp: w.exp, name: w.name || o.name, note: w.note, revoked: w.revoked || !!e.revoked, web: true, has_tok: true, deliver: !w.revoked }); if (w.replaced_by) o.replaced_by = w.replaced_by; byId.delete(e.id); }
            return o;
        });
        // 9.0: auf der Webseite ausgestellte Schlüssel (nur Inhalt, kommt beim Abgleich) – Verwaltung dort, hier nur Ansicht + Sperren
        for (const w of byId.values()) out.push(Object.assign({}, w, { web: true, has_tok: true, deliver: !w.revoked && !arr(w.f).includes('mod') }));
        return out.sort((a, b) => int(b.iat) - int(a.iat));
    }
    /** 9.0: Schlüssel, die auf der Webseite verwaltet werden (vom letzten Abgleich, ohne die Schlüssel selbst) */
    webKeys() {
        let l; try { l = JSON.parse(this.app.db.setting('lic_web_keys', '[]')); } catch (e) { l = []; }
        const loc = new Set(this.revokedLocal());
        return arr(l).filter(w => w && /^[0-9a-z]{4,40}$/.test(str(w.id))).map(w => ({ id: str(w.id), uid: str(w.uid), name: cut(str(w.name), 60), f: arr(w.f).map(str).filter(f => ALL_TAGS[f]),
            iat: int(w.iat), exp: int(w.exp), note: cut(str(w.note), 80), revoked: !!w.revoked || loc.has(str(w.id)), replaced_by: str(w.replaced_by), ext: int(w.ext), by: cut(str(w.by), 80) }));
    }
    setWebKeys(list) { this.app.db.setSetting('lic_web_keys', JSON.stringify(arr(list).slice(0, 1000))); }
    isWebKey(id) { return this.webKeys().some(w => w.id === str(id)); }
    /** 8.4: automatisch zustellbar? Moderator-Schlüssel NIE (Nexus-Konten sind ohne VRChat-Nachweis – die Rechte-Rolle bleibt Handarbeit) */
    deliverable(e) { return !!e && !e.revoked && !arr(e.f).includes('mod'); }
    /** 8.4: gespeicherten Schlüssel eines Eintrags (nur Besitzerin, für den Abgleich) */
    issuedToken(e) { try { return e && e.tok ? str(this.crypt.decrypt(e.tok)) : ''; } catch (x) { return ''; } }
    /** 9.0: öffentlicher Schlüssel der Webseite (vom letzten Abgleich) und ob diese App ihn kennt */
    serverKeyInfo() {
        const pub = str(this.app.db.setting('lic_server_pub', ''));
        let base = ''; try { base = (process.env.NEXUS_LIC_BASE || process.env.NEXUS_ACCT_BASE || require('./servers').nexus()).replace(/\/+$/, ''); } catch (e) { base = ''; }
        const cs = this.certState(), certOk = cs.ok && !!pub && cs.pub === pub;
        return { pub, fp: fingerprint(pub), known: !!pub && (this.serverTrusted.includes(pub) || certOk), pinned: this.serverTrusted.length, cert_ok: certOk, cert_exp: cs.ok ? cs.exp : 0, cert_pub_fp: fingerprint(cs.pub), cert_reason: cs.ok ? (certOk ? '' : 'Zertifikat gilt für einen anderen Schlüssel.') : cs.reason, cert_revoked: !!cs.revoked,
            admin_url: /^https:\/\//.test(base) ? base + '/admin.php?tab=nx_lic' : '' };
    }
    async issue(input) {
        if (!this.isOwner()) throw new UserError('Nur für den Besitzer.');
        const uid = str(input.uid).trim().replace(/^.*\/(usr_[0-9a-f-]{36}).*$/i, '$1');
        if (!/^(?:usr_[0-9a-f-]{36}|[0-9a-z]{10})$/i.test(uid)) throw new UserError('Bitte eine VRChat-User-ID (usr_…) oder einen Profil-Link angeben.');
        const raw = arr(String(input.features || 'supporter').split(',')).map(x => x.trim()).filter(Boolean);
        if (raw.some(x => NOT_ISSUABLE.test(x))) throw new UserError('„Besitzer/Besitzerin“ ist kein vergebbares Tag – das bleibt fest an das Besitzer-Konto gebunden.');
        if (this.isOwner(uid)) throw new UserError('Das Besitzer-Konto braucht keine Tags.');
        const f = [...new Set(raw.filter(x => ALL_TAGS[x]))];
        if (!f.length) throw new UserError('Mindestens eine Rolle wählen (Supporter, Moderator, Creator oder Beta-Tester) oder ein Tag.');
        const l = this.issued();
        const old = input.replace ? l.find(x => x.id === str(input.replace)) : null;
        if (input.replace && this.isWebKey(input.replace)) throw new UserError('Dieser Schlüssel wird auf der Webseite verwaltet – Tags dort ändern (Admin → \uE028 Lizenzen & Tags).');
        if (input.replace && !old) throw new UserError('Alter Eintrag nicht gefunden.');
        if (old && old.uid.toLowerCase() !== uid.toLowerCase()) throw new UserError('Beim Bearbeiten bleibt die Person gleich.');
        let name = cut(str(input.name).trim(), 60) || (old ? old.name : '');
        if (!name) { try { const u = await this.app.tools.call('GET', '/users/' + encodeURIComponent(uid)); name = str(u && u.displayName); } catch (e) { /* ohne Namen */ } }
        const days = int(input.days);
        const payload = { v: 1, id: crypto.randomBytes(6).toString('hex'), uid, f, iat: now(), exp: days > 0 ? now() + days * 86400 : 0, n: cut(str(input.note), 80) };
        const token = this.sign(payload);
        l.unshift({ id: payload.id, uid, name, f: payload.f, iat: payload.iat, exp: payload.exp, note: payload.n, revoked: false, tok: this.crypt.encrypt(token) });
        if (old) {   // 8.4: Bearbeiten = neu ausstellen, der alte Schlüssel wird gesperrt (Sperre gilt über die Webseite überall)
            old.revoked = true; old.replaced_by = payload.id;
            const r = new Set(this.revokedLocal()); r.add(old.id);
            this.app.db.setSetting('nsfw_revoked', JSON.stringify([...r]));
            this.accessMemo = null;
        }
        this.logPerm(old ? 'Tags geändert' : 'Schlüssel erzeugt', (name || uid) + ' · ' + f.join(', ') + (old ? ' (ersetzt ' + old.id + ')' : ''));
        this.app.db.setSetting('nsfw_issued', JSON.stringify(l.slice(0, 500)));
        if (this.app.license) this.app.license.autoSync();   // 5.6: bei der Webseite eintragen (8.4: inkl. Schlüssel zur Zustellung)
        const entry = this.issuedPublic()[0];
        return { token, entry, deliver: entry.deliver, msg: (old ? 'Tags für ' : 'Schlüssel für ') + (name || uid) + (old ? ' geändert.' : ' erzeugt.') + (entry.deliver ? ' Wird beim nächsten Abgleich automatisch zugestellt.' : ' Moderator-Schlüssel bitte selbst weitergeben (kopiert).') };
    }
    revoke(id, on) {
        if (!this.isOwner()) throw new UserError('Nur für den Besitzer.');
        const l = this.issued(), e = l.find(x => x.id === str(id));
        if (!e || this.isWebKey(id)) {   // 9.0: Webseiten-Schlüssel: sperren geht auch hier (gilt nach dem Abgleich überall), entsperren nur auf der Webseite
            const w = this.webKeys().find(x => x.id === str(id));
            if (!w && !e) throw new UserError('Nicht gefunden.');
            if (on === false) throw new UserError('Auf der Webseite gesperrte Schlüssel bitte dort entsperren (Admin → \uE028 Lizenzen & Tags).');
            if (e) { e.revoked = true; this.app.db.setSetting('nsfw_issued', JSON.stringify(l)); }
            const r = new Set(this.revokedLocal()); r.add(str(id));
            this.app.db.setSetting('nsfw_revoked', JSON.stringify([...r]));
            this.logPerm('Schlüssel gesperrt', ((w || e).name || (w || e).uid) + ' · ' + str(id) + ' (Webseite)');
            this.accessMemo = null;
            if (this.app.license) this.app.license.autoSync();
            return { items: this.issuedPublic() };
        }
        e.revoked = on !== false;
        this.app.db.setSetting('nsfw_issued', JSON.stringify(l));
        const r = new Set(this.revokedLocal()); if (e.revoked) r.add(e.id); else r.delete(e.id);
        this.logPerm(e.revoked ? 'Schlüssel gesperrt' : 'Schlüssel entsperrt', (e.name || e.uid) + ' · ' + e.id);
        this.app.db.setSetting('nsfw_revoked', JSON.stringify([...r]));
        this.accessMemo = null;
        if (this.app.license) this.app.license.autoSync();   // 5.6: Sperre gilt dann überall
        return { items: this.issuedPublic() };
    }
    /** 5.6: Schlüssel verlängern – gleiche ID (Sperren gelten weiter), neues Ablaufdatum, neuer Schlüssel zum Weitergeben */
    extend(id, days) {
        if (!this.isOwner()) throw new UserError('Nur für den Besitzer.');
        if (this.isWebKey(id)) throw new UserError('Dieser Schlüssel wird auf der Webseite verwaltet – dort verlängern (Admin → \uE028 Lizenzen & Tags).');
        const l = this.issued(), e = l.find(x => x.id === str(id));
        if (!e) throw new UserError('Nicht gefunden.');
        if (e.revoked) throw new UserError('Gesperrte Schlüssel erst entsperren.');
        const d = int(days);
        const base = e.exp && e.exp > now() ? e.exp : now();
        const exp = d > 0 ? base + d * 86400 : 0;
        const token = this.sign({ v: 1, id: e.id, uid: e.uid, f: e.f, iat: now(), exp, n: cut(str(e.note), 80) });
        e.exp = exp; e.ext = (e.ext || 0) + 1; e.tok = this.crypt.encrypt(token);   // 8.4: neuer Schlüssel wird beim Abgleich zugestellt
        this.app.db.setSetting('nsfw_issued', JSON.stringify(l));
        this.logPerm('Schlüssel verlängert', (e.name || e.uid) + ' · ' + (exp ? new Date(exp * 1000).toISOString().slice(0, 10) : 'unbegrenzt'));
        if (this.app.license) this.app.license.autoSync();
        const items = this.issuedPublic();
        return { token, entry: items.find(x => x.id === e.id), items, msg: this.deliverable(e) ? 'Verlängert – der neue Schlüssel wird ' + (e.name || e.uid) + ' beim nächsten Abgleich automatisch zugestellt.' : 'Verlängert – neuen Schlüssel an ' + (e.name || e.uid) + ' schicken (der alte gilt bis zu seinem Datum weiter).' };
    }

    // ---------- Werkzeuge ----------
    saveCfg(c) {
        const cur = this.cfg(), av = v => (/^avtr_[0-9a-f-]{36}$/i.test(str(v).trim()) ? str(v).trim() : '');
        const n = Object.assign({}, cur);
        if (c.safe_avatar !== undefined) n.safe_avatar = av(c.safe_avatar);
        if (c.pairs !== undefined) { let p = c.pairs; if (typeof p === 'string') { try { p = JSON.parse(p); } catch (e) { p = []; } } n.pairs = arr(p).map(x => ({ name: cut(str(x.name), 40), sfw: av(x.sfw), nsfw: av(x.nsfw) })).filter(x => x.sfw && x.nsfw).slice(0, 20); }
        for (const k of ['yes', 'maybe', 'no']) if (c[k] !== undefined) n[k] = cut(str(c[k]).replace(/\s+/g, ' ').trim(), 200);
        for (const k of ['panic_avatar', 'panic_chat', 'panic_private', 'panic_toys']) if (c[k] !== undefined) n[k] = c[k] === true || c[k] === '1' || c[k] === 'true';
        // 4.3: Wallpaper Engine im Panik-Knopf
        if (c.panic_we !== undefined) n.panic_we = require('./wallpaper').MODES.includes(str(c.panic_we)) ? str(c.panic_we) : 'off';
        for (const k of ['panic_we_profile', 'panic_we_back']) if (c[k] !== undefined) n[k] = cut(str(c[k]).replace(/["\r\n]/g, '').trim(), 60);
        if (c.panic_we_path !== undefined) { const v = cut(str(c.panic_we_path).replace(/["\r\n]/g, '').trim(), 400); if (v && !/\.exe$/i.test(v)) throw new UserError('Bitte den Pfad zu wallpaper64.exe eintragen.'); n.panic_we_path = v; }
        if (c.group !== undefined) n.group = /^grp_[0-9a-f-]{36}$/i.test(str(c.group).trim()) ? str(c.group).trim() : '';
        this.app.db.setSetting('nsfw_cfg', JSON.stringify(n));
        return n;
    }
    async selectAvatar(id) { await this.app.tools.call('PUT', '/avatars/' + encodeURIComponent(id) + '/select'); }
    /** 9.0: Panik gerade aktiv (Privat-Modus oder Panik in den letzten 30 Minuten, bis zur Entwarnung)? Automatische Avatar-Wechsel warten dann. */
    panicActive() { return !!this.private || (!!this.panicAt && Date.now() - this.panicAt < 30 * 60000); }
    /** Panik: sicherer Avatar, Chatbox aus, Privat-Modus, Spielzeug stopp */
    async panic(opts = {}) {
        this.panicAt = Date.now();
        try { if (this.app.dance) this.app.dance.stop('panic'); } catch (e) { /* 9.5.1: Tanz-Tracker sofort aus – darf die Panik nie aufhalten */ }
        try { if (this.app.avatartest) this.app.avatartest.stop('panic'); if (this.app.exprec) this.app.exprec.stopAll(); } catch (e) { /* darf die Panik nie aufhalten */ }   // 9.3: Test-Bank/Ausdrücke sofort aus
        try { if (this.app.nsfwkreativ) this.app.nsfwkreativ.halt('panic'); } catch (e) { /* darf die Panik nie aufhalten */ }   // 9.3: Test-Modus, Kompatibilitäts-Test, Aufnahme sofort aus
        try { if (this.app.plugins) this.app.plugins.onPanic(); } catch (e) { /* darf die Panik nie aufhalten */ }   // 9.4: Plugins verlieren das Recht 🔞 sofort
        try { if (this.app.together) this.app.together.onPanic(); } catch (e) { /* 9.9: Event-Modus endet mit der Panik – darf sie nie aufhalten */ }
        try { if (this.app.pipeline) this.app.pipeline.onPanic(); } catch (e) { /* 9.9.4: Live-Verbindung bis zur Entwarnung getrennt – darf die Panik nie aufhalten */ }
        // Voice 2.0 (6.1): ZUERST und synchron – Mikro aus, 18+-Sprachkanal verlassen (Einstellung „trennen“ zusätzlich); darf die Panik nie aufhalten
        let v2 = ''; if (this.app.voice2) { try { v2 = this.app.voice2.onPanic() || ''; } catch (e) { v2 = ''; } }
        try { if (this.app.oscshare) this.app.oscshare.stop('panic'); if (this.app.osctools) this.app.osctools.stopPlay(); } catch (e) { /* 9.3: geteilte Szenen und OSC-Wiedergabe sofort aus – darf die Panik nie aufhalten */ }
        try { this.app.captureBlock(true); } catch (e) { /* Aufnahme-Puffer verwerfen (9.3) – darf die Panik nie aufhalten */ }
        let vpw = 0; try { if (this.app.vaccounts) vpw = this.app.vaccounts.panic(); } catch (e) { /* 9.9.4: gespeicherte VRChat-Passwörter löschen – darf die Panik nie aufhalten */ }
        const c = this.cfg(), done = v2 ? [v2] : [];
        // Empfang ZUERST aus: solange die Geräte noch antworten, darf kein neuer Befehl mehr durchkommen
        let tr = false; try { if (this.app.toyremote) { tr = !!this.app.toyremote.cfg().recv_on; if (tr) this.app.toyremote.panic(); } } catch (e) { /* darf die Panik nie aufhalten */ }
        let g18 = null, g18on = false; try { if (this.app.g18remote) { g18on = !!this.app.g18remote.cfg().recv_on; g18 = Promise.resolve(this.app.g18remote.panic()).catch(() => {}); } } catch (e) { /* darf die Panik nie aufhalten */ }   // Ghost18 E6
        if (vpw) done.push('gespeicherte VRChat-Passwörter gelöscht');
        if (!opts.remote && this.app.lansync) Promise.resolve().then(() => this.app.lansync.panicOut()).catch(() => {});   // 8.2: andere gekoppelte PCs stoppen mit
        if (opts.remote) done.push('ausgelöst von einem gekoppelten PC');
        if (this.app.nsfwsafe) this.app.nsfwsafe.log('panik', 'ausgelöst');   // 6.7: lokales Protokoll
        if (this.app.smarthome) Promise.resolve(this.app.smarthome.onPanic()).catch(() => {});   // 8.0.1: Panik-Licht
        if (c.panic_toys && this.app.toys) { await this.app.toys.stopAll().catch(() => {}); done.push('Spielzeug gestoppt'); }
        else if (this.app.toys && this.app.toys.scenes && this.app.toys.scenes.run) { this.app.toys.scenes.stop(); await this.app.toys.stopAll().catch(() => {}); done.push('Szene beendet'); }   // 6.2: laufende Szene endet immer
        if (tr) done.push('Fernsteuerung aus');
        if (g18) await g18;
        if (g18on) done.push('Ghost18-Fernsteuerung aus');
        if (c.panic_private) { this.private = true; done.push('Privat-Modus an'); }
        if (c.panic_chat) {
            const g = this.app.game; g.suppressRotator = true;
            if (this.app.chatmods && this.app.chatmods.cfg().on) await this.app.chatmods.action('cm_save', { on: '0', quiet: '1' }).catch(() => {});
            await g.osc.chatbox('', false).catch(() => {}); done.push('Chatbox leer & aus');
        }
        if (c.panic_avatar && c.safe_avatar) { await this.selectAvatar(c.safe_avatar).catch(e => done.push('\uE01E Avatar: ' + e.message)); done.push('sicherer Avatar'); }
        if (c.panic_we && c.panic_we !== 'off') { try { const m = await this.we().panic(c); if (m) done.push(m); } catch (e) { done.push('\uE01E Wallpaper: ' + e.message); } }
        if (this.app.studio) { try { const m = this.app.studio.onPanic(); if (m) done.push(m); } catch (e) { /* darf die Panik nie aufhalten */ } }   // 9.3: Stream-Overlays sofort leer
        if (this.app.obs) { const m = await this.app.obs.onPanic(); if (m) done.push(m); }   // 5.0
        if (this.app.tools.rpc) this.app.tools.rpc.setActivity(null);
        return { ok: true, msg: '\uE01E Panik: ' + done.join(' · '), private: this.private };
    }
    /** 5.3: Panik wie der Knopf oben im Client – Panik-Aktionen UND NSFW am Nexus-Konto aus (Uhr, Handy, Client gleich).
     *  Ist der Server nicht erreichbar, wird NSFW lokal aus gemerkt, damit die Freischaltung trotzdem sofort weg ist. */
    async panicFull() {
        const r = await this.panic();
        let off = 'NSFW aus';
        try { await this.app.account.action('acct_nsfw', { on: '0' }); }
        catch (e) {
            const c = this.app.account.current && this.app.account.current();
            if (c && c.account) this.app.account.save(Object.assign({}, c.account, { nsfw_on: false }));
            off = 'NSFW lokal aus (Server: ' + e.message + ')';
        }
        this.accessMemo = null;
        if (this.app.tools && this.app.tools.nsfwOffUi) { try { this.app.tools.nsfwOffUi(); } catch (e) { /* Oberfläche zu */ } }
        return Object.assign(r, { msg: r.msg + ' · ' + off, nsfw_off: true });
    }
    we() { if (!this.app.wallpaper) { const { Wallpaper } = require('./wallpaper'); this.app.wallpaper = new Wallpaper(this.app); } return this.app.wallpaper; }
    /** 4.3: Entwarnung – Privat-Modus aus, Chatbox-Rotation wieder frei, Wallpaper zurück */
    async allClear() {
        const c = this.cfg(), done = [];
        this.panicAt = 0;
        if (this.private) { this.private = false; done.push('Privat-Modus aus'); }
        if (this.app.game.suppressRotator) { this.app.game.suppressRotator = false; done.push('Chatbox-Rotation frei'); }
        if (c.panic_we && c.panic_we !== 'off') { try { const m = await this.we().restore(c); if (m) done.push(m); } catch (e) { done.push('\uE01E Wallpaper: ' + e.message); } }
        return { ok: true, msg: '\uE01F Entwarnung' + (done.length ? ': ' + done.join(' · ') : ''), private: this.private };
    }
    async toggleAvatar(i) {
        const c = this.cfg(), p = c.pairs[int(i)];
        if (!p) throw new UserError('Avatar-Paar nicht gefunden.');
        const acc = this.acc(), me = str(acc && acc.me && acc.me.currentAvatar);
        const cur = me === p.sfw || me === p.nsfw ? me : this.curAv || me;   // VRChat-Stand, sonst zuletzt selbst gewählt
        const to = cur === p.nsfw ? p.sfw : p.nsfw;
        await this.selectAvatar(to);
        this.curAv = to;
        if (acc && acc.me) acc.me.currentAvatar = to;
        return { ok: true, msg: (to === p.nsfw ? '18+ ' : '\uE06E ') + (p.name || 'Avatar') + ' – ' + (to === p.nsfw ? 'NSFW' : 'SFW'), nsfw: to === p.nsfw };
    }
    boundariesText() {
        const c = this.cfg();
        const t = [c.yes && '🟢 ' + c.yes, c.maybe && '🟡 ' + c.maybe, c.no && '🔴 ' + c.no].filter(Boolean).join('\n');
        if (!t) throw new UserError('Erst die Grenzen-Karte ausfüllen.');
        return Array.from(t).slice(0, 144).join('');
    }

    state() {
        const a = this.access(), c = this.cfg();
        const out = { access: a, private: this.private, features: FEATURES, roles: ROLES, tags: TAGS, priv_hide: this.app.nsfwsafe ? !!this.app.nsfwsafe.cfg().private2.hide_ui : false };
        if (a.owner) { const k = this.ownerKey(); Object.assign(out, { owner_key: k ? k.pub : '', key_known: !!(k && TRUSTED.includes(k.pub)), issued: this.issuedPublic(), permlog: this.permLog().slice(0, 50), lic_synced: int(this.app.db.setting('lic_synced', '0')), server_key: this.serverKeyInfo() }); }
        if (!a.unlocked) return out;
        if (this.app.nsfwhub) { const h = this.app.nsfwhub, o = h.load(); out.hub = { consent: Object.fromEntries(Object.keys(require('./nsfwhub').FEATS).map(f => [f, h.consentOk(f, o)])), pending: o.pending.length, allow: o.limits.allow }; }   // 9.4: Einverständnis-Abfrage vor der ersten Nutzung
        Object.assign(out, { cfg: c, current_avatar: str(this.acc() && this.acc().me && this.acc().me.currentAvatar), toys: this.app.toys ? this.app.toys.status() : null, tremote: this.app.toyremote ? this.app.toyremote.status() : null, g18r: this.app.g18remote ? this.app.g18remote.status() : null, remote: this.app.remote ? this.app.remote.status() : null });
        return out;
    }
    async action(act, input) {
        this.accessMemo = null;
        switch (act) {
            case 'nsfw_state': return this.state();
            case 'nsfw_unlock': {
                const uid = this.myId();
                if (!uid) throw new UserError('Erst bei VRChat anmelden.');
                const t = str(input.token).trim();
                if (!t) { const old = this.app.db.setting('nsfw_token', ''); if (old) require('./profiles').setSharedKey(this.app.tools && this.app.tools.userData, old, true); this.app.db.setSetting('nsfw_token', ''); return Object.assign(this.state(), { msg: 'Schlüssel entfernt.' }); }
                const r = this.check(t, uid);
                if (r.error) throw new UserError(r.error);
                const enc = this.crypt.encrypt(t);
                this.app.db.setSetting('nsfw_token', enc);
                require('./profiles').setSharedKey(this.app.tools && this.app.tools.userData, enc);   // 3.4.1: gilt auch in den anderen Konten dieser App
                return Object.assign(this.state(), { msg: '\uE028 Schlüssel gespeichert: ' + (tagsOf(r.payload).map(f => ALL_TAGS[f]).join(', ') || 'keine Rolle') + '.' });
            }
        }
        // ab hier nur freigeschaltet
        if (act.startsWith('nsfw_admin_')) {
            if (!this.isOwner()) throw new UserError('Nur für den Besitzer.');
            switch (act) {
                case 'nsfw_admin_keypair': { const pub = this.makeOwnerKey(); return Object.assign(this.state(), { pub, msg: 'Schlüsselpaar erzeugt.' }); }
                case 'nsfw_admin_issue': return Object.assign(await this.issue(input), { items: this.issuedPublic() });
                case 'nsfw_admin_revoke': return this.revoke(input.id, input.on !== '0');
                case 'nsfw_admin_extend': return this.extend(input.id, input.days);
                case 'nsfw_admin_check': { const r = this.check(input.token, str(input.uid)); return r.error ? { ok: false, msg: r.error } : { ok: true, msg: '\uE00C gültig für ' + r.payload.uid, payload: r.payload }; }
            }
        }
        // 9.4: Panik geht IMMER – auch ohne Freischaltung (Verstärkung, nie Schwächung: stoppt Spielzeug, schaltet NSFW aus)
        if (act === 'nsfw_panic') return await this.panic();
        if (act === 'nsfw_panic_full') return await this.panicFull();
        this.need('nsfw');
        switch (act) {
            case 'nsfw_cfg': return Object.assign(this.state(), { cfg: this.saveCfg(input), msg: 'Gespeichert.' });
            case 'nsfw_panic': return await this.panic();   // interne Panik-Aktionen; alle Panik-KNÖPFE rufen seit 8.3.3 nsfw_panic_full (NSFW aus)
            case 'nsfw_panic_full': return await this.panicFull();
            case 'nsfw_allclear': return await this.allClear();
            case 'nsfw_private': { const want = input.on === undefined ? !this.private : input.on === '1' || input.on === true; if (this.app.nsfwsafe) this.app.nsfwsafe.setPrivate(want); else this.private = want; /* 6.7: Auto-Aus & Neustart */ if (this.private && this.app.tools.rpc) this.app.tools.rpc.setActivity(null); return { ok: true, private: this.private, msg: this.private ? '\uE05D Privat-Modus an' : 'Privat-Modus aus' }; }
            case 'nsfw_avatar': return await this.toggleAvatar(input.i);
            case 'nsfw_chat': {
                const t = cut(str(input.text).replace(/\s+/g, ' ').trim(), 144);
                if (!t) throw new UserError('Kein Text.');
                if (this.private) throw new UserError('\uE05D Privat-Modus ist an – Chatbox gesperrt.');
                await this.app.game.osc.chatbox(t, input.sound !== '0'); return { ok: true, msg: '\uE03F In die Chatbox geschickt.', text: t };
            }
            case 'nsfw_consent': { const t = '💬 Alles okay für dich? 🟢 weiter · 🟡 langsamer · 🔴 stopp'; await this.app.game.osc.chatbox(t, true); return { ok: true, msg: '🤝 Nachfrage geschickt.', text: t }; }
            case 'nsfw_boundaries': { const t = this.boundariesText(); await this.app.game.osc.chatbox(t, true); return { ok: true, msg: 'Grenzen-Karte in die Chatbox geschickt.', text: t }; }
            case 'nsfw_instance': {
                const st = this.app.game.state, world = str(input.world) || st.worldId;
                if (!/^wrld_/.test(world)) throw new UserError('Du bist in keiner Welt – Welt-ID angeben.');
                const c = this.cfg(), group = input.kind === 'group';
                if (group && !c.group) throw new UserError('Erst eine 18+-Gruppe (grp_…) eintragen.');
                return await this.app.post({ act: 'instance_create', world, type: group ? 'group' : 'invite', group: c.group, access: 'members', age_gate: group ? '1' : '', invite_me: '1', region: str(input.region || 'eu') }, {});
            }
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { Nsfw, OWNER_HASH, TRUSTED, SERVER_TRUSTED, CERT_PURPOSE, CERT_DAYS, fingerprint, FEATURES, ROLES, TAGS, ALL_TAGS, tagsOf, hashId };
