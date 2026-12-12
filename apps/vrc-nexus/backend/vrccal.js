'use strict';
/*
 * 9.9.4 – VRChat-Gruppenkalender: reine Hilfen (Prüfung der Eingaben, Seitenweise Abruf, Entdecken, Anzeige-Felder).
 * Eigene Umsetzung nach der öffentlichen VRChat-API-Beschreibung (vrchat.community, 1.23.0: CreateCalendarEventRequest,
 * CalendarEventDiscovery, PaginatedCalendarEventList). Kein Netz, kein Zustand – dadurch mit Attrappen testbar.
 */
const { UserError, str, int, cut, arr, https, ts } = require('./util');

const CATS = ['hangout', 'gaming', 'music', 'dance', 'performance', 'arts', 'education', 'exploration', 'film_media', 'avatars', 'wellness', 'roleplaying', 'other'];
const PLATFORMS = ['standalonewindows', 'android', 'ios'];
const FREQ = ['daily', 'weekly', 'monthly', 'yearly'];
const DAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const SCOPES = ['all', 'live', 'upcoming'];
/** Sprachen zur Auswahl (VRChat-Codes, dreistellig); weitere gültige Codes (a–z, 3 Buchstaben) werden ebenfalls angenommen */
const LANGS = { deu: 'Deutsch', eng: 'English', fra: 'Français', spa: 'Español', ita: 'Italiano', por: 'Português', nld: 'Nederlands', pol: 'Polski', rus: 'Русский', tur: 'Türkçe',
    jpn: '日本語', kor: '한국어', zho: '中文', swe: 'Svenska', dan: 'Dansk', nor: 'Norsk', fin: 'Suomi', ces: 'Čeština', ukr: 'Українська', ase: 'Gebärdensprache (ASL)', und: 'Ohne Sprache' };
const MAX_ALL = 500;   // Obergrenze beim seitenweisen Laden einer Liste

const truthy = v => v === true || v === 1 || v === '1' || v === 'true' || v === 'on';
const has = v => v !== undefined && v !== null && v !== '';
const list = v => Array.isArray(v) ? v : (typeof v === 'string' ? v.split(/[,\n]/) : []);

function validZone(z) {
    if (!/^[A-Za-z_]+(?:\/[A-Za-z0-9_+\-]+){1,2}$/.test(z) && z !== 'UTC') return false;
    try { new Intl.DateTimeFormat('en-US', { timeZone: z }); return true; } catch (e) { return false; }
}
/** „2026-12-31T23:59“ / ISO → „2026-12-31T23:59:00“ (ohne Zeitzone, wie VRChat es für „afterDate“ verlangt) */
function localDate(v) {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(str(v).trim());
    if (!m) return '';
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 23), +(m[5] || 59), +(m[6] || 0)));
    if (isNaN(d) || d.getUTCMonth() !== +m[2] - 1) return '';
    return m[1] + '-' + m[2] + '-' + m[3] + 'T' + String(m[4] || '23').padStart(2, '0') + ':' + String(m[5] || '59').padStart(2, '0') + ':' + String(m[6] || '00').padStart(2, '0');
}

/** Formular (flache Felder rec_freq, rec_interval, rec_tz, rec_days, rec_end, rec_end_date, rec_count) → input.recurrence */
function flat(input) {
    if (!input || input.recurrence || !has(input.rec_freq)) return input;
    return Object.assign({}, input, { recurrence: { frequency: input.rec_freq, interval: has(input.rec_interval) ? input.rec_interval : 1, timezone: input.rec_tz, daysOfWeek: input.rec_days,
        end: { type: has(input.rec_end) ? input.rec_end : 'none', date: input.rec_end_date, count: input.rec_count } } });
}

/** Wiederholung prüfen → recurrence-Objekt für die API */
function buildRecurrence(r) {
    r = r && typeof r === 'object' ? r : {};
    const frequency = str(r.frequency);
    if (!FREQ.includes(frequency)) throw new UserError('Wiederholung: Bitte täglich, wöchentlich, monatlich oder jährlich wählen.');
    const interval = int(r.interval);
    if (interval < 1 || interval > 99) throw new UserError('Wiederholung: Der Abstand muss zwischen 1 und 99 liegen.');
    const timezone = str(r.timezone).trim();
    if (!validZone(timezone)) throw new UserError('Wiederholung: Ungültige Zeitzone (erwartet z. B. Europe/Berlin).');
    const out = { frequency, interval, timezone };
    if (frequency === 'weekly') {
        const days = [...new Set(list(r.daysOfWeek).map(d => str(d).trim().toUpperCase()).filter(Boolean))];
        if (days.some(d => !DAYS.includes(d))) throw new UserError('Wiederholung: Ungültiger Wochentag (erlaubt: MO, TU, WE, TH, FR, SA, SU).');
        if (days.length) out.daysOfWeek = days;
    }
    const e = r.end && typeof r.end === 'object' ? r.end : null;
    if (e && str(e.type) && str(e.type) !== 'none') {
        if (e.type === 'afterDate') {
            const date = localDate(e.date);
            if (!date) throw new UserError('Wiederholung: Bitte ein gültiges Enddatum angeben.');
            out.end = { type: 'afterDate', date };
        } else if (e.type === 'afterOccurrences') {
            const count = int(e.count);
            if (count < 1 || count > 999) throw new UserError('Wiederholung: Die Anzahl der Termine muss zwischen 1 und 999 liegen.');
            out.end = { type: 'afterOccurrences', count };
        } else throw new UserError('Wiederholung: Unbekannte Ende-Art.');
    }
    return out;
}

/**
 * Eingaben (Formular) → Anfrage-Körper für POST/PUT /calendar/{g}/event. partial = Bearbeiten: nur gesetzte Felder (alle optional).
 * Wirft UserError mit deutschem Text; `now` = aktuelle Zeit in Sekunden (nur für „Beginn in der Zukunft“ beim Erstellen).
 */
function buildEventBody(input, opts = {}) {
    input = flat(input);
    const partial = !!opts.partial, now = opts.now || Math.floor(Date.now() / 1000);
    const b = {};
    if (!partial || has(input.title)) {
        const title = str(input.title).trim();
        if (!title) throw new UserError('Bitte einen Titel angeben.');
        if (Array.from(title).length > 64) throw new UserError('Der Titel darf höchstens 64 Zeichen lang sein.');
        b.title = title;
    }
    if (!partial || has(input.description)) {
        const d = str(input.description).trim();
        if (!d) throw new UserError('Bitte eine Beschreibung angeben (VRChat verlangt mindestens ein Zeichen).');
        if (Array.from(d).length > 2000) throw new UserError('Die Beschreibung darf höchstens 2000 Zeichen lang sein.');
        b.description = d;
    }
    const start = ts(input.start), end = ts(input.end);
    if (!partial) {
        if (!start) throw new UserError('Bitte einen Beginn angeben.');
        if (start < now) throw new UserError('Der Beginn muss in der Zukunft liegen.');
    } else if (has(input.start) && !start) throw new UserError('Ungültiger Beginn.');
    if (has(input.end) && !end) throw new UserError('Ungültiges Ende.');
    if (start) b.startsAt = new Date(start * 1000).toISOString();
    if (start || end) {
        const e2 = end || (partial ? 0 : start + 7200);
        if (e2) { if (start && e2 <= start) throw new UserError('Das Ende muss nach dem Beginn liegen.'); b.endsAt = new Date(e2 * 1000).toISOString(); }
    }
    if (!partial || has(input.category)) {
        if (has(input.category) && !CATS.includes(input.category)) throw new UserError('Unbekannte Kategorie.');
        b.category = CATS.includes(input.category) ? input.category : 'hangout';
    }
    if (!partial || has(input.access)) {
        if (has(input.access) && !['public', 'group'].includes(input.access)) throw new UserError('Sichtbarkeit: bitte „Öffentlich“ oder „Nur Gruppe“.');
        b.accessType = input.access === 'public' ? 'public' : 'group';
    }
    if (!partial || input.platforms !== undefined) {
        const pf = list(input.platforms).map(p => str(p).trim());
        if (pf.some(p => !PLATFORMS.includes(p))) throw new UserError('Unbekannte Plattform.');
        b.platforms = [...new Set(pf)];
    }
    if (!partial || input.languages !== undefined) {
        const ls = [...new Set(list(input.languages).map(l => str(l).trim().toLowerCase()).filter(Boolean))];
        if (ls.length > 3) throw new UserError('Höchstens 3 Sprachen auswählen.');
        if (ls.some(l => !/^[a-z]{3}$/.test(l))) throw new UserError('Ungültiger Sprachcode (erwartet z. B. „deu“, „eng“).');
        b.languages = ls;
    }
    if (!partial || input.tags !== undefined) {
        const tags = [...new Set(list(input.tags).map(t => str(t).trim().replace(/^#/, '')).filter(Boolean))];
        if (tags.length > 5) throw new UserError('Höchstens 5 Tags erlaubt.');
        if (tags.some(t => Array.from(t).length > 100)) throw new UserError('Ein Tag darf höchstens 100 Zeichen lang sein.');
        b.tags = tags;
    }
    if (has(input.image)) {
        if (!/^file_[0-9a-f-]{36}$/i.test(str(input.image))) throw new UserError('Ungültige Bild-Kennung.');
        b.imageId = str(input.image);
    }
    for (const [k, key] of [['host_early', 'hostEarlyJoinMinutes'], ['guest_early', 'guestEarlyJoinMinutes'], ['close_after', 'closeInstanceAfterEndMinutes']]) {
        if (!has(input[k])) continue;
        const n = Number(input[k]);
        if (!Number.isInteger(n) || n < 0 || n > 1440) throw new UserError('„' + { host_early: 'Gastgeber früher rein', guest_early: 'Gäste früher rein', close_after: 'Instanz schließen nach Ende' }[k] + '“: bitte 0 bis 1440 Minuten angeben.');
        b[key] = n;
    }
    if (input.overflow !== undefined && input.overflow !== null && input.overflow !== '__keep') b.usesInstanceOverflow = truthy(input.overflow);
    if (input.draft !== undefined && input.draft !== '__keep') b.isDraft = truthy(input.draft);
    if (input.roles !== undefined) {
        const roles = [...new Set(list(input.roles).map(r => str(r).trim()).filter(Boolean))];
        if (roles.length > 50 || roles.some(r => !/^grol_[0-9a-f-]{36}$/i.test(r))) throw new UserError('Ungültige Rolle.');
        b.roleIds = roles;
    }
    if (!partial) b.sendCreationNotification = truthy(input.notify);
    else if (input.notify !== undefined && input.notify !== '__keep') b.sendCreationNotification = truthy(input.notify);
    const kind = str(input.kind || (input.recurrence ? 'series' : 'single'));
    if (kind === 'series') {
        b.occurrenceKind = 'series';
        b.recurrence = buildRecurrence(input.recurrence);
    } else if (kind === 'single') { if (!partial || input.kind) b.occurrenceKind = 'single'; }
    else throw new UserError('Unbekannte Termin-Art (einzeln oder Serie).');
    return b;
}

/** Anzeige-/Zwischenspeicher-Felder eines CalendarEvent, die über die Standard-Spalten hinausgehen */
function extraOf(e) {
    const rec = e.recurrence && typeof e.recurrence === 'object' ? e.recurrence : null;
    return { friends: int(e.interestedFriendCount), linked: int(e.linkedInstanceCount), owner: cut(e.ownerName, 100), owner_icon: https(e.ownerIconUrl), featured: e.featured ? 1 : 0,
        kind: ['single', 'series', 'occurrence'].includes(e.occurrenceKind) ? e.occurrenceKind : '', series: str(e.seriesId), draft: e.isDraft ? 1 : 0, image_id: str(e.imageId),
        host_early: e.hostEarlyJoinMinutes === undefined ? null : int(e.hostEarlyJoinMinutes), guest_early: e.guestEarlyJoinMinutes === undefined ? null : int(e.guestEarlyJoinMinutes),
        close_after: e.closeInstanceAfterEndMinutes === undefined ? null : int(e.closeInstanceAfterEndMinutes), overflow: e.usesInstanceOverflow ? 1 : 0, roles: arr(e.roleIds).map(str).filter(Boolean),
        rec: rec ? { frequency: str(rec.frequency), interval: int(rec.interval), timezone: str(rec.timezone), days: arr(rec.daysOfWeek).map(str), end: rec.end && typeof rec.end === 'object' ? { type: str(rec.end.type), date: str(rec.end.date), count: int(rec.end.count) } : null } : null };
}
const parseExtra = s => { try { const o = JSON.parse(s || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } };

/** Zeile aus vrc_events → Ansicht für die Oberfläche (ohne HTML-Umwandlung der Beschreibung) */
function viewOf(r) {
    const x = parseExtra(r.extra);
    return { id: r.id, group: r.group_id, group_name: r.group_name, title: r.title, start: int(r.starts), end: int(r.ends), category: r.category, access: r.access, image: r.image,
        interested: int(r.interested), following: !!r.following, platforms: str(r.platforms).split(',').filter(Boolean), languages: str(r.languages).split(',').filter(Boolean), tags: str(r.tags).split(',').filter(Boolean),
        friends: int(x.friends), linked: int(x.linked), owner: str(x.owner), owner_icon: str(x.owner_icon), featured: !!x.featured, kind: str(x.kind), series: str(x.series), draft: !!x.draft, image_id: str(x.image_id),
        host_early: x.host_early ?? null, guest_early: x.guest_early ?? null, close_after: x.close_after ?? null, overflow: !!x.overflow, roles: arr(x.roles), rec: x.rec || null };
}
/** Roh-Event der API (z. B. aus „Entdecken“, nicht zwischengespeichert) → gleiche Ansicht */
function viewOfApi(e, gnames = {}) {
    const gid = str(e.ownerId || e.groupId);
    return viewOf({ id: str(e.id), group_id: gid, group_name: gnames[gid] || str(e.ownerName || e.groupName), title: cut(e.title, 200), starts: ts(e.startsAt), ends: ts(e.endsAt) || ts(e.startsAt),
        category: str(e.category), access: str(e.accessType), image: https(e.imageUrl), interested: int(e.interestedUserCount), following: e.userInterest && e.userInterest.isFollowing ? 1 : 0,
        platforms: arr(e.platforms).join(','), languages: arr(e.languages).join(','), tags: arr(e.tags).join(','), extra: JSON.stringify(extraOf(e)) });
}

/** Ergebnisliste einer Antwort ({results} oder reine Liste) */
const resultsOf = r => (r && Array.isArray(r.results) ? r.results : arr(r));

/**
 * Seitenweise laden (offset/n), solange hasNext (oder – bei reiner Liste – die Seite voll ist), höchstens `max` Einträge.
 * fn(query) → Antwort. → { items, total, truncated }
 */
async function paged(fn, query, max = MAX_ALL, pageSize = 100) {
    const items = [];
    let total = 0, more = false;
    for (let off = 0; items.length < max && off < max * 2; ) {
        const r = await fn(Object.assign({}, query, { n: pageSize, offset: off }));
        const page = resultsOf(r);
        for (const e of page) items.push(e);
        if (r && !Array.isArray(r) && int(r.totalCount)) total = int(r.totalCount);
        more = r && !Array.isArray(r) && 'hasNext' in r ? !!r.hasNext : page.length >= pageSize;
        if (!page.length || !more) { more = false; break; }
        off += page.length;
    }
    if (items.length > max) { items.length = max; more = true; }
    return { items, total: total || items.length, truncated: more };
}

/** Abfrage für /calendar/discover aus den Filtern der Oberfläche */
function discoverQuery(f) {
    f = f || {};
    const q = { scope: SCOPES.includes(f.scope) ? f.scope : 'upcoming', n: Math.max(1, Math.min(50, int(f.n) || 20)) };
    const cats = [...new Set(list(f.categories).map(c => str(c).trim()).filter(Boolean))];
    if (cats.some(c => !CATS.includes(c))) throw new UserError('Unbekannte Kategorie.');
    if (cats.length) q.categories = cats.join(',');
    const tags = [...new Set(list(f.tags).map(t => str(t).trim().replace(/^#/, '')).filter(Boolean))].slice(0, 5);
    if (tags.some(t => t.length > 100 || /[,]/.test(t))) throw new UserError('Ungültiger Tag.');
    if (tags.length) q.tags = tags.join(',');
    if (int(f.min_interest) > 0) q.minimumInterestCount = Math.min(100000, int(f.min_interest));
    if (int(f.offset_min) > 0 && q.scope === 'upcoming') q.upcomingOffsetMinutes = Math.min(525600, int(f.offset_min));
    if (has(f.cursor)) { if (!/^[\w\-=.+/%~]{1,4000}$/.test(str(f.cursor))) throw new UserError('Ungültiger Seiten-Zeiger.'); q.nextCursor = str(f.cursor); }
    return q;
}

module.exports = { CATS, PLATFORMS, FREQ, DAYS, SCOPES, LANGS, MAX_ALL, buildEventBody, buildRecurrence, extraOf, parseExtra, viewOf, viewOfApi, resultsOf, paged, discoverQuery, localDate, validZone };
