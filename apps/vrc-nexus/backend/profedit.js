'use strict';
/*
 * 9.2 – Eigenes Profil bearbeiten. Reine Logik (ohne Netzwerk): Eingaben prüfen und daraus die Nutzlast für
 * PUT /users/{userId} bauen – es werden NUR geänderte Felder gesendet.
 * Sicher (bereits im Programm genutzt / öffentlich dokumentiert): status, statusDescription, bio, pronouns, bioLinks, userIcon, tags (language_xxx).
 * UNSICHER (nicht dokumentiert, nur über Fähigkeitsprüfung und ohne eigene Endpunkte): profilePicOverride (Banner, VRC+),
 * iconFrame, nameplateEffect, profileEffect – werden nur angeboten, wenn das eigene Benutzerobjekt das Feld liefert oder VRC+ aktiv ist.
 */
const { UserError, str, cut, arr } = require('./util');

const STATUSES = ['join me', 'active', 'ask me', 'busy'];
const LIMITS = { bio: 512, status: 32, pronouns: 32, links: 3, linkLen: 256, langs: 3 };
/** Sprach-Tags, die VRChat im Profil anbietet (language_ + ISO-639-3) */
const LANGS = ['eng', 'kor', 'rus', 'spa', 'por', 'zho', 'deu', 'jpn', 'fra', 'swe', 'nld', 'pol', 'dan', 'nor', 'ita', 'tha', 'fin', 'hun', 'ces', 'tur', 'ara', 'ron', 'vie', 'ase', 'bfi', 'dse', 'fsl', 'kvk'];
/** Dekorationsfelder (VRC+), jeweils nur mit Fähigkeitsprüfung */
const DECO = ['iconFrame', 'nameplateEffect', 'profileEffect'];
const len = s => [...str(s)].length;

/** Fähigkeiten aus dem eigenen Benutzerobjekt: welche Felder dürfen geändert werden? */
function capabilities(u) {
    u = u && typeof u === 'object' ? u : {};
    const p = u.presence && typeof u.presence === 'object' ? u.presence : {};
    const plus = arr(u.tags).includes('system_supporter');
    const has = k => k in u || k in p;
    const caps = { status: true, statusDescription: true, bio: true, pronouns: true, bioLinks: true, languages: true, vrcPlus: plus,
        userIcon: plus || (has('userIcon') && !!str(u.userIcon)), profilePicOverride: plus || (has('profilePicOverride') && !!str(u.profilePicOverride)) };
    for (const k of DECO) caps[k] = plus || has(k);
    return caps;
}

/** Benutzerobjekt → schlanker, bearbeitbarer Stand */
function normalize(u) {
    u = u && typeof u === 'object' ? u : {};
    const p = u.presence && typeof u.presence === 'object' ? u.presence : {};
    const pick = k => str(u[k] !== undefined && u[k] !== null ? u[k] : p[k]);
    const https = x => (/^https:\/\/\S+$/i.test(str(x)) ? str(x) : '');
    return {
        status: str(u.status), statusDescription: str(u.statusDescription), bio: str(u.bio), pronouns: str(u.pronouns),
        bioLinks: arr(u.bioLinks).map(str).filter(Boolean),
        languages: arr(u.tags).map(t => (/^language_([a-z]{3})$/.exec(str(t)) || [])[1]).filter(Boolean),
        userIcon: https(u.userIcon), profilePicOverride: https(u.profilePicOverride),
        iconFrame: pick('iconFrame'), nameplateEffect: pick('nameplateEffect'), profileEffect: pick('profileEffect'),
        tags: arr(u.tags).map(str),
    };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Bildfeld: '' (entfernen), „file_…:Version“ oder eine https-URL (z. B. die schon gesetzte) → URL */
function imageValue(v, name, apiBase) {
    v = str(v).trim();
    if (!v) return '';
    const m = /^(file_[0-9a-f-]{36}):(\d{1,4})$/i.exec(v);
    if (m) return apiBase + '/file/' + m[1] + '/' + Math.max(1, +m[2]);
    if (/^https:\/\/\S+$/i.test(v) && v.length <= 400) return v;
    throw new UserError(name + ': ungültiges Bild (nur eigene Galerie-Dateien).');
}

/**
 * @param current  normalize()-Stand vom Server
 * @param change   gewünschte Werte (nur Felder, die der Dialog kennt)
 * @param caps     capabilities()
 * @param ctx      { apiBase }
 * @returns { payload, changed:[Feldnamen] } – leer, wenn nichts zu tun ist
 */
function buildUpdate(current, change, caps, ctx = {}) {
    const payload = {}, changed = [];
    change = change && typeof change === 'object' ? change : {};
    const put = (k, v) => { payload[k] = v; changed.push(k); };
    const gate = k => { if (!caps[k]) throw new UserError('Dieses Feld ist für dein Konto nicht verfügbar (' + k + ').'); };
    if (change.status !== undefined && str(change.status) !== current.status) {
        if (!STATUSES.includes(str(change.status))) throw new UserError('Ungültiger Status.');
        put('status', str(change.status));
    }
    if (change.statusDescription !== undefined) {
        const d = str(change.statusDescription).trim();
        if (len(d) > LIMITS.status) throw new UserError('Status-Text: höchstens ' + LIMITS.status + ' Zeichen.');
        if (d !== current.statusDescription) put('statusDescription', d);
    }
    if (change.pronouns !== undefined) {
        const p = str(change.pronouns).trim();
        if (len(p) > LIMITS.pronouns) throw new UserError('Pronomen: höchstens ' + LIMITS.pronouns + ' Zeichen.');
        if (p !== current.pronouns) put('pronouns', p);
    }
    if (change.bio !== undefined) {
        const b = str(change.bio).replace(/\r\n/g, '\n');
        if (len(b) > LIMITS.bio) throw new UserError('Bio: höchstens ' + LIMITS.bio + ' Zeichen (jetzt ' + len(b) + ').');
        if (b !== current.bio) put('bio', b);
    }
    if (change.bioLinks !== undefined) {
        const raw = arr(change.bioLinks).map(l => str(l).trim()).filter(Boolean);
        if (raw.length > LIMITS.links) throw new UserError('Bio-Links: höchstens ' + LIMITS.links + '.');
        for (const l of raw) if (!/^https?:\/\/[^\s/]+\S*$/i.test(l) || len(l) > LIMITS.linkLen) throw new UserError('Ungültiger Link: ' + cut(l, 40));
        const links = [...new Set(raw)];
        if (!same(links, current.bioLinks)) put('bioLinks', links);
    }
    if (change.languages !== undefined) {
        const langs = [...new Set(arr(change.languages).map(l => str(l).trim().toLowerCase().replace(/^language_/, '')))];
        if (langs.length > LIMITS.langs) throw new UserError('Sprachen: höchstens ' + LIMITS.langs + '.');
        for (const l of langs) if (!/^[a-z]{3}$/.test(l)) throw new UserError('Ungültige Sprache: ' + cut(l, 12));
        if (!same([...langs].sort(), [...current.languages].sort())) {
            // übrige, vom Konto änderbare Tags behalten (system_/admin_ gehören VRChat)
            const keep = current.tags.filter(t => !/^(language_|system_|admin_)/.test(t));
            put('tags', keep.concat(langs.map(l => 'language_' + l)));
        }
    }
    for (const k of ['userIcon', 'profilePicOverride']) {
        if (change[k] === undefined) continue;
        const val = imageValue(change[k], k === 'userIcon' ? 'Profilbild' : 'Banner', ctx.apiBase || '');
        if (val !== current[k]) { gate(k); put(k, val); }
    }
    for (const k of DECO) {
        if (change[k] === undefined) continue;
        const val = str(change[k]).trim();
        if (len(val) > 120 || /[\s"<>]/.test(val)) throw new UserError('Ungültiger Wert: ' + k);
        if (val !== current[k]) { gate(k); put(k, val); }
    }
    return { payload, changed };
}

module.exports = { STATUSES, LIMITS, LANGS, DECO, capabilities, normalize, buildUpdate, len };
