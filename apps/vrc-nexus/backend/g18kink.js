'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
/*
 * 🔞 Ghost18 E6 – Kink-Format der Webseite in der App (eigene Umsetzung). Gegenstück: Webseite inc/modules/ghost18kink.php (gleiches Projekt,
 * gleiche Schlüssel, gleiche Positivliste und Sperrwörter) und assets/js/g18-kink.js (Tresor-Format). Details nur in CHANGELOG-NSFW.md.
 *
 * Formate:
 *   alt (Steckbrief nsfw_facts.kinks, VRC Nexus bis 9.9.x):  { id: [empfangen, geben] }  mit −1 nein, 0 vielleicht, 1 mag, 2 liebe, null = keine Angabe
 *   neu (Webseite E3, „App-Format“ der Abgleich-Kopie):      { id: { l: liebe|mag|neugierig|nein, r: beides|gebend|nehmend, v: Sichtbarkeit } }
 *   Sichtbarkeit wie die Webseite (privat, match, freunde, paar) plus „profil“ nur in der App: der Eintrag steht wie bisher im Community-Steckbrief
 *   (der dort geltende Schalter „Wer sieht mein Ghost18Profil?“ bleibt maßgeblich). Alte Einträge werden beim Übernehmen „profil“, damit nichts, was
 *   schon sichtbar war, verschwindet – neue Einträge sind „privat“ (nur auf diesem Gerät).
 *
 * Regeln (wie die Webseite, fail closed):
 *  - Nur Einträge der Positivliste; Sperrwort-Prüfung per Code gegen Schlüssel, Bezeichnung und Kategorie. Fehler → gesperrt.
 *  - Unbekannte/gesperrte Schlüssel aus dem Altbestand werden ausgeblendet, NIE gelöscht (Eimer „hidden“, beim Hochladen unverändert zurück).
 *  - 18++-Kategorien (Roughness, Bodily Fluids) zeigt der Editor nur mit 18++ (Konto-Feld adult_pp, sonst aus) – gespeicherte Werte bleiben erhalten.
 *  - Abgleich nur lokal auf diesem Gerät: beide nicht „nein“, Rollen passen (gebend ↔ nehmend, „beides“ passt zu allem); nichts geht an einen Server.
 *
 * Lokaler Speicher (Einstellung „g18_kinks“, verschlüsselt mit dem Geräteschlüssel wie die übrigen 18+-Daten): { v: 2, at, items, hidden, seeded }.
 * Migration beim Start (additiv): älteres Format → neu; die vorherige Fassung bleibt einmalig als „g18_kinks_v1“ liegen.
 */
const { str, UserError } = require('./util');

const LEVELS = { liebe: '\uE02F', mag: '\uE00C', neugierig: '〜', nein: '\uE024' };
const ROLES = ['beides', 'gebend', 'nehmend'];
const VIS = ['profil', 'privat', 'match', 'freunde', 'paar'];
const L2N = { liebe: 2, mag: 1, neugierig: 0, nein: -1 };
const N2L = { 2: 'liebe', 1: 'mag', 0: 'neugierig', '-1': 'nein' };
const IDRE = /^[a-z0-9_]{2,32}$/;
const MAX = 200;

/** Kategorien: Schlüssel => [Bezeichnung, Stufe ('' | '18pp')] – wie die Webseite */
const CATS = {
    allgemein: ['Allgemein', ''], anal: ['Anal', ''], oral: ['Oral', ''], koerper: ['Körper', ''], cum: ['Cum Related', ''], bdsm: ['BDSM', ''], domsub: ['Dom / Sub', ''],
    cock: ['Cock Play', ''], themen: ['Themen & Settings', ''], outfits: ['Outfits', ''], vaginal: ['Vaginal', ''], rough: ['Roughness', '18pp'], fluids: ['Bodily Fluids', '18pp'],
};
/** Einträge: Schlüssel => [Kategorie, Bezeichnung] – Schlüssel wie im alten App-Steckbrief (bewusst ohne cnc, forced_nudity, diapers, virgins) */
const ITEMS = {
    condoms: ['allgemein', 'Condoms'], feet: ['allgemein', 'Feet'], foreplay: ['allgemein', 'Foreplay'], inflatables: ['allgemein', 'Inflatables'], toys: ['allgemein', 'Sex Toys'],
    sweat: ['allgemein', 'Sweat'], teasing: ['allgemein', 'Teasing'], tickling: ['allgemein', 'Tickling'],
    anal: ['anal', 'Anal Penetration'], double_pen: ['anal', 'Double Penetration'], fingering_a: ['anal', 'Fingering'], fisting: ['anal', 'Fisting'], rimming: ['anal', 'Rimming'],
    oral_blow: ['oral', 'Blowjobs'], oral_cunni: ['oral', 'Cunnilingus'], facefucking: ['oral', 'Facefucking'], facesitting: ['oral', 'Facesitting'], fingers_mouth: ['oral', 'Fingers in Mouth'],
    kissing: ['oral', 'Kissing'], licking: ['oral', 'Licking'],
    body_hair: ['koerper', 'Body Hair'], cut: ['koerper', 'Cut'], piercings: ['koerper', 'Piercings'], pubic_hair: ['koerper', 'Pubic Hair'], uncut: ['koerper', 'Uncut'],
    breeding: ['cum', 'Breeding'], bukkake: ['cum', 'Bukkake'], creampie: ['cum', 'Creampie'], cum_marking: ['cum', 'Cum Marking'], sloppy_seconds: ['cum', 'Sloppy Seconds'], swallowing: ['cum', 'Swallowing'],
    blindfolds: ['bdsm', 'Blindfolds'], bondage: ['bdsm', 'Bondage'], estim: ['bdsm', 'E-Stim'], gags: ['bdsm', 'Gags'], immobilization: ['bdsm', 'Immobilization'], leash_collar: ['bdsm', 'Leash / Collar'],
    orgasm_control: ['bdsm', 'Orgasm Control / Denial'], sensory_dep: ['bdsm', 'Sensory Deprivation'], whipping: ['bdsm', 'Whipping'],
    chastity: ['domsub', 'Chastity'], humiliation: ['domsub', 'Humiliation'], master_pet: ['domsub', 'Master / Pet'], master_slave: ['domsub', 'Master / Slave'], public_humil: ['domsub', 'Public Humiliation'],
    cock_slapping: ['cock', 'Cock Slapping'], docking: ['cock', 'Docking'], frotting: ['cock', 'Frotting'], ball_licking: ['cock', 'Licking Balls'], sheath_play: ['cock', 'Sheath Play'], sounding: ['cock', 'Sounding'],
    competition: ['themen', 'Competition'], dating: ['themen', 'Dating'], exhibitionism: ['themen', 'Exhibitionism'], group: ['themen', 'Group Sex'], hypnosis: ['themen', 'Hypnosis'],
    inexperienced: ['themen', 'Inexperienced Partners'], public: ['themen', 'Public Sex'], vanilla: ['themen', 'Vanilla Sex'], videotaping: ['themen', 'Videotaping'], voyeurism: ['themen', 'Voyeurism'],
    wet_messy: ['themen', 'Wet & Messy'], wrestling: ['themen', 'Wrestling'],
    crossdressing: ['outfits', 'Crossdressing'], femboy: ['outfits', 'Femboy'], leather: ['outfits', 'Leather'], muzzles: ['outfits', 'Muzzles'], puppy_gear: ['outfits', 'Puppy Gear'],
    rubber: ['outfits', 'Rubber'], underwear: ['outfits', 'Underwear'], uniforms: ['outfits', 'Uniforms'],
    vag_double: ['vaginal', 'Double Penetration'], fingering_v: ['vaginal', 'Fingering'], scissoring: ['vaginal', 'Scissoring'], squirting: ['vaginal', 'Squirting'], vaginal: ['vaginal', 'Vaginal Penetration'],
    biting: ['rough', 'Biting'], breath_control: ['rough', 'Breath Control'], choking: ['rough', 'Choking'], hair_pulling: ['rough', 'Hair Pulling'], scratching: ['rough', 'Scratching'], spanking: ['rough', 'Spanking'],
    bathroom_control: ['fluids', 'Bathroom Control'], farting: ['fluids', 'Farting'], scat: ['fluids', 'Scat'], watersports: ['fluids', 'Watersports'], wetting: ['fluids', 'Wetting'],
};
/** Sperrwörter (Code, nicht änderbar): Minderjährige/kindlich, Nicht-Einvernehmliches, Tiere, Illegales – gleiche Liste wie die Webseite */
const DENY_SUB = [
    'loli', 'shota', 'underage', 'minderjaehrig', 'minderjahrig', 'paedo', 'pedo', 'pedophil', 'ageplay', 'agereg', 'ageregression', 'littlespace', 'schulmaed',
    'schoolgirl', 'schoolboy', 'diaper', 'windel', 'babyplay', 'childlike', 'kindlich', 'jailbait', 'preteen', 'jugendlich',
    'vergewalt', 'noncon', 'nonconsent', 'unfreiwil', 'betaeub', 'drugged', 'somnophil', 'unconscious', 'bewustlos', 'blackmail', 'erpres', 'spycam', 'hidencam',
    'versteckte kamera', 'revengeporn', 'racheporno', 'erzwung', 'nichteinvernehm', 'ohneeinwil', 'withoutconsent',
    'zoophil', 'bestial', 'sodomie', 'haustiersex', 'tiersex', 'animalsex', 'withanimal', 'mittier',
    'inzest', 'incest', 'snuff', 'necro', 'nekro', 'leichen', 'corpse',
];
const DENY_WORD = ['rape', 'raped', 'kid', 'kids', 'kind', 'kinder', 'child', 'children', 'teen', 'teens', 'minor', 'minors', 'baby', 'cub', 'cubs', 'young',
    'cnc', 'forced', 'force', 'zwang', 'gezwungen', 'sleeping', 'schlafend', 'drug', 'drugs', 'stalk', 'zoo', 'animal', 'animals', 'tier', 'tiere', 'beast', 'dog sex'];

const UML = { 'ä': 'ae', 'ö': 'oe', 'ü': 'ue', 'Ä': 'Ae', 'Ö': 'Oe', 'Ü': 'Ue', 'ß': 'ss', 'ẞ': 'SS' };
const LOOK = { 'а': 'a', 'в': 'b', 'е': 'e', 'ё': 'e', 'к': 'k', 'м': 'm', 'н': 'h', 'о': 'o', 'р': 'p', 'с': 'c', 'т': 't', 'у': 'y', 'х': 'x', 'і': 'i', 'ї': 'i', 'ј': 'j', 'ѕ': 's',
    'ԁ': 'd', 'ԛ': 'q', 'ԝ': 'w', 'α': 'a', 'β': 'b', 'ε': 'e', 'ι': 'i', 'κ': 'k', 'ν': 'v', 'ο': 'o', 'ρ': 'p', 'τ': 't', 'υ': 'u', 'χ': 'x', 'ı': 'i' };
const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', '$': 's', '!': 'i', '|': 'i', '€': 'e' };
const map = (s, m) => Array.from(s, ch => (m[ch] !== undefined ? m[ch] : ch)).join('');

/** Text normalisieren → [mit Leerzeichen, zusammengezogen, ohne doppelte Buchstaben] (wie g18k_norm der Webseite) */
function norm(s) {
    s = String(s);
    s = s.replace(/[\p{Cf}\p{Cc}\u034F\u115F\u1160\u3164\uFFA0]+/gu, '');   // unsichtbare Zeichen entfernen, nicht als Trennzeichen werten
    s = map(s, UML).normalize('NFKD').replace(/\p{Mn}+/gu, '').toLowerCase();
    s = map(map(map(s, LOOK), UML), LEET);
    const sp = s.replace(/[^a-z]+/g, ' ').trim(), compact = sp.replace(/ /g, '');
    return [sp, compact, compact.replace(/(.)\1+/g, '$1')];
}
/** trifft der Text ein Sperrwort? Fehler → true (fail closed) */
function denied(text) {
    try {
        const [sp, compact, single] = norm(text);
        for (const w of DENY_SUB) { const [, wc, ws] = norm(w); if (wc && (compact.includes(wc) || single.includes(ws))) return true; }
        const joined = sp.replace(/(?:\b[a-z]\b ?){3,}/g, m => m.replace(/ /g, '') + ' ');
        const words = ' ' + sp + ' ' + joined.trim() + ' ';
        for (const w of DENY_WORD) { const [ww] = norm(w); if (ww && words.includes(' ' + ww + ' ')) return true; }
        return false;
    } catch (e) { return true; }
}
function itemDenied(id) {
    const it = Object.prototype.hasOwnProperty.call(ITEMS, id) ? ITEMS[id] : null;
    if (!it || !CATS[it[0]]) return true;
    return denied(id.replace(/_/g, ' ')) || denied(it[1]) || denied(CATS[it[0]][0]);
}
let ITEMS_OK = null;
/** gültige Einträge: id → [Kategorie, Bezeichnung, Stufe] (Positivliste ohne gesperrte, einmal berechnet) */
function items() {
    if (ITEMS_OK) return ITEMS_OK;
    const o = Object.create(null);
    for (const [id, [cat, name]] of Object.entries(ITEMS)) if (IDRE.test(id) && !itemDenied(id)) o[id] = [cat, name, CATS[cat][1]];
    return (ITEMS_OK = o);
}
const known = id => typeof id === 'string' && Object.prototype.hasOwnProperty.call(items(), id);
const isPP = id => !known(id) || items()[id][2] === '18pp';
/** Liste für die Anzeige: [[cid, Name, Stufe, [[id, Name] …]] …] – 18++ nur mit pp */
function catalog(pp) {
    const out = [];
    for (const [cid, [cname, tier]] of Object.entries(CATS)) {
        if (tier === '18pp' && !pp) continue;
        const list = Object.entries(items()).filter(([, x]) => x[0] === cid).map(([id, x]) => [id, x[1]]);
        if (list.length) out.push([cid, cname, tier, list]);
    }
    return out;
}

const numOf = x => (Number.isInteger(x) || (typeof x === 'string' && /^-?\d$/.test(x)) || (typeof x === 'number' && isFinite(x)) ? Math.max(-1, Math.min(2, Math.trunc(Number(x)))) : null);
/** alt [empfangen, geben] → { l, r } oder null (wie g18k_from_legacy der Webseite) */
function fromLegacy(v) {
    if (!Array.isArray(v)) return null;
    const r = numOf(v[0]), g = numOf(v[1]);
    if (r === null && g === null) return null;
    const m = Math.max(r === null ? -2 : r, g === null ? -2 : g), l = N2L[m];
    if (l === 'nein') return { l, r: 'beides' };
    const rOk = r !== null && r >= 0, gOk = g !== null && g >= 0;
    return { l, r: rOk && gOk ? 'beides' : gOk ? 'gebend' : 'nehmend' };
}
/** neu { l, r } → alt [empfangen, geben] (für den Community-Steckbrief, der noch das alte Format speichert) */
function toLegacy(e) {
    if (!e || !Object.prototype.hasOwnProperty.call(L2N, e.l)) return null;
    const n = L2N[e.l];
    if (e.l === 'nein' || e.r === 'beides' || !ROLES.includes(e.r)) return [n, n];
    return e.r === 'gebend' ? [null, n] : [n, null];
}
/** ein Eintrag in beliebigem Format → { l, r, v } oder null */
function entry(raw, defVis) {
    if (Array.isArray(raw)) { const e = fromLegacy(raw); return e ? Object.assign(e, { v: defVis }) : null; }
    if (!raw || typeof raw !== 'object') return null;
    const l = str(raw.l), r = raw.r === undefined || raw.r === '' ? 'beides' : str(raw.r), v = raw.v === undefined || raw.v === '' ? defVis : str(raw.v);
    if (!Object.prototype.hasOwnProperty.call(LEVELS, l) || !ROLES.includes(r) || !VIS.includes(v)) return null;
    return { l, r, v };
}
/**
 * Einträge (alt oder neu, auch gemischt) → { items: {id: {l,r,v}}, hidden: {id: Rohwert} }.
 * Bekannte, nicht gesperrte Schlüssel mit gültigem Wert → items; unbekannte/gesperrte Schlüssel (gültige id) → hidden (ausgeblendet, nicht gelöscht).
 * Wirft nie; höchstens 200 Einträge.
 */
function clean(input, defVis = 'privat') {
    const out = { items: {}, hidden: {} };
    if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
    let n = 0;
    for (const [id, raw] of Object.entries(input)) {
        if (n >= MAX) break;
        if (!IDRE.test(id)) continue;
        if (!known(id)) { if (Array.isArray(raw) || (raw && typeof raw === 'object')) { out.hidden[id] = JSON.parse(JSON.stringify(raw)); n++; } continue; }
        const e = entry(raw, defVis);
        if (e) { out.items[id] = e; n++; }
    }
    return out;
}
/** Anzeige-Fassung fremder Einträge (beliebiges Format) → {id: {l, r}} – nur Positivliste, ohne Sichtbarkeit */
function view(input) {
    const o = {};
    for (const [id, e] of Object.entries(clean(input, 'profil').items)) o[id] = { l: e.l, r: e.r };
    return o;
}
/** Hochladen in den Community-Steckbrief: nur „profil“-Einträge im alten Format + ausgeblendete Altwerte unverändert */
function legacyUpload(store) {
    const o = {};
    for (const [id, e] of Object.entries((store && store.items) || {})) { if (e.v !== 'profil') continue; const v = toLegacy(e); if (v) o[id] = v; }
    for (const [id, v] of Object.entries((store && store.hidden) || {})) if (IDRE.test(id) && !known(id) && Array.isArray(v) && !o[id]) o[id] = v;
    return o;
}
const rolesFit = (a, b) => a === 'beides' || b === 'beides' || a !== b;
/** lokaler Abgleich: mine/theirs in beliebigem Format → { match: [[id, Name, Kat, l, r, l2, r2]], conflict: [[id, Name, Kat, wer]], score } */
function compare(mine, theirs, pp) {
    const a = clean(mine, 'privat').items, b = clean(theirs, 'profil').items, it = items(), match = [], conflict = [];
    for (const [id, x] of Object.entries(a)) {
        const y = b[id];
        if (!y || (isPP(id) && !pp)) continue;
        const nm = it[id][1], cat = it[id][0];
        if (x.l === 'nein' && y.l !== 'nein') conflict.push([id, nm, cat, 'ich']);
        else if (y.l === 'nein' && x.l !== 'nein') conflict.push([id, nm, cat, 'du']);
        else if (x.l !== 'nein' && rolesFit(x.r, y.r)) match.push([id, nm, cat, x.l, x.r, y.l, y.r]);
    }
    const order = (p, q) => (p[2] + p[1]).localeCompare(q[2] + q[1]);
    match.sort(order); conflict.sort(order);
    const both = match.length + conflict.length;
    return { match, conflict, score: both ? Math.round(match.length / both * 100) : null };
}

/** lokaler Speicher des eigenen Kink-Profils (neues Format) */
class G18Kinks {
    constructor(app) {
        this.app = app;
        try { this.migrate(); } catch (e) { /* Start nie aufhalten – alte Daten bleiben unverändert liegen */ }
    }
    crypt() { return (this.app.vrc && this.app.vrc.crypt) || this.app.crypt || null; }
    raw(key) { const r = this.app.db.setting(key, ''); if (!r) return ''; const c = this.crypt(); try { return c ? c.decrypt(r) : r; } catch (e) { return r; } }
    write(key, j) { const c = this.crypt(); this.app.db.setSetting(key, c ? c.encrypt(j) : j); }
    empty() { return { v: 2, at: 0, items: {}, hidden: {}, seeded: false }; }
    load() {
        let o; try { o = JSON.parse(this.raw('g18_kinks') || 'null'); } catch (e) { o = null; }
        if (!o || o.v !== 2) return this.empty();
        const c = clean(o.items, 'privat');
        return { v: 2, at: Number(o.at) || 0, items: c.items, hidden: Object.assign({}, o.hidden && typeof o.hidden === 'object' ? o.hidden : {}, c.hidden), seeded: !!o.seeded };
    }
    save(o) { o.v = 2; o.at = Date.now(); this.write('g18_kinks', JSON.stringify(o)); return o; }
    /** Migration beim Start: altes lokales Format (Objekt mit [empfangen, geben] oder { kinks: … }) → neu; vorherige Fassung bleibt als g18_kinks_v1 */
    migrate() {
        const raw = this.raw('g18_kinks');
        if (raw) {
            let o; try { o = JSON.parse(raw); } catch (e) { return; }   // unlesbar → nicht anfassen
            if (o && o.v === 2) return;
            if (!this.app.db.setting('g18_kinks_v1', '')) this.write('g18_kinks_v1', raw);
            const src = o && typeof o === 'object' && !Array.isArray(o) ? (o.kinks && typeof o.kinks === 'object' ? o.kinks : o) : {};
            const c = clean(src, 'profil');
            this.save({ items: c.items, hidden: c.hidden, seeded: true });
            return;
        }
        // noch nichts lokal: zuletzt zwischengespeichertes eigenes Profil (Offline-Speicher) übernehmen, falls vorhanden
        const k = this.cachedOwnLegacy();
        if (k) this.seed(k);
    }
    cachedOwnLegacy() {
        try {
            const me = this.app.vrc && this.app.vrc.account ? str((this.app.vrc.account() || {}).vrc_id) : '';
            if (!me || !this.app.db.prepare) return null;
            const rows = this.app.db.prepare("SELECT body FROM offline_cache WHERE vrc_id = ? AND act = 'comm_profile' ORDER BY at DESC LIMIT 5").all(me);
            for (const r of rows) {
                const d = JSON.parse(str(r.body)), p = d && d.profile;
                if (p && p.own && p.nsfw_facts && p.nsfw_facts.kinks && typeof p.nsfw_facts.kinks === 'object') return p.nsfw_facts.kinks;
            }
        } catch (e) { /* kein Zwischenspeicher */ }
        return null;
    }
    /** eigenes Profil vom Server (alt) übernehmen, solange lokal noch nichts übernommen wurde – nie überschreiben */
    seed(legacyKinks) {
        const o = this.load();
        if (o.seeded) return o;
        const c = clean(legacyKinks, 'profil');
        for (const [id, e] of Object.entries(c.items)) if (!o.items[id]) o.items[id] = e;
        o.hidden = Object.assign({}, c.hidden, o.hidden);
        o.seeded = true;
        return this.save(o);
    }
    /**
     * eigenes Profil vom Server abgleichen: für „profil“-Einträge ist der Community-Steckbrief maßgeblich (dort evtl. auf einem anderen Gerät
     * geändert). Neue Server-Einträge → lokal „profil“; geänderte → Stufe/Rolle übernommen; lokal „profil“, auf dem Server weg → lokal „privat“
     * (nicht gelöscht). Lokale Einträge mit anderer Sichtbarkeit bleiben unberührt.
     */
    syncOwn(serverKinks) {
        const o = this.load(), c = clean(serverKinks && typeof serverKinks === 'object' ? serverKinks : {}, 'profil');
        let ch = !o.seeded;
        for (const [id, e] of Object.entries(c.items)) {
            const l = o.items[id];
            if (!l) { o.items[id] = e; ch = true; }
            else if (l.v === 'profil' && (l.l !== e.l || l.r !== e.r)) { o.items[id] = Object.assign({}, l, { l: e.l, r: e.r }); ch = true; }
        }
        for (const [id, l] of Object.entries(o.items)) if (l.v === 'profil' && !c.items[id]) { o.items[id] = Object.assign({}, l, { v: 'privat' }); ch = true; }
        for (const [id, v] of Object.entries(c.hidden)) if (!o.hidden[id] || JSON.stringify(o.hidden[id]) !== JSON.stringify(v)) { o.hidden[id] = v; ch = true; }
        o.seeded = true;
        return ch ? this.save(o) : o;
    }
    pp() { try { const c = this.app.account && this.app.account.current(); return !!(c && c.account && c.account.adult_pp); } catch (e) { return false; } }
    /** Profil-Antwort der Webseite für die Oberfläche ergänzen: kinks2 (neues Format) + Katalog; eigenes Profil aus dem lokalen Speicher */
    decorate(p) {
        if (!p || !p.nsfw_facts || typeof p.nsfw_facts !== 'object') return p;
        const nf = p.nsfw_facts, pp = this.pp();
        if (p.own) {
            const o = this.syncOwn(nf.kinks);
            nf.kinks2 = o.items;
        } else nf.kinks2 = view(nf.kinks);
        nf.k2cat = catalog(pp);
        nf.k2pp = pp;
        return p;
    }
    /** Speichern aus dem Editor: neues Format lokal, für den Server nur „profil“-Einträge im alten Format (+ ausgeblendete Altwerte) */
    saveOwn(entries) {
        const o = this.load(), c = clean(entries, 'privat'), pp = this.pp();
        // 18++-Einträge, die der Editor ohne 18++ gar nicht zeigt, bleiben unverändert erhalten
        const keep = pp ? {} : Object.fromEntries(Object.entries(o.items).filter(([id]) => isPP(id)));
        const next = Object.assign({}, c.items);
        for (const [id, e] of Object.entries(keep)) next[id] = e;
        if (!pp) for (const id of Object.keys(c.items)) if (isPP(id) && !keep[id]) delete next[id];
        o.items = next; o.seeded = true;
        this.save(o);
        return { store: o, legacy: legacyUpload(o) };
    }
    async action(act, input) {
        if (!this.app.nsfw || !this.app.nsfw.access().unlocked) throw new UserError('NSFW ist nicht freigegeben.');
        if (act === 'g18k_mine') { const o = this.load(); return { items: o.items, cat: catalog(this.pp()), pp: this.pp(), hidden: Object.keys(o.hidden).length }; }
        if (act === 'g18k_compare') {
            let t; try { t = JSON.parse(str(input.theirs) || '{}'); } catch (e) { t = {}; }
            return compare(this.load().items, t, this.pp());
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { G18Kinks, LEVELS, ROLES, VIS, CATS, ITEMS, norm, denied, items, known, isPP, catalog, fromLegacy, toLegacy, clean, view, legacyUpload, compare, rolesFit };
