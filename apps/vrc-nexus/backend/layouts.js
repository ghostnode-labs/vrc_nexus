'use strict';
/*
 * 9.4 – Arbeitsbereiche & anpassbare Oberfläche (eigene Umsetzung, GhostNode Labs).
 *
 * Arbeitsbereiche (ui.workspaces): Spielen, Streamen, Bauen, Moderieren (+ „Alle“) – welche Hauptmenü-Einträge in welcher
 * Reihenfolge sichtbar sind, welche Seite beim Wechsel öffnet und welche Widgets auf der Startseite angeheftet sind.
 * Eingebaute Bereiche lassen sich bearbeiten (gespeichert als Eintrag mit derselben ID) und duplizieren (eigene ID „c-…“).
 * Welcher Bereich aktiv ist, merkt sich jedes Gerät selbst (Oberfläche, localStorage) – hier liegen nur die Definitionen.
 * 18+-Einträge und der Admin-Bereich kommen in einem Arbeitsbereich NIE vor: sie folgen immer ihren eigenen Sperren
 * (Verified 18+ + Freischaltung, Panik), unabhängig vom Bereich.
 *
 * Layouts (ui.layouts): benannte Schnappschüsse von ui.card_sizes (Größe S/M/L/XL, Reihenfolge, Spalten, ausgeblendete Karten je
 * Seite). Export/Import als kleine JSON-Datei ohne Signatur – deshalb streng geprüft: festes Format, nur bekannte Schlüssel,
 * Größen-/Anzahl-Grenzen, keine Kennungen (usr_/wrld_/…, UUIDs, lange Ziffernfolgen), keine 18+-Seiten oder -Karten,
 * keine persönlichen Daten (es gibt schlicht kein Feld dafür). 18+-Seiten des aktuellen Geräts bleiben beim Übernehmen unberührt.
 */
const { str, cut, UserError } = require('./util');

const FORMAT = 'vrcnexus-layout', VERSION = 1, MAX_FILE = 64 * 1024;
const MAX_LAYOUTS = 20, MAX_WS = 16, MAX_MENU = 60, MAX_HOME = 30;
const SIZES = ['s', 'm', 'l', 'xl'];
const PAGE_RE = /^[a-z0-9_:.#~-]{1,120}$/, CARD_RE = /^[a-z0-9_-]{1,60}$/;
/** 18+ (Seiten- oder Kartenschlüssel) – kommt nie in Layout-Dateien, benannte Layouts oder Arbeitsbereiche */
const ADULT = /nsfw|links18|adult|(^|[^a-z])erp([^a-z]|$)|lust|toy|after-?dark|18plus|ab-18|(^|[^0-9])18([^0-9]|$)/;
/** Kennungen und ähnliches (könnten auf Personen/Inhalte zeigen) → nie exportieren/importieren */
const IDLIKE = /(^|[^a-z])(usr|wrld|avtr|grp|file|inst|not|gpst|prnt|evnt|emj|stk)_[0-9a-z]|[0-9a-f]{8}-[0-9a-f]{4}|[0-9]{5,}|[0-9a-f]{12,}/;
const safeKey = k => !ADULT.test(k) && !IDLIKE.test(k);

/** Gesperrte Menü-Einträge: folgen immer ihrer eigenen Sperre, nie Teil eines Arbeitsbereichs */
const GATED = /^(nsfw|admin)(:|$)|nsfw|links18|adult/;
const ENTRY_RE = /^(grp:)?[a-z0-9]{1,24}(:[a-z0-9-]{1,24})?$/, TAB_RE = /^[a-z0-9]{1,24}(:[a-z0-9-]{1,24})?$/, WIDGET_RE = /^[a-z0-9]{1,16}$/;

/** eingebaute Arbeitsbereiche – Menü-Schlüssel: „tab“, „tab:unterseite“ oder „grp:<gruppe>“ (data-ws an der Menügruppe) */
const BUILTIN = [
    { id: 'play', icon: '🎮', name: 'Spielen', start: 'locations',
        menu: ['home', 'locations', 'players', 'grp:community', 'grp:favs', 'notifs', 'client', 'worlds', 'avatars', 'search', 'remote', 'buttons', 'osc', 'help'],
        home: ['me', 'friends', 'instance', 'launch', 'notifs', 'today', 'params', 'camera'] },
    { id: 'stream', icon: '📺', name: 'Streamen', start: 'stream',
        menu: ['home', 'stream', 'studio', 'client', 'players', 'notifs', 'grp:community', 'search', 'buttons', 'osc', 'help'],
        home: ['stream', 'chat', 'music', 'rotator', 'heart', 'instance', 'osclog', 'speech'] },
    { id: 'build', icon: '🛠', name: 'Bauen', start: 'avatars',
        menu: ['home', 'avatars', 'worlds', 'client', 'client:log', 'tools', 'plugins', 'grp:charts', 'grp:favs', 'search', 'osc', 'help'],
        home: ['params', 'osclog', 'coll', 'week', 'links', 'notes', 'update'] },
    { id: 'mod', icon: '🛡', name: 'Moderieren', start: 'mod',
        menu: ['home', 'players', 'grp:community', 'notifs', 'feed', 'client:log', 'tools', 'search', 'help'],
        home: ['groups', 'events', 'instance', 'notifs', 'feed', 'friends'] },
];
const BUILTIN_IDS = BUILTIN.map(w => w.id);

const plain = (s, n) => cut(str(s).replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim(), n);
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const uniq = (l, re, max, bad) => [...new Set((Array.isArray(l) ? l : []).filter(x => typeof x === 'string' && re.test(x) && !(bad && bad.test(x))))].slice(0, max);

/** Arbeitsbereich prüfen (null = unbrauchbar). 18+/Admin-Einträge werden entfernt, nicht abgelehnt (ältere Stände bleiben lesbar). */
function cleanWorkspace(w) {
    if (!isObj(w)) return null;
    const id = str(w.id);
    if (!BUILTIN_IDS.includes(id) && !/^c-[a-z0-9]{4,16}$/.test(id)) return null;
    const def = BUILTIN.find(b => b.id === id);
    const name = plain(w.name, 40) || (def ? def.name : '');
    if (!name) return null;
    const icon = plain(w.icon, 8) || (def ? def.icon : '🗂');
    const menu = uniq(w.menu, ENTRY_RE, MAX_MENU, GATED);
    const start = TAB_RE.test(str(w.start)) && !GATED.test(str(w.start)) ? str(w.start) : '';
    const home = uniq(w.home, WIDGET_RE, MAX_HOME);
    return { id, name, icon, menu, start, home };
}
function cleanWorkspaces(raw) {
    const out = { v: 1, list: [] };
    if (!isObj(raw) || !Array.isArray(raw.list)) return out;
    const seen = new Set();
    for (const w of raw.list) {
        const c = cleanWorkspace(w);
        if (!c || seen.has(c.id)) continue;
        seen.add(c.id); out.list.push(c);
        if (out.list.length >= MAX_WS) break;
    }
    return out;
}

/** eine Seite aus ui.card_sizes (Größen, '@cols:', '@order:', 9.4 '@hide:') – ohne Kennungen/18+, wenn strict */
function cleanPage(cards, strict, max) {
    const o = {}; let n = 0;
    if (!isObj(cards)) return o;
    const ok = k => CARD_RE.test(k) && (!strict || safeKey(k));
    for (const [c, v] of Object.entries(cards)) {
        if (n >= max) break;
        if (ok(c) && typeof v === 'string' && SIZES.includes(v)) { o[c] = v; n++; continue; }
        const m = /^@(cols|order|hide):([a-z0-9_-]{1,60})$/.exec(c);
        if (!m || (strict && !safeKey(m[2]))) continue;
        if (m[1] === 'cols') { if (typeof v === 'string' && /^[1-4]$/.test(v)) { o[c] = v; n++; } continue; }
        if (!Array.isArray(v)) continue;
        const l = [...new Set(v.filter(x => typeof x === 'string' && ok(x)))].slice(0, max);
        if (l.length) { o[c] = l; n++; }
    }
    return o;
}

/** benannte Layouts: [{ name, ts, pages }] – nie mit 18+-Seiten */
function cleanLayouts(raw) {
    const out = [], seen = new Set();
    for (const l of Array.isArray(raw) ? raw : []) {
        if (!isObj(l)) continue;
        const name = plain(l.name, 40);
        if (!name || seen.has(name.toLowerCase())) continue;
        const pages = stripPages(l.pages, false);
        seen.add(name.toLowerCase());
        out.push({ name, ts: Math.max(0, Math.min(4102444800, parseInt(l.ts, 10) || 0)), pages });
        if (out.length >= MAX_LAYOUTS) break;
    }
    return out;
}

/** Seiten ohne 18+ (strict: zusätzlich ohne Kennungen in Schlüsseln) */
function stripPages(pages, strict) {
    const out = {};
    if (!isObj(pages)) return out;
    let n = 0;
    for (const [p, cards] of Object.entries(pages)) {
        if (n >= 120) break;
        if (!PAGE_RE.test(p) || ADULT.test(p) || (strict && IDLIKE.test(p))) continue;
        const c = cleanPage(cards, true, 120);
        if (Object.keys(c).length) { out[p] = c; n++; }
    }
    return out;
}

function summary(pages) {
    const s = { pages: 0, sizes: 0, orders: 0, cols: 0, hidden: 0, list: [] };
    for (const [p, cards] of Object.entries(pages || {})) {
        const e = { page: p, sizes: 0, orders: 0, cols: 0, hidden: 0 };
        for (const [k, v] of Object.entries(cards)) {
            if (k.startsWith('@order:')) e.orders++;
            else if (k.startsWith('@cols:')) e.cols++;
            else if (k.startsWith('@hide:')) e.hidden += v.length;
            else e.sizes++;
        }
        s.pages++; s.sizes += e.sizes; s.orders += e.orders; s.cols += e.cols; s.hidden += e.hidden; s.list.push(e);
    }
    return s;
}

/** Layout-Datei bauen: nur Format, Version, Name und Seiten – keine Kennungen, keine 18+-Seiten, nichts Persönliches */
function exportLayout(pages, name) {
    const doc = { format: FORMAT, v: VERSION, name: plain(name, 40) || 'Layout', pages: stripPages(pages, true) };
    const file = (doc.name.normalize('NFKD').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'layout') + '.nxlayout.json';
    return { text: JSON.stringify(doc, null, 1), file, summary: summary(doc.pages) };
}

/** Layout-Datei streng prüfen. Wirft UserError mit Grund – nichts wird stillschweigend „repariert“. */
function parseLayout(text) {
    text = str(text);
    if (!text.trim()) throw new UserError('Die Datei ist leer.');
    if (Buffer.byteLength(text, 'utf8') > MAX_FILE) throw new UserError('Die Layout-Datei ist zu groß (höchstens 64 KB).');
    let d;
    try { d = JSON.parse(text.replace(/^﻿/, '')); } catch (e) { throw new UserError('Keine gültige JSON-Datei.'); }
    if (!isObj(d)) throw new UserError('Ungültiges Layout: kein Objekt.');
    const extra = Object.keys(d).filter(k => !['format', 'v', 'name', 'pages'].includes(k));
    if (extra.length) throw new UserError('Ungültiges Layout: unbekanntes Feld „' + cut(extra[0], 30) + '“.');
    if (d.format !== FORMAT) throw new UserError('Das ist keine VRC-Nexus-Layout-Datei.');
    if (d.v !== VERSION) throw new UserError('Layout-Version ' + cut(str(d.v), 8) + ' wird nicht unterstützt.');
    if (typeof d.name !== 'string' || !plain(d.name, 40)) throw new UserError('Ungültiges Layout: Name fehlt.');
    if (plain(d.name, 200) !== d.name.replace(/\s+/g, ' ').trim() || Array.from(d.name).length > 40) throw new UserError('Ungültiges Layout: Name enthält unzulässige Zeichen oder ist zu lang (höchstens 40).');
    if (!isObj(d.pages)) throw new UserError('Ungültiges Layout: „pages“ fehlt.');
    const keys = Object.keys(d.pages);
    if (!keys.length) throw new UserError('Das Layout ist leer.');
    if (keys.length > 120) throw new UserError('Ungültiges Layout: zu viele Seiten (höchstens 120).');
    for (const p of keys) {
        if (!PAGE_RE.test(p)) throw new UserError('Ungültiger Seiten-Schlüssel „' + cut(p, 40) + '“.');
        if (ADULT.test(p)) throw new UserError('Layout-Dateien dürfen keine 18+-Seiten enthalten.');
        if (IDLIKE.test(p)) throw new UserError('Layout-Dateien dürfen keine Kennungen enthalten („' + cut(p, 40) + '“).');
        const cards = d.pages[p];
        if (!isObj(cards)) throw new UserError('Ungültige Seite „' + cut(p, 40) + '“.');
        const ck = Object.keys(cards);
        if (!ck.length || ck.length > 120) throw new UserError('Seite „' + cut(p, 40) + '“: 1 bis 120 Einträge erlaubt.');
        for (const c of ck) {
            const v = cards[c], m = /^@(cols|order|hide):([a-z0-9_-]{1,60})$/.exec(c), name = m ? m[2] : c;
            if (!m && !CARD_RE.test(c)) throw new UserError('Ungültiger Kachel-Schlüssel „' + cut(c, 40) + '“.');
            if (ADULT.test(name)) throw new UserError('Layout-Dateien dürfen keine 18+-Kacheln enthalten.');
            if (IDLIKE.test(name)) throw new UserError('Layout-Dateien dürfen keine Kennungen enthalten („' + cut(name, 40) + '“).');
            if (!m) { if (!SIZES.includes(v)) throw new UserError('Ungültige Größe bei „' + cut(c, 40) + '“ (nur s, m, l, xl).'); continue; }
            if (m[1] === 'cols') { if (typeof v !== 'string' || !/^[1-4]$/.test(v)) throw new UserError('Ungültige Spaltenzahl bei „' + cut(c, 40) + '“ (1–4).'); continue; }
            if (!Array.isArray(v) || !v.length || v.length > 120) throw new UserError('Ungültige Liste bei „' + cut(c, 40) + '“.');
            for (const x of v) {
                if (typeof x !== 'string' || !CARD_RE.test(x)) throw new UserError('Ungültiger Eintrag in „' + cut(c, 40) + '“.');
                if (ADULT.test(x) || IDLIKE.test(x)) throw new UserError('Layout-Dateien dürfen keine 18+-Kacheln oder Kennungen enthalten.');
            }
            if (new Set(v).size !== v.length) throw new UserError('Doppelte Einträge in „' + cut(c, 40) + '“.');
        }
    }
    const pages = stripPages(d.pages, true);
    return { name: plain(d.name, 40), pages, summary: summary(pages) };
}

/** Layout auf ui.card_sizes anwenden: replace = alle (nicht-18+) Seiten ersetzen, merge = nur die Seiten des Layouts.
 *  18+-Seiten des Geräts bleiben immer, wie sie sind. */
function applyPages(current, pages, mode) {
    const out = {};
    for (const [p, v] of Object.entries(isObj(current) ? current : {})) if (ADULT.test(p) || mode === 'merge') out[p] = v;
    for (const [p, v] of Object.entries(stripPages(pages, false))) out[p] = v;
    return out;
}

class Layouts {
    constructor(app) { this.app = app; }
    get s() { return this.app.settings; }
    named() { return cleanLayouts(this.s.get('ui.layouts')); }
    find(name) { const n = plain(name, 40).toLowerCase(), l = this.named().find(x => x.name.toLowerCase() === n); if (!l) throw new UserError('Layout nicht gefunden.'); return l; }
    async action(act, input) {
        input = input || {};
        switch (act) {
            case 'layout_list': return { layouts: this.named().map(l => ({ name: l.name, ts: l.ts, summary: summary(l.pages) })), builtin: BUILTIN, workspaces: cleanWorkspaces(this.s.get('ui.workspaces')) };
            case 'layout_save': {   // aktuelles Layout (ohne 18+) unter einem Namen merken; gleicher Name = ersetzen
                const name = plain(input.name, 40);
                if (!name) throw new UserError('Bitte einen Namen eingeben.');
                const pages = stripPages(this.s.get('ui.card_sizes'), false);
                if (!Object.keys(pages).length) throw new UserError('Noch nichts angepasst – erst unter „\uE05E Layout“ Kacheln ändern.');
                const list = this.named().filter(l => l.name.toLowerCase() !== name.toLowerCase());
                if (list.length >= MAX_LAYOUTS) throw new UserError('Höchstens ' + MAX_LAYOUTS + ' Layouts – bitte erst eins löschen.');
                list.unshift({ name, ts: Math.floor(Date.now() / 1000), pages });
                this.s.save({ 'ui.layouts': list });
                return { msg: 'Layout „' + name + '“ gespeichert.', layouts: this.named().map(l => ({ name: l.name, ts: l.ts, summary: summary(l.pages) })) };
            }
            case 'layout_delete': {
                const l = this.find(input.name);
                this.s.save({ 'ui.layouts': this.named().filter(x => x.name !== l.name) });
                return { msg: 'Layout „' + l.name + '“ gelöscht.' };
            }
            case 'layout_export': {   // benanntes Layout oder (ohne Namen) das aktuelle
                const l = str(input.name) ? this.find(input.name) : { name: plain(input.title, 40) || 'Mein Layout', pages: this.s.get('ui.card_sizes') };
                const r = exportLayout(l.pages, l.name);
                if (!r.summary.pages) throw new UserError('Dieses Layout enthält nichts, was sich teilen lässt.');
                return r;
            }
            case 'layout_check': return parseLayout(input.text);   // Vorschau: geprüft, aber noch nicht angewendet
            case 'layout_apply': {
                const mode = str(input.mode) === 'merge' ? 'merge' : 'replace';
                const src = str(input.text) ? parseLayout(input.text) : this.find(input.name);
                const r = this.s.save({ 'ui.card_sizes': applyPages(this.s.get('ui.card_sizes'), src.pages, mode) });
                return { msg: 'Layout „' + src.name + '“ übernommen.', card_sizes: r.settings['ui.card_sizes'] };
            }
            case 'layout_import': {   // geprüfte Datei als benanntes Layout ablegen (ohne anzuwenden)
                const src = parseLayout(input.text);
                let name = src.name, i = 2;
                const list = this.named();
                while (list.some(l => l.name.toLowerCase() === name.toLowerCase())) name = cut(src.name, 36) + ' (' + i++ + ')';
                if (list.length >= MAX_LAYOUTS) throw new UserError('Höchstens ' + MAX_LAYOUTS + ' Layouts – bitte erst eins löschen.');
                list.unshift({ name, ts: Math.floor(Date.now() / 1000), pages: src.pages });
                this.s.save({ 'ui.layouts': list });
                return { msg: 'Layout „' + name + '“ gespeichert.', name };
            }
            case 'layout_reset_all': {   // alle Seiten auf Standard (18+-Seiten bleiben, wie sie sind)
                const keep = {};
                for (const [p, v] of Object.entries(this.s.get('ui.card_sizes') || {})) if (ADULT.test(p)) keep[p] = v;
                const r = this.s.save({ 'ui.card_sizes': keep });
                return { msg: 'Alle Seiten zurückgesetzt.', card_sizes: r.settings['ui.card_sizes'] };
            }
            case 'layout_ws_save': {   // Arbeitsbereiche speichern (eigene + bearbeitete eingebaute)
                let data = input.data;
                if (typeof data === 'string') { try { data = JSON.parse(data); } catch (e) { throw new UserError('Ungültige Daten.'); } }
                const r = this.s.save({ 'ui.workspaces': data });
                return { msg: 'Arbeitsbereiche gespeichert.', workspaces: r.settings['ui.workspaces'] };
            }
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { Layouts, BUILTIN, cleanWorkspaces, cleanWorkspace, cleanLayouts, cleanPage, stripPages, exportLayout, parseLayout, applyPages, summary, ADULT, IDLIKE, FORMAT };
