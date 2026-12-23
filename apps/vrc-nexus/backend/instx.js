'use strict';
/*
 * 9.9.4 Paket P3 – Instanzen, Welten, Gruppen auf VRChat-Stand 2026.4.2.
 * Eigene Umsetzung nach der VRChat-API-Spezifikation (openapi 1.22/1.23: CreateInstanceRequest, createInstanceAnnouncement,
 * get/set/deleteWorldRating, getGroupGalleryImages, searchGroupMembers, createUserModeration).
 * Orientierung (Aufbau der Instanz-Optionen, Ankündigungs-Felder, Audit-Filter mit Komma-Liste):
 * Adapted from VRCX (src/stores/instance.js, src/components/dialogs/InstanceAnnouncementDialog.vue, src/components/dialogs/GroupDialog/useGroupModerationData.js, f61760d),
 * MIT, (c) 2019-2026 pypy and individual contributors
 *
 * Regeln: jede neue Funktion hat einen Rückfall (Endpunkt fehlt/404/403 → Funktion still aus bzw. freundlicher Hinweis);
 * ageGate (18+) wird hier nie gesetzt; Gruppen-Ankündigung nur mit Recht + ausdrücklicher Bestätigung, ohne Wiederholung/Automatik;
 * Bilder aus Gruppen-Galerien nur außerhalb von 18+-Galerien oder bei freigeschaltetem 18+-Bereich (Panik = aus).
 */
const U = require('./util');
const { LANGS } = require('./profedit');
const { UserError, VrcAuthError, str, int, cut, arr } = U;

const CAT_RE = /^icat_[0-9a-f-]{36}$/i, VIBE_RE = /^ivib_[0-9a-f-]{36}$/i, GAL_RE = /^ggal_[0-9a-f-]{36}$/i, GRP_RE = /^grp_[0-9a-f-]{36}$/i;
const PERFS = ['Good', 'Medium', 'Poor', 'None'];
const LIMITS = { vibes: 3, languages: 3, name: 128, desc: 256, announce: 500, atitle: 64, reason: 200, query: 3 };
const AI_KINDS = { ai_assets: 'KI-Assets', ai_code: 'KI-Code', ai_other: 'Sonstige KI', ai_none: 'Keine KI' };
const OPTIONS_TTL = 3600 * 1000, OPTIONS_RETRY = 300 * 1000, ANNOUNCE_GAP = 30 * 1000;
const GAL_ADULT = /(?:^|[^\w])18\s*\+|nsfw|adult|erwachsen|lewd|erotic|porn|xxx|ab\s*18|fsk\s*-?\s*18|(?:^|[^\w])r-?18|explicit|hentai|nude|nackt|(?:^|[^a-z])sex/i;

const list = v => (Array.isArray(v) ? v : []);
const csv = v => (Array.isArray(v) ? v : str(v).split(',')).map(s => str(s).trim()).filter(Boolean);

/** Kategorien + Stimmungen: erst ein Aufruf (/instanceOptions), sonst die zwei Einzel-Listen; fehlt beides → Felder ausblenden (available: false) */
async function loadOptions(call, cache, nowMs = Date.now()) {
    if (cache.data && nowMs - cache.at < (cache.data.available ? OPTIONS_TTL : OPTIONS_RETRY)) return cache.data;
    let cats = null, vibes = null;
    const tryCall = async p => { try { return await call('GET', p); } catch (e) { if (e instanceof VrcAuthError) throw e; return null; } };
    const o = await tryCall('/instanceOptions');
    if (o && typeof o === 'object' && (Array.isArray(o.categories) || Array.isArray(o.vibes))) { cats = o.categories; vibes = o.vibes; }
    else {
        const c = await tryCall('/instanceCategories'), b = await tryCall('/instanceVibes');
        if (Array.isArray(c)) cats = c;
        if (Array.isArray(b)) vibes = b;
    }
    const categories = list(cats).filter(c => c && !c.deleted && CAT_RE.test(str(c.id))).sort((a, b) => int(a.order) - int(b.order)).map(c => ({ id: str(c.id), name: cut(str(c.name), 60) }));
    const vs = list(vibes).filter(c => c && !c.deleted && VIBE_RE.test(str(c.id))).map(c => ({ id: str(c.id), title: cut(str(c.title), 60) }));
    cache.at = nowMs;
    cache.data = { available: !!(categories.length || vs.length), categories, vibes: vs, languages: LANGS.slice(), limits: { vibes: LIMITS.vibes, languages: LIMITS.languages, name: LIMITS.name, desc: LIMITS.desc }, perf: PERFS.slice() };
    return cache.data;
}

/** Zusatzfelder beim Erstellen prüfen (Fehler als UserError) → Felder für CreateInstanceRequest. ageGate kommt hier nie vor. */
function createExtras(input, type, opts) {
    input = input || {};
    const out = {}, known = opts && opts.available ? opts : null;
    const cat = str(input.category).trim();
    if (cat) {
        if (!CAT_RE.test(cat) || (known && known.categories.length && !known.categories.some(c => c.id === cat))) throw new UserError('Unbekannte Kategorie.');
        out.categoryId = cat;
    }
    const vibes = [...new Set(csv(input.vibes))];
    if (vibes.length > LIMITS.vibes) throw new UserError('Höchstens ' + LIMITS.vibes + ' Stimmungen.');
    for (const v of vibes) if (!VIBE_RE.test(v) || (known && known.vibes.length && !known.vibes.some(x => x.id === v))) throw new UserError('Unbekannte Stimmung.');
    if (vibes.length) out.vibeIds = vibes;
    const name = str(input.display_name).trim(), desc = str(input.description).trim();
    if (Array.from(name).length > LIMITS.name) throw new UserError('Name: höchstens ' + LIMITS.name + ' Zeichen.');
    if (Array.from(desc).length > LIMITS.desc) throw new UserError('Beschreibung: höchstens ' + LIMITS.desc + ' Zeichen.');
    if (name) out.displayName = name;     // leer = nicht senden (VRChat vergibt keinen Namen)
    if (desc) out.description = desc;
    const langs = [...new Set(csv(input.languages))];
    if (langs.length > LIMITS.languages) throw new UserError('Höchstens ' + LIMITS.languages + ' Sprachen.');
    for (const l of langs) if (!LANGS.includes(l)) throw new UserError('Ungültige Sprache.');
    if (langs.length) out.languages = langs;
    const perf = str(input.min_perf).trim();
    if (perf) {
        if (!PERFS.includes(perf)) throw new UserError('Ungültige Mindest-Leistung.');
        if (type === 'group') out.minimumAvatarPerformance = perf;   // nur Gruppen-Instanzen (VRChat 2026.2)
    }
    if (type === 'group' && input.queue !== undefined && input.queue !== '' && input.queue !== '0' && input.queue !== false && input.queue !== 'false') out.queueEnabled = true;
    return out;
}

/** Welt-Infos: KI-Angaben (Tags ai_*, aiDisclosure), Plattformen, Autor-Symbol, „großes Update“ – alles optional und tolerant */
function worldInfo(w) {
    const tags = list(w.tags).map(str);
    const kinds = Object.keys(AI_KINDS).filter(k => tags.includes(k));
    const d = w.aiDisclosure;
    let text = '';
    if (typeof d === 'string') { const k = d.trim().toLowerCase(); if (AI_KINDS[k] && !kinds.includes(k)) kinds.push(k); else text = cut(d.trim(), 160); }
    else if (Array.isArray(d)) { for (const x of d.map(s => str(s).toLowerCase())) if (AI_KINDS[x] && !kinds.includes(x)) kinds.push(x); }
    else if (d && typeof d === 'object') {
        for (const [k, v] of Object.entries(d)) {
            const key = k.startsWith('ai_') ? k : 'ai_' + k;
            if (AI_KINDS[key] && v === true && !kinds.includes(key)) kinds.push(key);
        }
        if (typeof d.text === 'string') text = cut(d.text.trim(), 160);
    }
    const none = kinds.includes('ai_none');
    return {
        ai: { known: kinds.length > 0 || d !== undefined || !!text, kinds: kinds.map(k => ({ key: k, label: AI_KINDS[k] })), none: none && kinds.length === 1, text },
        supported: [...new Set(list(w.supportedPlatforms).map(p => U.VRC_PLATFORM[p] || str(p)).filter(Boolean))],
        author_icon: U.https(str(w.authorIconUrl)),
        major_updated: str(w.major_updated_at),
    };
}

/** Instanz-Infos: Freunde hier, Platz für dich, Hype Train, Besitzer, Hauptsprache, Event – tolerant gegenüber fehlenden/anders geformten Feldern */
function instanceInfo(i, events) {
    const fo = list(i.friendOccupants).map(f => (f && typeof f === 'object' ? { id: str(f.id || f.userId), name: str(f.displayName || f.name), image: U.userImage(f) } : { id: str(f), name: '', image: '' }))
        .filter(f => /^usr_[0-9a-f-]{36}$/i.test(f.id)).slice(0, 50);
    const icons = list(i.friendIcons).map(str).filter(s => /^https:\/\//.test(s)).slice(0, 50);
    const ht = i.hypeTrain && typeof i.hypeTrain === 'object' ? i.hypeTrain : null;
    const cal = str(i.calendarEntryId);
    const ev = cal && list(events).find(e => str(e.id) === cal);
    return {
        friend_occupants: fo, friend_icons: icons,
        has_capacity: typeof i.hasCapacityForYou === 'boolean' ? i.hasCapacityForYou : null,
        hype: ht ? { active: !!ht.current, trains: list(ht.history).length } : null,
        owner_name: cut(str(i.ownerName), 80), owner_id: str(i.ownerId),
        language: str(i.dominantLanguage), languages: list(i.languages).map(str).slice(0, 6),
        event: cal ? { id: cal, title: ev ? str(ev.title) : '' } : null,
        description: cut(str(i.description), 300), display_name: cut(str(i.displayName), 128), min_perf: str(i.minimumAvatarPerformance),
        vibe_ids: list(i.vibeIds).map(str).filter(v => VIBE_RE.test(v)), category_id: CAT_RE.test(str(i.categoryId)) ? str(i.categoryId) : '',
    };
}

/** Welt bewerten: get / like / dislike / clear. Dislikes sind bei VRChat privat. Fehlt der Endpunkt, bleibt die Funktion aus (get → supported: false). */
async function worldRating(call, worldId, op) {
    const val = r => (r && (r.value === 'like' || r.value === 'dislike') ? r.value : '');
    if (op === 'get') {
        try { return { supported: true, rating: val(await call('GET', '/worlds/' + encodeURIComponent(worldId) + '/rating')) }; }
        catch (e) { if (e instanceof VrcAuthError) throw e; return { supported: false, rating: '' }; }
    }
    if (op === 'like' || op === 'dislike') {
        const r = await call('PUT', '/worlds/' + encodeURIComponent(worldId) + '/rating', {}, { value: op });
        return { supported: true, rating: val(r) || op, msg: op === 'like' ? '\uE00C Du hast die Welt mit „Gefällt mir“ bewertet.' : '\uE00B Bewertung gespeichert (Dislikes sind privat).' };
    }
    if (op === 'clear') {
        await call('DELETE', '/worlds/' + encodeURIComponent(worldId) + '/rating');
        return { supported: true, rating: '', msg: 'Bewertung entfernt.' };
    }
    throw new UserError('Unbekannte Bewertung.');
}

/** Gruppe der Instanz (aus ~group(grp_…)) */
const instanceGroup = loc => { const m = /~group\((grp_[0-9a-f-]{36})\)/i.exec(str(loc)); return m ? m[1] : ''; };
const hasPerm = (perms, p) => arr(perms).some(x => x === '*' || x === p);

/** Gruppen-Ankündigung in einer Instanz (Recht „group-instance-announcement-create“, ausdrückliche Bestätigung, höchstens eine alle 30 s, nie automatisch) */
async function announce(call, st, acc, loc, input, perms, clock = Date.now) {
    const gid = instanceGroup(loc);
    if (!gid) throw new UserError('Ankündigungen gibt es nur in Gruppen-Instanzen.');
    if (!(input.confirm === true || input.confirm === '1' || input.confirm === 1 || input.confirm === 'true')) throw new UserError('Bitte die Ankündigung ausdrücklich bestätigen.');
    if (!hasPerm(perms, 'group-instance-announcement-create')) throw new UserError('Dir fehlt das Gruppen-Recht „Instanz-Ankündigung erstellen“.');
    const message = str(input.message).trim(), title = str(input.title).trim() || 'Instance Announcement';
    if (!message) throw new UserError('Bitte einen Text eingeben.');
    if (Array.from(message).length > LIMITS.announce) throw new UserError('Text: höchstens ' + LIMITS.announce + ' Zeichen.');
    if (Array.from(title).length > LIMITS.atitle) throw new UserError('Titel: höchstens ' + LIMITS.atitle + ' Zeichen.');
    const t = clock();
    if (st.last && t - st.last < ANNOUNCE_GAP) throw new UserError('Bitte warte kurz – höchstens eine Ankündigung alle 30 Sekunden.');
    st.last = t;   // auch bei Fehlern: keine Wiederholungs-Schleife
    const i = loc.indexOf(':');
    await call('POST', '/instances/' + encodeURIComponent(loc.slice(0, i)) + ':' + encodeURIComponent(loc.slice(i + 1)) + '/announce', {}, { title, message });
    return { msg: '\uE030 Ankündigung gesendet.' };
}

/** Gruppen-Galerien aus dem Gruppenobjekt; 18+/Altersfreigabe-Markierung oder verdächtiger Name → gesperrt, solange der 18+-Bereich nicht freigeschaltet ist */
function galleryOut(g, groupAdult, adultOk) {
    const adult = !!(groupAdult || g.ageGated || g.ageGate || g.isAdult || g.nsfw || g.adult || GAL_ADULT.test(str(g.name) + ' ' + str(g.description)));
    return { id: str(g.id), name: cut(str(g.name), 80), desc: cut(str(g.description), 200), members_only: !!g.membersOnly, adult, locked: adult && !adultOk };
}
function galleryList(group, adultOk) {
    const groupAdult = GAL_ADULT.test(str(group.name) + ' ' + str(group.description)) || !!group.ageGated;
    return list(group.galleries).filter(g => g && GAL_RE.test(str(g.id))).map(g => galleryOut(g, groupAdult, adultOk));
}
async function galleryImages(call, groupId, group, galleryId, offset, adultOk) {
    if (!GAL_RE.test(galleryId)) throw new UserError('Ungültige Kennung.');
    const g = galleryList(group, adultOk).find(x => x.id === galleryId);
    if (!g) throw new UserError('Galerie nicht gefunden.');
    if (g.locked) throw new UserError('Diese Galerie ist als 18+ markiert und bleibt ausgeblendet.');
    const r = await call('GET', '/groups/' + encodeURIComponent(groupId) + '/galleries/' + encodeURIComponent(galleryId), { n: 30, offset: Math.max(0, int(offset)), v: 2, approved: 'true' });
    const items = Array.isArray(r) ? r : list(r && r.results);
    return { gallery: g, total: r && !Array.isArray(r) ? int(r.totalCount) : items.length,
        items: items.filter(x => x && typeof x === 'object' && x.approved !== false).map(x => ({ id: str(x.id), image: U.https(str(x.imageUrl)), by: str(x.submittedByUserId), at: str(x.createdAt) })).filter(x => x.image) };
}

/** Audit-Log: mehrere Ereignis-Typen auf einmal (Komma-Liste wie bei VRCX), nur Namen wie „group.role.update“ */
function auditTypes(v) {
    const t = [...new Set(csv(v))];
    if (t.length > 12) throw new UserError('Höchstens 12 Ereignis-Typen auf einmal.');
    for (const x of t) if (!/^group\.[a-z0-9_.]{1,60}$/.test(x)) throw new UserError('Ungültiger Ereignis-Typ.');
    return t;
}

/** Mitglieder-Suche (Endpunkt searchGroupMembers, mind. 3 Zeichen); fehlt er → fallback: true, die Oberfläche filtert dann lokal */
async function memberSearch(call, groupId, q, offset) {
    q = str(q).trim();
    if (Array.from(q).length < LIMITS.query) throw new UserError('Bitte mindestens ' + LIMITS.query + ' Zeichen eingeben.');
    let r;
    try { r = await call('GET', '/groups/' + encodeURIComponent(groupId) + '/members/search', { query: cut(q, 60), n: 50, offset: Math.max(0, int(offset)) }); }
    catch (e) { if (e instanceof VrcAuthError) throw e; return { fallback: true, items: [] }; }
    const rows = Array.isArray(r) ? r : list(r && r.results);
    return { fallback: false, items: rows.filter(m => m && typeof m === 'object').map(m => { const u = m.user || {};
        return { id: str(m.userId || u.id), name: str(u.displayName || m.displayName || '?'), image: U.userImage(u), joined: str(m.joinedAt), roles: arr(m.roleIds), rep: !!m.isRepresenting, banned: '' }; }) };
}

/** Instanz-Moderation: Verwarnen / Kicken über createUserModeration (POST /user/{id}/moderations), nur mit Recht „group-instance-moderate“ in Gruppen-Instanzen */
async function moderate(call, loc, userId, input, perms) {
    const type = str(input.kind);
    if (!['kick', 'warn'].includes(type)) throw new UserError('Unbekannte Moderation.');
    const gid = instanceGroup(loc);
    if (!gid) throw new UserError('Moderation geht hier nur in Gruppen-Instanzen.');
    if (!(input.confirm === true || input.confirm === '1' || input.confirm === 1 || input.confirm === 'true')) throw new UserError('Bitte ausdrücklich bestätigen.');
    if (!hasPerm(perms, 'group-instance-moderate')) throw new UserError('Dir fehlt das Gruppen-Recht „Instanz moderieren“.');
    const reason = cut(str(input.reason).trim(), LIMITS.reason);
    if (!reason) throw new UserError('Bitte einen Grund angeben.');
    const i = loc.indexOf(':');
    await call('POST', '/user/' + encodeURIComponent(userId) + '/moderations', {}, { type, reason, worldId: loc.slice(0, i), instanceId: loc.slice(i + 1) });
    return { msg: type === 'kick' ? '\uE01C Person aus der Instanz gekickt (sie kann nicht wieder beitreten).' : '\uE01E Verwarnung gesendet.' };
}

module.exports = { LIMITS, PERFS, AI_KINDS, GAL_ADULT, loadOptions, createExtras, worldInfo, instanceInfo, worldRating, instanceGroup, hasPerm, announce, galleryList, galleryImages, auditTypes, memberSearch, moderate };
