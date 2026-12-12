'use strict';
/*
 * 9.9.4 Paket P4 – kleine, reine Logik (ohne Netz, mit einsetzbarer Uhr) für:
 *   - Abzeichen sortieren (showcased zuerst) und VRChat-Tags als deutsche Chips (nie Störenfried-Tags öffentlich)
 *   - Boop: nur per Klick, Abklingzeit je Person und global, nur bei Freunden (BoopGate + Boop-Sperre in Vrc.call)
 *   - Chatbox-Rate-Limit „Leaky Bucket“ (VRChat 2026.2.1: 5 manuelle Nachrichten / 5 s)
 *   - Avatar-Größe /avatar/eyeheight (Grenzen aus eyeheightmin/-max) + Größen-Profile
 *   - Konto-Status (accountStanding), Impostor-Warteschlange, Hinweis „Textprüfung abgelehnt“
 * Tag-Zuordnung (Vertrauensstufen, admin_moderator/developerType) angelehnt an VRCX.
 */
const { str, int, cut, arr, UserError } = require('./util');

// Adapted from VRCX (src/shared/utils/userTransforms.js, f61760d), MIT, (c) 2019-2026 pypy and individual contributors
// – Moderator über admin_moderator oder developerType ≠ none; system_troll / system_probable_troll bleiben unsichtbar.

// ---------------------------------------------------------------- Abzeichen
const https = u => (/^https:\/\/\S+$/i.test(str(u)) ? str(u) : '');
/** User.badges[] → Liste: showcased zuerst, dann neueste Zuweisung zuerst; versteckte (hidden) nie */
function badgeList(u) {
    const ts = b => { const t = Date.parse(str(b.assignedAt)); return Number.isFinite(t) ? t : 0; };
    return arr(u && u.badges).filter(b => b && typeof b === 'object' && b.hidden !== true && https(b.badgeImageUrl))
        .map((b, i) => ({ id: str(b.badgeId), name: cut(str(b.badgeName), 80), desc: cut(str(b.badgeDescription), 200), img: https(b.badgeImageUrl),
            showcased: b.showcased === true, at: str(b.assignedAt), _t: ts(b), _i: i }))
        .sort((a, b) => (b.showcased - a.showcased) || (b._t - a._t) || (a._i - b._i))
        .map(b => { delete b._t; delete b._i; return b; });
}

// ---------------------------------------------------------------- Tag-Chips
/** [Regel, Chip]; erste passende je Tag. system_troll/system_probable_troll sind absichtlich NICHT enthalten. */
const TAGS = [
    [/^admin_moderator$/, 'VRChat-Moderator', 'team'],
    [/^admin_/, 'VRChat-Team', 'team'],
    [/^system_early_adopter$/, 'Früh dabei', 'early'],
    [/^system_avatar_access$/, 'darf Avatare hochladen', 'upload'],
    [/^system_world_access$/, 'darf Welten hochladen', 'upload'],
    [/^system_supporter$/, 'VRChat Plus', 'plus'],
    [/^system_trust_legend$/, 'Legende', 'trust'],
    [/^system_trust_veteran$/, 'Trusted User', 'trust'],
    [/^system_trust_trusted$/, 'Known User', 'trust'],
    [/^system_trust_known$/, 'User', 'trust'],
    [/^system_trust_basic$/, 'New User', 'trust'],
    [/^show_social_rank$/, 'zeigt Vertrauensrang', 'info'],
];
/** Chips fürs Profil. Trust-Stufen stehen schon in der Hauptpille – hier nur mit includeTrust. */
function tagChips(tags, developerType, includeTrust = false) {
    tags = arr(tags).map(str);
    const out = [], seen = new Set();
    const add = (id, label, kind) => { if (!seen.has(label)) { seen.add(label); out.push({ id, label, kind }); } };
    if (str(developerType) && str(developerType) !== 'none') add('developer', 'VRChat-Team', 'team');
    for (const t of tags) {
        if (/^system_(probable_)?troll$/.test(t)) continue;             // nie öffentlich
        const m = TAGS.find(r => r[0].test(t));
        if (m && (includeTrust || m[2] !== 'trust')) add(t, m[1], m[2]);
    }
    // Moderator geht vor „Team“: beide Chips wären doppelt gemeint
    if (seen.has('VRChat-Moderator') && seen.has('VRChat-Team')) return out.filter(c => c.label !== 'VRChat-Team');
    return out;
}
/** Gruppen-Rolle (eigene Rechte in der Gruppe) → Chips „Owner“ / „Moderator“ */
function groupRoleChips(owner, perms, modPerms) {
    const out = [];
    if (owner) out.push({ id: 'owner', label: 'Owner', kind: 'team' });
    else if (arr(perms).some(p => p === '*' || (modPerms || []).includes(p))) out.push({ id: 'mod', label: 'Moderator', kind: 'team' });
    return out;
}

// ---------------------------------------------------------------- Boop
const BOOP_PERSON_MS = 60000, BOOP_GLOBAL_MS = 5000;
/** Abklingzeit je Person und global; nur die Oberfläche (Klick) ruft check/mark auf. */
class BoopGate {
    constructor(clock) { this.clock = clock || (() => Date.now()); this.per = new Map(); this.last = 0; }
    /** wirft UserError mit Wartezeit, sonst nichts */
    check(id) {
        const t = this.clock();
        const g = this.last + BOOP_GLOBAL_MS - t;
        if (g > 0) throw new UserError('Bitte kurz warten – nächster Boop in ' + Math.ceil(g / 1000) + ' s.');
        const p = (this.per.get(id) || 0) + BOOP_PERSON_MS - t;
        if (p > 0) throw new UserError('Diese Person hast du gerade gebooped – nochmal in ' + Math.ceil(p / 1000) + ' s.');
    }
    mark(id) { const t = this.clock(); this.last = t; this.per.set(id, t); if (this.per.size > 200) for (const [k, v] of this.per) if (t - v > BOOP_PERSON_MS) this.per.delete(k); }
}
/** Körper für POST /users/{id}/boop: leer oder ein eigenes Emoji (emojiId mit optionaler Version) */
function boopBody(input) {
    const e = str(input && input.emojiId).trim();
    if (!e) return {};
    if (!/^(file_[0-9a-f-]{36}|[\w:-]{1,40})$/i.test(e)) throw new UserError('Ungültiges Emoji.');
    const b = { emojiId: e };
    if (int(input.emojiVersion) > 0) b.emojiVersion = int(input.emojiVersion);
    return b;
}
const BOOP_PATH = /^\/users\/[^/]+\/boop\/?$/;
/** Sperre in Vrc.call: Boop läuft NUR über Vrc.boop (UI-Klick) – nie über Plugins, Makros, Stream Deck oder die lokale API */
const isBoopPath = p => BOOP_PATH.test(str(p).split('?')[0]);

// ---------------------------------------------------------------- Chatbox: Leaky Bucket
/** VRChat begrenzt manuelle Chatbox-Nachrichten (5 je 5 s, „Leaky Bucket“). Bewusst strenger umgesetzt: in JEDEM Fenster von windowMs
 *  höchstens cap Nachrichten (gleitendes Fenster) – so ist der Eimer nie über dem Limit, auch nicht bei einem Stoß. wait() = nötige Wartezeit in ms. */
class LeakyBucket {
    constructor(opts = {}) { this.cap = opts.cap || 5; this.windowMs = opts.windowMs || 5000; this.times = []; this.clock = opts.clock || (() => Date.now()); }
    wait() { const t = this.clock(); this.times = this.times.filter(x => t - x < this.windowMs); return this.times.length < this.cap ? 0 : this.times[this.times.length - this.cap] + this.windowMs - t; }
    /** eine Nachricht verbuchen – nur nach wait() === 0 aufrufen */
    add() { this.times.push(this.clock()); }
}

// ---------------------------------------------------------------- Avatar-Größe
const EYE_ABS_MIN = 0.1, EYE_ABS_MAX = 100;   // VRChat-Grenzen der Skalierung (sehr weit; echte Grenzen kommen von eyeheightmin/-max)
/** Wert (Meter) in die vom Avatar erlaubten Grenzen bringen; allowed=false → Skalierung nicht erlaubt */
function clampEye(v, min, max, allowed) {
    if (allowed === false) throw new UserError('Dieser Avatar/diese Welt erlaubt keine Größenänderung.');
    let x = parseFloat(String(v).replace(',', '.'));
    if (!Number.isFinite(x)) throw new UserError('Ungültige Größe.');
    const lo = Number.isFinite(+min) && +min > 0 ? +min : EYE_ABS_MIN, hi = Number.isFinite(+max) && +max > 0 ? +max : EYE_ABS_MAX;
    x = Math.min(Math.max(x, lo), Math.max(hi, lo));
    return Math.round(x * 1000) / 1000;
}
const WID = /^wrld_[0-9a-f-]{36}$/i;
/** gespeicherte Größen-Profile + Größe je Welt (Einstellungswert als JSON) bereinigen */
function sizeCfg(raw) {
    let c = {}; try { c = typeof raw === 'string' ? JSON.parse(raw || '{}') : (raw || {}); } catch (e) { c = {}; }
    const profiles = arr(c.profiles).filter(p => p && str(p.name) && Number.isFinite(+p.value)).slice(0, 20).map(p => ({ name: cut(str(p.name).trim(), 30), value: Math.round(+p.value * 1000) / 1000 }));
    const worlds = {};
    for (const [k, v] of Object.entries(c.worlds && typeof c.worlds === 'object' ? c.worlds : {}).slice(0, 100)) if (WID.test(k) && Number.isFinite(+v)) worlds[k.toLowerCase()] = Math.round(+v * 1000) / 1000;
    return { profiles, worlds, perWorld: c.perWorld === true };
}

// ---------------------------------------------------------------- Konto / Impostor / Textprüfung
const STANDING = { good: 'in Ordnung', warning: 'Verwarnung', restricted: 'eingeschränkt', suspended: 'gesperrt', banned: 'gebannt' };
function standingView(r) {
    r = r && typeof r === 'object' ? r : {};
    const st = str(r.standing).toLowerCase();
    return { standing: st, label: STANDING[st] || (st || 'unbekannt'), sanctions: arr(r.sanctions).slice(0, 20).map(s => (s && typeof s === 'object' ? cut(JSON.stringify(s), 300) : cut(str(s), 300))), clear_days: int(r.issueClearDays) };
}
function impostorStats(r) {
    r = r && typeof r === 'object' ? r : {};
    return { eta_s: int(r.estimatedServiceDurationSeconds), state: str(r.state), type: str(r.type) };
}
/** VRChat lehnt Status/Bio/Namen über die automatische Textprüfung ab → klare Meldung (Fehlertext von VRChat bleibt als Zusatz) */
const TEXT_REJECT = /(moderation|moderated|not allowed|inappropriate|prohibited|forbidden (word|content)|violat|unsuitable|content policy|profanity|banned word|restricted word|rejected)/i;
function textRejected(status, message) { return (status === 400 || status === 403) && TEXT_REJECT.test(str(message)); }
const TEXT_REJECT_MSG = 'VRChat hat den Text abgelehnt (automatische Textprüfung).';

module.exports = { badgeList, tagChips, groupRoleChips, BoopGate, boopBody, isBoopPath, BOOP_PERSON_MS, BOOP_GLOBAL_MS, LeakyBucket, clampEye, sizeCfg, standingView, impostorStats, textRejected, TEXT_REJECT_MSG };
