'use strict';
/*
 * 9.4 🔞 18+-Zentrale (Aktionen „n18_…“) – EIN Ort für alles, was alle 18+-Funktionen gemeinsam betrifft:
 *  • Gemeinsame Grenzen (max. Stärke, Grenze für Fernsteuerung, an/aus je Funktion, Panik-Aktionen) – gelten in Spielzeug,
 *    Fernsteuerung, Uhr, Handy, Stream Deck, Chatbox, Sammlung, Kreativ, Sprache und Plugins (gate(), cap()).
 *  • Einverständnis je Funktion (Erklärung + bewusste Zustimmung vor der ersten Nutzung, jederzeit widerrufbar). Der Router
 *    (app.js → guard()) lässt 18+-Aktionen erst danach durch; Sicherheits-Aktionen (Panik, Stopp, Safeword, Ampel, Status) nie gesperrt.
 *  • Abgleich zwischen den eigenen Geräten NUR über den vorhandenen Ende-zu-Ende-Abgleich (settingsync.js, Schlüssel „x:nsfw_hub“) –
 *    der Server sieht nur Zufallsdaten. Ein anderes Gerät darf Grenzen nur SENKEN (bzw. sicherer machen); alles, was lockert,
 *    wartet hier als „Vorschlag“ auf die Bestätigung an diesem Gerät. Standard: nur lokal (Abgleich aus).
 *  • „Streng lokal“: 18+-Daten verlassen das Gerät nie – kein Abgleich, und die Cloud-Sicherung lässt alle 18+-Einträge weg.
 *  • Ein-Klick-Privat: Privat-Modus hier + gekoppelte PCs (Heimnetz), Uhr (liest den Stand), Handy (über die PC-Kopplung)
 *    und die Webseite (Konto-Schalter „privat“, blendet dort 18+ aus) – breitet sich aus wie die Panik; beendet wird je Gerät.
 *  • Plugin-Schnittstelle (nur Prüfung, gebaut wird sie in Plugins 2.0): pluginAllowed(id, perm) – siehe PLUGIN_PERMS.
 *  • Sicherheits-Prüfung (selfCheck), Geräte-Kompatibilität (compat), Export (verschlüsselte Datei) und Löschen aller 18+-Daten.
 * Alles nur mit Verified 18+ (Webseite) + NSFW-Schalter; nie Inhalte, nur Werkzeuge. Details nur in CHANGELOG-NSFW.md.
 */
const crypto = require('crypto');
const os = require('os');
const { str, int, cut, UserError } = require('./util');
const Z = require('./zeichen');

/** Funktionen mit eigener Einwilligung (v = Fassung des Textes; neue Fassung → neu fragen) */
const FEATS = {
    basis: { icon: '18+', label: '18+-Bereich', v: 1, text: 'Werkzeuge für Erwachsene: Avatar-Paare, Grenzen-Karte, 18+-Instanzen, Panik-Knopf. Nexus bringt keine Inhalte mit. Deine Einstellungen bleiben verschlüsselt auf diesem Gerät.' },
    toys: { icon: '\uE05C', label: 'Spielzeug-Steuerung', v: 1, text: 'Nexus steuert deine Geräte über Intiface (lokal), auf Wunsch abhängig von Avatar, Puls oder Mustern. Die gemeinsame Höchst-Stärke gilt immer. STOPP, Panik, Safeword und Ampel Rot halten sofort an.' },
    remote: { icon: '\uE03D', label: 'Partner-Fernsteuerung', v: 1, text: 'Personen auf deiner Freigabeliste dürfen deine Geräte steuern – nur signiert, nur mit Verified 18+ auf beiden Seiten und nie stärker als deine Fernsteuer-Grenze. Jeder Befehl wird lokal protokolliert. Du beendest es jederzeit.' },
    phone: { icon: '\uE05B', label: 'Handy-Fernbedienung', v: 1, text: 'Ein Link mit eigenem Schlüssel erlaubt deinem Handy im Heimnetz Panik, Stopp, Privat-Modus und Spielzeug. Nur du kennst den Link; ein neuer Schlüssel macht alte Links ungültig.' },
    watch: { icon: '\uE02A', label: 'Nexus Watch', v: 1, text: 'Gekoppelte Uhren bekommen die 18+-Freigabe nur, wenn du sie überträgst. Jede Panik nimmt sie wieder weg. Panik, Safeword und Stopp gehen an der Uhr immer.' },
    streamdeck: { icon: '\uE03B', label: 'Stream Deck 18+', v: 1, text: 'Das zweite Stream-Deck-Plugin darf 18+-Tasten nutzen – mit dem Zugangsschlüssel „\uE027 Alles“. Ohne Freigabe zeigen die Tasten nur „gesperrt“.' },
    media: { icon: '\uE043', label: 'Sammlung & Bilder', v: 1, text: 'Deine eigene 18+-Sammlung und 18+-Bilder in Nexus Pulse. Nie im Privat-Modus, nie in Benachrichtigungen; Panik blendet sofort alles aus.' },
    kreativ: { icon: '\uE03C', label: 'Kreativ-Werkzeuge', v: 1, text: 'Avatar-Check, Test-Modus, Muster-Pakete und Aufnahmen für Creator. Pakete werden streng geprüft; Stärken nie über deiner Grenze.' },
    voice: { icon: '\uE04B', label: '18+-Sprachkanäle', v: 1, text: '18+-Sprachräume sind nur mit Freigabe sichtbar. Panik schaltet zuerst dein Mikro stumm und verlässt sie.' },
    chatbox: { icon: '\uE03F', label: '18+-Texte in der Chatbox', v: 1, text: 'Grenzen-Karte, Nachfrage und eigene Texte gehen sichtbar für alle in der Instanz in die VRChat-Chatbox. Im Privat-Modus ist das gesperrt.' },
    plugins: { icon: '\uE05E', label: 'Plugins mit 18+-Zugriff', v: 1, text: 'Geprüfte Plugins dürfen – nur wenn du es je Plugin erlaubst – den 18+-Stand lesen oder Spielzeug innerhalb deiner Grenzen steuern. Panik und Stopp gehen immer vor.' },
    sync: { icon: '\uE00D', label: 'Abgleich der 18+-Einstellungen', v: 1, text: 'Grenzen und Einwilligungen werden Ende-zu-Ende-verschlüsselt mit deinen anderen Geräten abgeglichen (Server sieht nur Zufallsdaten). Andere Geräte dürfen Grenzen nur senken; Lockern bestätigst du hier.' },
};
/** an/aus je Funktion in den gemeinsamen Grenzen (Plugins standardmäßig aus) */
const ALLOW = ['toys', 'remote', 'phone', 'watch', 'streamdeck', 'media', 'kreativ', 'voice', 'chatbox', 'plugins'];
const NUMS = { max_level: [0, 100], remote_max: [0, 100] };
const PANIC = ['panic_toys', 'panic_chat', 'panic_private', 'panic_avatar'];
const DEF_LIMITS = () => ({ max_level: 100, remote_max: 60, allow: Object.fromEntries(ALLOW.map(k => [k, k !== 'plugins'])) });
/** Im Privat-Modus immer gesperrt (diskret): Inhalte und alles, was nach außen sichtbar ist */
const PRIVATE_BLOCK = new Set(['media', 'chatbox', 'plugins', 'voice', 'kreativ']);

/** Sicherheits- und Lese-Aktionen – nie durch Einwilligung/Grenzen gesperrt (die Module prüfen ihre Freigabe selbst) */
const SAFE = new Set(['nsfw_state', 'nsfw_unlock', 'nsfw_panic', 'nsfw_panic_full', 'nsfw_allclear', 'nsfw_private', 'nsfwx_safeword', 'nsfwx_private',
    'toys_stop', 'toys_consent', 'toys_scene_stop', 'toys_pattern_stop', 'toys_lab_group_stop', 'toys_disconnect', 'toys_lab_fade_now', 'nsfwk_halt', 'tremote_kick', 'tremote_safeword']);
/** Aktions-Präfix → Funktion (null = Schutz-Werkzeuge: Grenzen & Sicherheit, Fürsorge – brauchen keine eigene Einwilligung) */
const PREFIX = [['toys3_', 'toys'], ['toys_', 'toys'], ['tremote_', 'remote'], ['remote_', 'phone'], ['nsfwc_', 'media'], ['nsfwk_', 'kreativ'], ['sdadult_', 'streamdeck'], ['nsfwx_', null], ['nsfwt_', null], ['nsfw_', 'basis']];
const CHATBOX_ACTS = new Set(['nsfw_chat', 'nsfw_boundaries', 'nsfw_consent']);

/** 9.4 Plugin-Schnittstelle: Rechte, die ein Plugin in plugin.json anfragen kann (Plugins 2.0 trägt sie in PERMS ein). */
const PLUGIN_PERMS = {
    'nsfw.state': 'den 18+-Stand lesen (freigeschaltet, Privat-Modus, Ampel – keine Inhalte)',
    'nsfw.toys': 'Spielzeug steuern (immer innerhalb deiner Grenzen; Stopp/Panik gehen vor)',
    'nsfw.events': '18+-Ereignisse empfangen (Panik, Stopp, Ampel)',
};

/** Alles, was zu „deinen 18+-Daten“ gehört (Einstellungs-Schlüssel der lokalen Datenbank) – für Export, Löschen und „streng lokal“ */
const DATA_KEYS = ['nsfw_cfg', 'nsfw_safe', 'nsfw_care', 'nsfw_collection', 'nsfw_kreativ', 'nsfw_blocks', 'nsfw_private_persist', 'nsfw_hub',
    'toys_cfg', 'toys_scenes', 'toy_profiles', 'toy_recordings', 'toylab_cfg', 'toylab_stats', 'toyplay_cfg', 'toyremote_cfg', 'toyremote_inbox', 'toyremote_keys', 'remote_cfg', 'sd_adult', 'g18remote_cfg', 'g18_kinks', 'g18_kinks_v1'];
/** nie im Export (Rechte-/Besitzer-Schlüssel sind keine 18+-Daten und gehören nicht in eine Datei) */
const EXPORT_DENY = /^(nsfw_token|nsfw_owner_key|nsfw_issued|nsfw_permlog|nsfw_revoked|toyremote_keys)$/;

/** Mindest-Versionen für die Geräte-Kompatibilität */
const MIN = { watch: '9.4.0', buttplug: 3, streamdeck_adult: '2.0.0' };
const vcmp = (a, b) => { const x = str(a).split('.').map(int), y = str(b).split('.').map(int); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };

/** verschlüsselte Export-Datei (gleiches Format wie die Webseite: daten18.php) – PBKDF2-SHA256 (200 000) + AES-256-GCM */
const EXP_MAGIC = 'GN18', EXP_VER = 1, EXP_ITER = 200000;
function seal(obj, pass) {
    if (str(pass).length < 10) throw new UserError('Das Export-Passwort braucht mindestens 10 Zeichen.');
    const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12), key = crypto.pbkdf2Sync(str(pass), salt, EXP_ITER, 32, 'sha256');
    const head = Buffer.concat([Buffer.from(EXP_MAGIC, 'latin1'), Buffer.from([EXP_VER]), salt]);
    const c = crypto.createCipheriv('aes-256-gcm', key, iv); c.setAAD(head);
    const body = Buffer.concat([c.update(Buffer.from(JSON.stringify(obj), 'utf8')), c.final()]);
    return Buffer.concat([head, iv, c.getAuthTag(), body]);
}
function open(buf, pass) {
    const b = Buffer.isBuffer(buf) ? buf : Buffer.from(str(buf), 'base64');
    if (b.length < 49 || b.subarray(0, 4).toString('latin1') !== EXP_MAGIC || b[4] !== EXP_VER) throw new UserError('Keine 18+-Export-Datei.');
    const head = b.subarray(0, 21), salt = b.subarray(5, 21), iv = b.subarray(21, 33), tag = b.subarray(33, 49);
    const d = crypto.createDecipheriv('aes-256-gcm', crypto.pbkdf2Sync(str(pass), salt, EXP_ITER, 32, 'sha256'), iv); d.setAAD(head); d.setAuthTag(tag);
    try { return JSON.parse(Buffer.concat([d.update(b.subarray(49)), d.final()]).toString('utf8')); } catch (e) { throw new UserError('Falsches Passwort oder beschädigte Datei.'); }
}

class NsfwHub {
    constructor(app, crypt) { this.app = app; this.crypt = crypt; this.memo = null; this.timer = null; }
    // ---------- Speicher (verschlüsselt mit dem Geräteschlüssel) ----------
    load() {
        const raw = this.app.db.setting('nsfw_hub', '');
        if (this.memo && this.memo.raw === raw) return JSON.parse(this.memo.j);
        let o = {};
        try { o = raw ? JSON.parse(this.crypt.decrypt(raw) || '{}') || {} : {}; } catch (e) { o = {}; }
        const d = DEF_LIMITS(), l = o.limits || {};
        const out = {
            limits: { max_level: this.num('max_level', l.max_level, d.max_level), remote_max: this.num('remote_max', l.remote_max, d.remote_max), allow: Object.fromEntries(ALLOW.map(k => [k, l.allow && typeof l.allow[k] === 'boolean' ? l.allow[k] : d.allow[k]])) },
            consent: o.consent && typeof o.consent === 'object' ? o.consent : {}, sync_on: !!o.sync_on, strict_local: !!o.strict_local,
            pending: Array.isArray(o.pending) ? o.pending.slice(0, 40) : [], plugins: o.plugins && typeof o.plugins === 'object' ? o.plugins : {}, log: Array.isArray(o.log) ? o.log.slice(0, 60) : [],
            priv_all_at: int(o.priv_all_at), check: o.check || null, rev: int(o.rev), rejected: o.rejected && typeof o.rejected === 'object' ? o.rejected : {},
        };
        this.memo = { raw, j: JSON.stringify(out) };
        return out;
    }
    save(o) { const j = JSON.stringify(Z.klarAlles(o)), raw = this.crypt.encrypt(j); this.app.db.setSetting('nsfw_hub', raw); this.memo = { raw, j }; return o; }
    num(k, v, def) { const [lo, hi] = NUMS[k]; const n = v === undefined || v === null || v === '' ? def : int(v); return Math.max(lo, Math.min(hi, n)); }
    note(o, text) { o.log.unshift({ at: Date.now(), text: cut(str(text), 160) }); o.log = o.log.slice(0, 60); }
    /** lokale Änderung → neue Fassung (damit der Abgleich sie als neueste erkennt, auch wenn nur ein Vorschlag abgelehnt wurde) */
    changed() { try { const o = this.load(); o.rev = int(o.rev) + 1; this.save(o); require('./settingsync').SettingSync.changed(this.app, 'x:nsfw_hub'); } catch (e) { /* egal */ } }

    // ---------- Freigabe & Grenzen ----------
    unlocked() { try { return !!(this.app.nsfw && this.app.nsfw.access().unlocked); } catch (e) { return false; } }
    limits() { return this.load().limits; }
    consentOk(f, o = this.load()) { const c = o.consent[f]; return !!(FEATS[f] && c && c.v === FEATS[f].v && int(c.at) > 0); }
    /** darf Funktion f gerade laufen? → { ok, why: locked | private | limit | consent, text } */
    gate(f) {
        if (!FEATS[f]) return { ok: false, why: 'unknown', text: 'Unbekannte 18+-Funktion.' };
        if (!this.unlocked()) return { ok: false, why: 'locked', text: 'Nicht freigeschaltet.' };
        const o = this.load();
        if (PRIVATE_BLOCK.has(f) && this.app.nsfw.private) return { ok: false, why: 'private', text: '\uE05D Privat-Modus ist an.' };
        if (ALLOW.includes(f) && o.limits.allow[f] === false) return { ok: false, why: 'limit', text: '„' + FEATS[f].label + '“ ist in der 18+-Zentrale ausgeschaltet (gemeinsame Grenzen).' };
        if (!this.consentOk('basis', o) && f !== 'basis') return { ok: false, why: 'consent', text: 'Erst einwilligen: 18+-Zentrale → Einverständnis („' + FEATS.basis.label + '“).', feat: 'basis' };
        if (!this.consentOk(f, o)) return { ok: false, why: 'consent', text: 'Erst einwilligen: 18+-Zentrale → Einverständnis („' + FEATS[f].label + '“).', feat: f };
        return { ok: true, why: '', text: '' };
    }
    allowed(f) { return this.gate(f).ok; }
    /** gemeinsame Höchst-Stärke (0…1); src 'remote' zusätzlich die Fernsteuer-Grenze */
    cap(src) { const l = this.limits(); return Math.max(0, Math.min(1, (src === 'remote' ? Math.min(l.max_level, l.remote_max) : l.max_level) / 100)); }
    /** Router-Wächter (app.js): Einwilligung + gemeinsame Grenzen für 18+-Aktionen; gesperrte Konten lehnen die Module selbst ab */
    guard(act) {
        act = str(act);
        if (SAFE.has(act) || /_(state|status|get)$/.test(act) || act.startsWith('nsfw_admin_')) return;
        const p = PREFIX.find(([x]) => act.startsWith(x));
        if (!p || !p[1] || !this.unlocked()) return;
        for (const f of CHATBOX_ACTS.has(act) ? [p[1], 'chatbox'] : [p[1]]) {
            const g = this.gate(f);
            if (!g.ok && g.why !== 'private' && g.why !== 'locked') { const e = new UserError(g.text); e.consent = g.feat || ''; throw e; }
        }
    }

    // ---------- Einverständnis ----------
    consent(feats, on, device = '') {
        const o = this.load(), list = (Array.isArray(feats) ? feats : [feats]).map(str).filter(f => FEATS[f]);
        if (!list.length) throw new UserError('Unbekannte 18+-Funktion.');
        for (const f of list) {
            if (on) o.consent[f] = { at: Date.now(), v: FEATS[f].v, d: cut(str(device) || this.device(), 40) };
            else { o.consent[f] = { at: 0, v: FEATS[f].v, revoked: Date.now() }; this.onRevoke(f); }
            this.note(o, (on ? '\uE01F Einverständnis: ' : '↩ Widerrufen: ') + FEATS[f].label);
        }
        this.save(o); this.changed();
        return o;
    }
    /** Widerruf wirkt sofort: laufende Dinge dieser Funktion halten an (nie blockierend) */
    onRevoke(f) {
        const a = this.app;
        try {
            if ((f === 'toys' || f === 'basis') && a.toys) { if (a.toys.scenes) a.toys.scenes.stop(true); Promise.resolve(a.toys.stopAll()).catch(() => {}); }
            if ((f === 'remote' || f === 'basis' || f === 'toys') && a.toyremote) a.toyremote.panic();
            if ((f === 'remote' || f === 'basis' || f === 'toys') && a.g18remote) a.g18remote.panic();   // Ghost18 E6
            if ((f === 'kreativ' || f === 'basis') && a.nsfwkreativ) a.nsfwkreativ.halt('consent');
            if ((f === 'voice' || f === 'basis') && a.voice2 && a.voice2.onNsfwChange) a.voice2.onNsfwChange();
            if ((f === 'watch' || f === 'basis') && a.watch && a.watch.revokeAdult) a.watch.revokeAdult('manual');
        } catch (e) { /* Widerruf nie aufhalten */ }
    }

    // ---------- Grenzen lokal ändern (hier bestätigt – lockern erlaubt) ----------
    saveLimits(input) {
        const o = this.load(), l = o.limits;
        for (const k of Object.keys(NUMS)) if (input[k] !== undefined && input[k] !== '') l[k] = this.num(k, input[k], l[k]);
        for (const k of ALLOW) if (input['allow_' + k] !== undefined) l.allow[k] = input['allow_' + k] === true || input['allow_' + k] === '1';
        o.pending = o.pending.filter(p => !(p.key in input) && !(p.key.startsWith('allow.') && ('allow_' + p.key.slice(6)) in input));
        o.rejected = {};
        this.note(o, '\uE03B Grenzen geändert (hier)');
        this.save(o); this.changed();
        if (!l.allow.toys && this.app.toys) Promise.resolve(this.app.toys.stopAll()).catch(() => {});
        if (!l.allow.remote && this.app.toyremote) this.app.toyremote.panic();
        if (!l.allow.remote && this.app.g18remote) this.app.g18remote.panic();   // Ghost18 E6
        return o;
    }

    // ---------- Abgleich (über settingsync.js, Ende-zu-Ende) ----------
    device() { return str(os.hostname()).replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 40) || (this.app.mobile ? 'Handy' : 'PC'); }
    /** was settingsync für „x:nsfw_hub“ mitnimmt: Wert, 'skip' (hier nicht anfassen) oder null (nicht mehr teilen → einmal vom Server entfernen) */
    syncValue() {
        const o = this.load();
        if (o.strict_local || !o.sync_on) return null;
        if (!this.unlocked() || !this.consentOk('sync', o)) return 'skip';
        const c = this.app.nsfw ? this.app.nsfw.cfg() : {};
        return { v: 1, rev: o.rev, limits: o.limits, consent: Object.fromEntries(Object.keys(FEATS).map(f => [f, this.consentOk(f, o) ? 1 : 0])), panic: Object.fromEntries(PANIC.map(k => [k, c[k] !== false])) };
    }
    /** Stand eines anderen Geräts übernehmen: nur was sicherer macht, sofort; Lockern wartet auf Bestätigung hier → Anzahl Änderungen */
    applyRemote(v, device = '') {
        if (!v || typeof v !== 'object' || v.v !== 1) return 0;
        const o = this.load();
        if (o.strict_local || !o.sync_on || !this.unlocked() || !this.consentOk('sync', o)) return 0;
        let n = 0;
        const pend = (key, value, label) => {
            if (JSON.stringify(o.rejected[key]) === JSON.stringify(value) || o.pending.some(p => p.key === key && JSON.stringify(p.value) === JSON.stringify(value))) return;   // schon abgelehnt / schon vorgeschlagen
            o.pending = o.pending.filter(p => p.key !== key);
            o.pending.unshift({ key, value, label, device: cut(str(device), 40), at: Date.now() }); n++;
        };
        const rl = v.limits || {}, l = o.limits;
        for (const k of Object.keys(NUMS)) {
            if (rl[k] === undefined) continue;
            const x = this.num(k, rl[k], l[k]);
            if (x < l[k]) { l[k] = x; n++; this.note(o, '\uE006 ' + k + ' → ' + x + ' (von „' + cut(str(device), 30) + '“)'); o.pending = o.pending.filter(p => p.key !== k); }
            else if (x > l[k]) pend(k, x, k === 'max_level' ? 'Höchst-Stärke ' + x + ' %' : 'Fernsteuer-Grenze ' + x + ' %');
        }
        for (const k of ALLOW) {
            if (!rl.allow || typeof rl.allow[k] !== 'boolean') continue;
            if (!rl.allow[k] && l.allow[k]) { l.allow[k] = false; n++; this.note(o, '\uE006 ' + FEATS[k].label + ' aus (von „' + cut(str(device), 30) + '“)'); o.pending = o.pending.filter(p => p.key !== 'allow.' + k); }
            else if (rl.allow[k] && !l.allow[k]) pend('allow.' + k, true, FEATS[k].label + ' an');
        }
        for (const [f, on] of Object.entries(v.consent || {})) {   // Widerruf wandert mit; Zustimmung gibt man an jedem Gerät selbst
            if (FEATS[f] && !on && this.consentOk(f, o)) { o.consent[f] = { at: 0, v: FEATS[f].v, revoked: Date.now(), by: cut(str(device), 40) }; this.onRevoke(f); n++; this.note(o, '↩ ' + FEATS[f].label + ' widerrufen (von „' + cut(str(device), 30) + '“)'); }
        }
        const c = this.app.nsfw ? this.app.nsfw.cfg() : null, pv = v.panic || {}, turnOn = {};
        if (c) for (const k of PANIC) {
            if (typeof pv[k] !== 'boolean') continue;
            if (pv[k] && c[k] === false) turnOn[k] = '1';   // mehr Panik-Aktionen = sicherer → sofort
            else if (!pv[k] && c[k] !== false) pend('panic.' + k, false, 'Panik-Aktion „' + k.slice(6) + '“ aus');
        }
        if (Object.keys(turnOn).length) { this.app.nsfw.saveCfg(turnOn); n += Object.keys(turnOn).length; }
        if (n) { this.save(o); if (!l.allow.toys && this.app.toys) Promise.resolve(this.app.toys.stopAll()).catch(() => {}); }
        // gesenkte Werte gelten sofort (cap() liest jedes Mal) – laufende Stärke folgt beim nächsten Senden
        return n;
    }
    /** Vorschlag eines anderen Geräts annehmen (nur hier am Gerät – nie über Uhr/Handy) oder ablehnen */
    pendingDo(key, accept) {
        const o = this.load(), p = o.pending.find(x => x.key === str(key));
        if (!p) throw new UserError('Vorschlag nicht gefunden.');
        o.pending = o.pending.filter(x => x !== p);
        if (accept) {
            if (NUMS[p.key]) o.limits[p.key] = this.num(p.key, p.value, o.limits[p.key]);
            else if (p.key.startsWith('allow.') && ALLOW.includes(p.key.slice(6))) o.limits.allow[p.key.slice(6)] = true;
            else if (p.key.startsWith('panic.') && PANIC.includes(p.key.slice(6)) && this.app.nsfw) this.app.nsfw.saveCfg({ [p.key.slice(6)]: '0' });
            delete o.rejected[p.key];
            this.note(o, '\uE01F Übernommen: ' + p.label);
        } else { o.rejected[p.key] = p.value; this.note(o, '\uE00B Abgelehnt: ' + p.label); }
        this.save(o); this.changed();   // abgelehnt → der eigene (strengere) Stand wird beim nächsten Abgleich zum neuesten
        return o;
    }
    setPrivacy(input) {
        const o = this.load();
        if (input.strict_local !== undefined) o.strict_local = input.strict_local === true || input.strict_local === '1';
        if (input.sync_on !== undefined) {
            const on = input.sync_on === true || input.sync_on === '1';
            if (on && !this.consentOk('sync', o)) throw new UserError('Erst dem Abgleich der 18+-Einstellungen zustimmen (Einverständnis).');
            if (on && o.strict_local) throw new UserError('„Streng lokal“ ist an – dann bleibt alles auf diesem Gerät.');
            o.sync_on = on;
        }
        if (o.strict_local) o.sync_on = false;
        this.note(o, '\uE026 Privatsphäre: ' + (o.strict_local ? 'streng lokal' : o.sync_on ? 'Abgleich an (Ende-zu-Ende)' : 'nur lokal'));
        this.save(o); this.changed();
        return o;
    }
    strictLocal() { try { return this.load().strict_local; } catch (e) { return true; } }
    /** Cloud-Sicherung (cloudbackup.js): bei „streng lokal“ die Datenbank-Kopie ohne alle 18+-Einträge */
    backupBytes(bytes) {
        if (!this.strictLocal()) return bytes;
        const SQL = this.app.db.raw && this.app.db.raw.constructor;
        if (typeof SQL !== 'function') return bytes;
        const copy = new SQL(bytes);
        try {
            const st = copy.prepare('DELETE FROM settings WHERE key = ?');
            for (const k of DATA_KEYS) st.run([k]);
            st.free();
            return copy.export();
        } finally { copy.close(); }
    }

    // ---------- Ein-Klick-Privat (alle Geräte) ----------
    /** on: Privat-Modus hier + weitergeben (Heimnetz-PCs, PC vom Handy aus, Webseite); opts.remote = kam schon von woanders (nicht zurückschicken) */
    async privateAll(on = true, opts = {}) {
        const a = this.app, n = a.nsfw, done = [];
        if (!n) throw new UserError('Nicht verfügbar.');
        if (a.nsfwsafe) a.nsfwsafe.setPrivate(!!on); else n.private = !!on;
        if (on) {
            try { a.captureBlock(false); } catch (e) { /* egal */ }
            try { if (a.tools && a.tools.rpc) a.tools.rpc.setActivity(null); } catch (e) { /* egal */ }
            try { if (a.voice2 && a.voice2.onNsfwChange) a.voice2.onNsfwChange(); } catch (e) { /* egal */ }
            try { if (a.studio && a.studio.onPanic) a.studio.onPanic(); } catch (e) { /* Stream-Overlays leer */ }
            done.push('Privat-Modus an');
        } else done.push('Privat-Modus hier aus');
        const o = this.load(); o.priv_all_at = on ? Date.now() : o.priv_all_at; this.note(o, on ? '\uE05D Ein-Klick-Privat' + (opts.remote ? ' (von ' + opts.remote + ')' : '') : '\uE05D Privat hier beendet'); this.save(o);
        const out = [];
        if (on && opts.remote !== 'lan' && a.lansync) out.push(Promise.resolve().then(() => a.lansync.privateOut()).then(r => { if (r) done.push('Heimnetz-PCs'); }).catch(() => {}));
        if (on && opts.remote !== 'pc' && a.pclink && a.pclink.paired && a.pclink.paired()) out.push(Promise.resolve().then(() => a.pclink.act('n18_private_all', { from: 'phone' })).then(() => done.push('PC')).catch(() => {}));
        if (opts.remote !== 'web' && a.account && a.account.current && a.account.current()) out.push(Promise.resolve().then(() => a.account.setPrivate(!!on)).then(() => done.push(on ? 'Webseite' : 'Webseite wieder normal')).catch(() => {}));
        await Promise.race([Promise.all(out), new Promise(r => { const t = setTimeout(r, 4000); if (t.unref) t.unref(); })]);   // Privat ist hier sofort an – das Weitergeben darf nie aufhalten
        if (on && a.watch) done.push('Uhr');
        return { ok: true, private: n.private, msg: '\uE05D ' + done.join(' · ') };
    }
    /** Webseite meldet „privat“ (Konto-Abfrage) → hier übernehmen, nicht zurückschicken */
    fromWeb(acc) { if (acc && acc.private && this.app.nsfw && !this.app.nsfw.private) this.privateAll(true, { remote: 'web' }).catch(() => {}); }
    /** alle 2 min den Konto-Stand holen (nur freigeschaltet, nicht privat) – so kommen Panik/Privat von der Webseite oder vom Handy schnell an */
    start() {
        if (this.timer) return;
        this.timer = setInterval(() => {
            if (!this.unlocked() || (this.app.nsfw && this.app.nsfw.private) || !this.app.account || (this.app.energy && this.app.energy.skip && this.app.energy.skip('nsfwhub', 120000))) return;
            this.app.account.refresh(true).catch(() => {});
        }, 120000);
        if (this.timer.unref) this.timer.unref();
    }
    stop() { clearInterval(this.timer); this.timer = null; }

    // ---------- Plugins (Schnittstelle für Plugins 2.0) ----------
    /**
     * Darf Plugin `pluginId` das 18+-Recht `perm` (PLUGIN_PERMS) jetzt nutzen? → { ok, why, text }
     * Alle Bedingungen: bekanntes Recht · Plugin geprüft (plugins.reviewed(id) – Marktplatz-Prüfung/Signatur, Plugins 2.0) ·
     * Recht beim Installieren bestätigt (plugins.has) · hier je Plugin erlaubt (n18_plugin) · Funktion „plugins“ in den Grenzen an ·
     * Einverständnis „plugins“ · freigeschaltet · kein Privat-Modus · keine Panik in den letzten 30 min.
     */
    pluginGate(pluginId, perm) {
        const id = str(pluginId), p = str(perm), no = (why, text) => ({ ok: false, why, text });
        if (!PLUGIN_PERMS[p]) return no('perm', 'Unbekanntes 18+-Recht.');
        const pl = this.app.plugins;
        if (!pl || typeof pl.reviewed !== 'function' || !pl.reviewed(id)) return no('review', 'Plugin ist nicht geprüft.');
        if (typeof pl.has !== 'function' || !pl.has(id, p)) return no('grant', 'Recht beim Plugin nicht erteilt.');
        const g = this.gate('plugins');
        if (!g.ok) return no(g.why, g.text);
        if (this.app.nsfw.panicActive && this.app.nsfw.panicActive()) return no('panic', 'Nach einer Panik gesperrt (bis zur Entwarnung).');
        if (!(this.load().plugins[id] || []).includes(p)) return no('local', 'In der 18+-Zentrale für dieses Plugin nicht erlaubt.');
        return { ok: true, why: '', text: '' };
    }
    pluginAllowed(pluginId, perm) { try { return this.pluginGate(pluginId, perm).ok; } catch (e) { return false; } }
    pluginSet(id, perm, on) {
        id = cut(str(id), 80); perm = str(perm);
        if (!/^[\w.-]{2,80}$/.test(id) || !PLUGIN_PERMS[perm]) throw new UserError('Ungültig.');
        const o = this.load(), s = new Set(o.plugins[id] || []);
        if (on) s.add(perm); else s.delete(perm);
        if (s.size) o.plugins[id] = [...s]; else delete o.plugins[id];
        this.note(o, (on ? '\uE05E erlaubt: ' : '\uE05E entzogen: ') + id + ' · ' + perm);
        return this.save(o);
    }

    // ---------- Sicherheits-Prüfung ----------
    /** prüft ohne etwas auszulösen: Sperren, Privat-Modus, Panik-Empfänger, Weitergabe, Speicherorte → [{ id, ok, text }] */
    selfCheck() {
        const a = this.app, n = a.nsfw, out = [], add = (id, ok, text) => out.push({ id, ok: !!ok, text });
        // 1) jede Funktion ist ohne Freigabe zu – mit einem nachgestellten gesperrten Zustand prüfen
        const real = n.access;
        try {
            n.access = () => ({ unlocked: false, features: [] });
            const open1 = Object.keys(FEATS).filter(f => this.gate(f).ok);
            add('locked', !open1.length, open1.length ? 'Offen ohne Freigabe: ' + open1.join(', ') : 'Ohne Verified 18+ + NSFW ist jede 18+-Funktion gesperrt (' + Object.keys(FEATS).length + ').');
            const sd = a.sdadult ? a.sdadult.gate({ scope: 'all' }) : { ok: false };
            add('streamdeck', !sd.ok, 'Stream Deck 18+ ohne Freigabe gesperrt.');
            const tr = a.toyremote ? a.toyremote.allowed() : false;
            add('remote', !tr, 'Fernsteuerung ohne Freigabe gesperrt.');
            if (a.g18remote) add('remote18', !!a.g18remote.reason(true), 'Ghost18-Fernsteuerung ohne Freigabe gesperrt.');   // Ghost18 E6
        } finally { n.access = real; }
        // 2) Privat-Modus sperrt Inhalte
        const priv = n.private;
        try { n.private = true; const leak = [...PRIVATE_BLOCK].filter(f => this.gate(f).ok); add('private', !leak.length, leak.length ? 'Im Privat-Modus offen: ' + leak.join(', ') : 'Privat-Modus sperrt Sammlung, Chatbox, Sprache, Kreativ und Plugins.'); }
        finally { n.private = priv; }
        // 3) Panik erreicht alle Empfänger (nur vorhanden + aufrufbar, nichts wird ausgelöst)
        try { if (a.watch && a.watch.hookPanic) a.watch.hookPanic(); } catch (e) { /* egal */ }
        const recv = [['Spielzeug', a.toys && a.toys.stopAll], ['Fernsteuerung', a.toyremote && a.toyremote.panic], ['Ghost18-Fernsteuerung', a.g18remote ? a.g18remote.panic : true], ['Uhr (Freigabe weg)', a.watch ? n.panic.nxWatch : true], ['Heimnetz-PCs', a.lansync ? a.lansync.panicOut : true],
            ['Sprache', a.voice2 ? a.voice2.onPanic : true], ['Kreativ', a.nsfwkreativ && a.nsfwkreativ.halt], ['Stream-Overlays', a.studio ? a.studio.onPanic : true], ['OBS', a.obs ? a.obs.onPanic : true], ['Konto (NSFW aus)', a.account && a.account.action]];
        const miss = recv.filter(([, f]) => !f).map(([x]) => x);
        add('panic', !miss.length, miss.length ? 'Panik erreicht nicht: ' + miss.join(', ') : 'Panik erreicht ' + recv.length + ' Empfänger (Spielzeug, Fernsteuerung, Uhr, Heimnetz, Sprache, Kreativ, Overlays, OBS, Konto).');
        // 4) Ein-Klick-Privat: Weitergabe-Wege
        const ways = [a.lansync && a.lansync.privateOut ? 'Heimnetz' : '', a.pclink ? 'PC' : '', a.account && a.account.setPrivate ? 'Webseite' : '', a.watch ? 'Uhr' : ''].filter(Boolean);
        add('private_all', ways.length >= 2 || !!a.mobile, 'Ein-Klick-Privat erreicht: ' + (ways.join(', ') || '–') + '.');
        // 5) Router-Wächter: Einwilligung vor 18+-Aktionen, Sicherheits-Aktionen nie gesperrt
        let guardOk = true;
        const keep = this.load(), tmp = JSON.parse(JSON.stringify(keep));
        try {
            tmp.consent = {}; this.memo = { raw: this.app.db.setting('nsfw_hub', ''), j: JSON.stringify(tmp) };
            n.access = () => ({ unlocked: true, features: ['nsfw', 'toys', 'remote'] });
            for (const act of ['toys_set', 'tremote_cfg', 'nsfwc_add', 'nsfwk_test_mode', 'nsfw_chat']) { try { this.guard(act); guardOk = false; } catch (e) { /* richtig: gesperrt */ } }
            for (const act of ['nsfw_panic_full', 'toys_stop', 'nsfwx_safeword', 'toys_consent', 'nsfwk_halt']) { try { this.guard(act); } catch (e) { guardOk = false; } }
        } finally { n.access = real; this.memo = null; }
        add('guard', guardOk, guardOk ? '18+-Aktionen erst nach Einwilligung; Panik, Stopp, Safeword, Ampel und Halt immer.' : 'Router-Wächter prüft nicht vollständig.');
        // 6) Alter nur von der Webseite
        add('age', !!(a.account && typeof a.account.age === 'function' && !/acct_age|report_age/.test(String(a.account.action))), '„Verified 18+“ kommt nur von deinem GhostNode-Profil (die App meldet kein Alter).');
        // 7) Speicherorte
        const o = this.load();
        add('storage', true, o.strict_local ? 'Streng lokal: kein Abgleich, Cloud-Sicherung ohne 18+-Daten.' : o.sync_on ? 'Abgleich an: nur Ende-zu-Ende-verschlüsselt (Server sieht Zufallsdaten).' : 'Nur lokal (Abgleich aus).');
        const pl = Object.keys(o.plugins);
        add('plugins', !pl.length || o.limits.allow.plugins, pl.length ? pl.length + ' Plugin(s) mit 18+-Recht erlaubt.' : 'Kein Plugin hat 18+-Rechte.');
        o.check = { at: Date.now(), ok: out.every(x => x.ok), n: out.length };
        this.save(o);
        return out;
    }

    // ---------- Geräte-Kompatibilität ----------
    compat() {
        const a = this.app, items = [];
        const add = (kind, name, ok, text, fix) => items.push({ kind, name: cut(str(name), 60), ok: ok === true ? 'ok' : ok === false ? 'old' : 'info', text, fix: fix || '' });
        const t = a.toys;
        if (t) {
            const s = t.server;
            if (s) add('server', s.name || 'Intiface', int(s.version) >= MIN.buttplug, 'Buttplug-Protokoll v' + int(s.version), int(s.version) >= MIN.buttplug ? '' : 'Intiface Central aktualisieren (Protokoll v3 oder neuer).');
            else add('server', 'Intiface', null, 'Nicht verbunden – Stand wird nach dem Verbinden geprüft.');
            for (const d of t.devices ? t.devices.values() : []) {
                const caps = (d.motors || []).length + (d.rot || []).length + (d.lin || []).length;
                add('toy', d.name, caps > 0, caps > 0 ? caps + ' Ausgang/Ausgänge' + (d.battery !== null && d.battery !== undefined ? ' · Akku ' + d.battery + ' %' : '') : 'meldet keine steuerbaren Ausgänge',
                    caps > 0 ? '' : 'Gerät nutzt ein veraltetes Protokoll oder alte Firmware – Firmware in der Hersteller-App aktualisieren und Intiface neu starten.');
            }
        }
        if (a.watch) for (const d of a.watch.cfg().devices || []) {
            const v = a.watch.ver ? a.watch.ver[d.id] : '';
            if ((d.kind || 'watch') !== 'watch') continue;
            add('watch', d.name || 'Uhr', v ? vcmp(v, MIN.watch) >= 0 : null, v ? 'Nexus Watch ' + v : 'Version noch unbekannt (Uhr war noch nicht online)', v && vcmp(v, MIN.watch) < 0 ? 'Nexus Watch auf ' + MIN.watch + ' oder neuer aktualisieren (sichere Kopplung, Ein-Klick-Privat).' : '');
            if (!d.key) add('watch', d.name || 'Uhr', false, 'alte Kopplung', 'Neu koppeln (sichere Kopplung ab 9.4).');
        }
        if (a.toyremote) { const c = a.toyremote.cfg(); if (c.recv_on || (c.allow || []).length) add('remote', 'Partner-Fernsteuerung', true, 'Nur signierte Befehle (beide brauchen VRC Nexus 9.4 oder neuer).'); }
        if (a.sdadult && a.sdadult.allowed && a.sdadult.allowed()) add('streamdeck', 'Stream Deck 18+', null, 'Plugin ' + MIN.streamdeck_adult + ' oder neuer von der Webseite (Nexus Web → 18+ → Stream Deck).');
        return { items, min: MIN, old: items.filter(x => x.ok === 'old').length };
    }

    // ---------- Export & Löschen aller 18+-Daten ----------
    dataKeys() { return DATA_KEYS.filter(k => this.app.db.setting(k, '') !== ''); }
    exportObj() {
        const data = {};
        for (const k of this.dataKeys()) {
            if (EXPORT_DENY.test(k)) continue;
            const v = this.app.db.setting(k, '');
            try { data[k] = JSON.parse(v); continue; } catch (e) { /* verschlüsselt gespeichert */ }
            let d = '';
            try { d = this.crypt.decrypt(v) || ''; } catch (e) { d = ''; }
            try { data[k] = JSON.parse(d); } catch (e) { data[k] = d || v; }
        }
        return { kind: 'vrc-nexus-18plus', v: 1, at: new Date().toISOString(), device: this.device(), keys: Object.keys(data), data };
    }
    /** verschlüsselte Datei (base64) – Passwort wird nicht gespeichert */
    exportFile(pass) { const buf = seal(this.exportObj(), pass); return { file: 'vrc-nexus-18plus-' + new Date().toISOString().slice(0, 10) + '.gn18', data: buf.toString('base64'), size: buf.length }; }
    /** alles 18+ hier löschen (Panik zuerst; Sicherheits-Kopie bleibt nur, wenn ausdrücklich gewünscht → als Export-Datei) */
    async wipe() {
        const a = this.app;
        try { await a.nsfw.panic(); } catch (e) { /* weiter löschen */ }
        if (a.toyremote) { try { a.toyremote.panic(); } catch (e) { /* egal */ } }
        if (a.g18remote) { try { a.g18remote.panic(); } catch (e) { /* egal */ } }   // Ghost18 E6
        const keys = this.dataKeys();
        for (const k of keys) a.db.setSetting(k, '');
        if (a.nsfwsafe) a.nsfwsafe.cache = null;
        this.memo = null;
        try { a.db.setSetting('nsfw_wiped_at', String(Date.now())); } catch (e) { /* egal */ }
        return keys.length;
    }

    // ---------- Oberfläche ----------
    state() {
        const o = this.load(), c = this.app.nsfw ? this.app.nsfw.cfg() : {};
        const sync = this.app.settingsync ? this.app.settingsync.status() : null;
        return {
            feats: Object.entries(FEATS).map(([id, f]) => ({ id, icon: f.icon, label: f.label, text: f.text, ok: this.consentOk(id, o), at: o.consent[id] ? int(o.consent[id].at) : 0, revoked: o.consent[id] ? int(o.consent[id].revoked) : 0, by: o.consent[id] && o.consent[id].by ? str(o.consent[id].by) : '' })),
            limits: o.limits, allow_keys: ALLOW, panic: Object.fromEntries(PANIC.map(k => [k, c[k] !== false])), sync_on: o.sync_on, strict_local: o.strict_local,
            sync_ready: !!(sync && sync.linked && sync.has_pass), pending: o.pending, plugins: o.plugins, plugin_perms: PLUGIN_PERMS, log: o.log.slice(0, 20),
            private: !!(this.app.nsfw && this.app.nsfw.private), priv_all_at: o.priv_all_at, check: o.check, data_keys: this.dataKeys().length,
            web_linked: !!(this.app.account && this.app.account.current && this.app.account.current()), rules_url: this.rulesUrl(), data_url: this.dataUrl(),
        };
    }
    base() { try { return (process.env.NEXUS_ACCT_BASE || require('./servers').nexus()).replace(/\/+$/, ''); } catch (e) { return ''; } }
    rulesUrl() { return this.base() + '/regeln18.php'; }
    dataUrl() { return this.base() + '/daten18.php'; }
    async action(act, input) {
        const need = () => { if (!this.unlocked()) throw new UserError('Nicht freigeschaltet.'); };
        switch (act) {
            case 'n18_state': need(); return this.state();
            case 'n18_consent': {   // nur an diesem Gerät (nicht über Uhr/Handy/Stream Deck – die rufen diese Aktion nicht)
                need();
                const ids = str(input.feat) === 'all' ? Object.keys(FEATS) : str(input.feat).split(',');
                const on = input.on === '1' || input.on === true;
                if (on && str(input.confirm) !== '1') throw new UserError('Bitte die Erklärung lesen und bestätigen.');
                this.consent(ids, on);
                return Object.assign(this.state(), { msg: on ? '\uE01F Einverständnis gespeichert – jederzeit widerrufbar.' : '↩ Widerrufen – die Funktion ist sofort aus.' });
            }
            case 'n18_limits': need(); this.saveLimits(input); return Object.assign(this.state(), { msg: 'Grenzen gespeichert – gelten überall.' });
            case 'n18_pending': need(); this.pendingDo(input.key, input.accept === '1'); return Object.assign(this.state(), { msg: input.accept === '1' ? 'Übernommen.' : 'Abgelehnt – dein Stand bleibt.' });
            case 'n18_privacy': need(); this.setPrivacy(input); return Object.assign(this.state(), { msg: 'Gespeichert.' });
            case 'n18_private_all': {   // geht immer (auch gesperrt: Privat ist nur sicherer)
                const on = input.on === undefined || input.on === '1' || input.on === true;
                const r = await this.privateAll(on, input.from === 'phone' ? { remote: 'phone' } : {});
                return this.unlocked() ? Object.assign(this.state(), r) : r;
            }
            case 'n18_selfcheck': need(); return Object.assign(this.state(), { checks: this.selfCheck() });
            case 'n18_compat': need(); return Object.assign(this.state(), { compat: this.compat() });
            case 'n18_plugin': need(); this.pluginSet(input.id, input.perm, input.on === '1'); return Object.assign(this.state(), { msg: 'Gespeichert.' });
            case 'n18_export': need(); return Object.assign(this.exportFile(input.pass), { msg: '\uE05F Export erstellt (verschlüsselt).' });
            case 'n18_export_check': { const o = open(str(input.data), input.pass); return { ok: true, keys: o.keys || [], at: str(o.at), msg: '\uE00C Datei gültig: ' + (o.keys || []).length + ' Bereiche.' }; }
            case 'n18_wipe': {   // auch gesperrt möglich (eigene Daten löschen geht immer), mit Bestätigung
                if (str(input.confirm).trim().toUpperCase() !== 'LÖSCHEN') throw new UserError('Zum Löschen „LÖSCHEN“ eintippen.');
                const n = await this.wipe();
                let web = '';
                if (input.web === '1' && this.app.account && this.app.account.current && this.app.account.current()) web = ' Auf der Webseite: ' + this.dataUrl() + ' (dort mit Anmeldung bestätigen).';
                return { ok: true, wiped: n, msg: '\uE001 ' + n + ' 18+-Bereich(e) auf diesem Gerät gelöscht.' + web };
            }
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { NsfwHub, FEATS, ALLOW, SAFE, PREFIX, PLUGIN_PERMS, DATA_KEYS, PRIVATE_BLOCK, MIN, seal, open, vcmp };
