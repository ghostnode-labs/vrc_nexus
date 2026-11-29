/* VRC Nexus – Community-Übersetzungen (9.2): reine Hilfsfunktionen ohne DOM, gleich in Oberfläche, Backend und CLI
 * (scripts/i18n-community.js). Quelle ist immer Deutsch (Schlüssel = deutscher Text, wie in renderer/i18n/*.tsv).
 *   • exportPack: fehlende/veraltete Texte einer Sprache als Datei (JSON „nexus-i18n“; zum Ausfüllen von „translation“)
 *   • parsePack:  Datei lesen – JSON-Paket oder einfache TSV (Deutsch<TAB>Übersetzung, Kopfzeile „// lang: es“)
 *   • validate:   Platzhalter # gleich, kein HTML/Skript, keine Steuerzeichen, keine Doppelten, nur bekannte Texte
 *   • diff/merge: Vorschau gegen den aktuellen Stand und Übernahme in die eigene Ersatz-Datei (nie in die tsv der App)
 * Eingebaute Sprachen: en, fr, ja. Neue Sprachen (z. B. es, pt-BR) können über die Community dazukommen. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.NexusI18nTools = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';
    const BUILTIN = ['en', 'fr', 'ja'];
    const FORMAT = 'nexus-i18n';
    const MAX_LEN = 2000, MAX_ENTRIES = 20000;
    const LANG_RX = /^[a-zA-Z]{2,3}(-[A-Za-z]{2,4})?$/;
    const TAG_RX = /<\s*\/?\s*(script|style|iframe|frame|img|svg|math|a|object|embed|link|meta|base|form|input|button|textarea|select|video|audio|source|body|html|head|template|details|marquee|div|span|p|b|i|u)\b/i;
    const hashes = s => (String(s).match(/#/g) || []).length;
    const count = (s, c) => String(s).split(c).length - 1;
    const normLang = l => { const s = String(l || '').trim(); if (!LANG_RX.test(s)) return ''; const [a, b] = s.split('-'); return b ? a.toLowerCase() + '-' + (b.length === 2 ? b.toUpperCase() : b[0].toUpperCase() + b.slice(1).toLowerCase()) : a.toLowerCase(); };

    /** renderer/i18n/*.tsv lesen → [{ de, en, fr, ja, file, line }] (nur gültige Zeilen) */
    function parseTsv(text, file) {
        const rows = [];
        String(text || '').split(/\r?\n/).forEach((line, i) => {
            if (!line.trim() || line.startsWith('//')) return;
            const c = line.split('\t');
            if (c.length !== 4 || c.some(x => !x.trim())) return;
            rows.push({ de: c[0].trim(), en: c[1].trim(), fr: c[2].trim(), ja: c[3].trim(), file: file || '', line: i + 1 });
        });
        return rows;
    }
    /** Zeilen → Quelle { keys:[de…], tr:{ en:{}, fr:{}, ja:{} } } (spätere Zeile gewinnt, wie i18n-build.js) */
    function sourceFromRows(rows) {
        const tr = { en: {}, fr: {}, ja: {} }, seen = new Set(), keys = [];
        for (const r of rows) { if (!seen.has(r.de)) { seen.add(r.de); keys.push(r.de); } for (const l of BUILTIN) tr[l][r.de] = r[l]; }
        return { keys, tr };
    }
    /** window.NexusDict → Quelle */
    function sourceFromDict(dict) {
        const d = dict || {}, keys = Object.keys(d.en || {}), tr = {};
        for (const l of BUILTIN) tr[l] = Object.assign({}, d[l] || {});
        return { keys, tr };
    }

    /** Einzelnen Text prüfen → '' (in Ordnung) oder Grund */
    function check(de, value) {
        const v = String(value === undefined || value === null ? '' : value);
        if (!v.trim()) return 'leer';
        if (v.length > MAX_LEN) return 'zu lang';
        if (/[\u0000-\u001f\u007f‪-‮⁦-⁩]/.test(v)) return 'Steuerzeichen';
        if (hashes(v) !== hashes(de)) return 'Platzhalter # passt nicht (' + hashes(de) + ' erwartet)';
        if (count(v, '<') !== count(de, '<') || count(v, '>') !== count(de, '>')) return 'HTML/spitze Klammern nicht erlaubt';
        if (TAG_RX.test(v) && !TAG_RX.test(de)) return 'HTML nicht erlaubt';
        if (/&(#\d+|#x[0-9a-f]+|[a-z][a-z0-9]{1,30});/i.test(v)) return 'HTML-Entitäten nicht erlaubt';
        if (/javascript:|data:text\/html|\bon[a-z]{3,}\s*=/i.test(v)) return 'Skript nicht erlaubt';
        if (/\{\{|\$\{/.test(v) && !/\{\{|\$\{/.test(de)) return 'Vorlagen-Syntax nicht erlaubt';
        return '';
    }
    /** Stand einer Sprache: eingebaut + eigene Ersatz-Texte */
    function current(src, over, lang) {
        const o = (over && over.langs && over.langs[lang] && over.langs[lang].strings) || {};
        return Object.assign({}, (src.tr && src.tr[lang]) || {}, o);
    }
    /** Status je Text: missing (fehlt), same (= Deutsch, vermutlich unübersetzt), broken (Platzhalter/HTML falsch), ok */
    function status(de, value) {
        if (value === undefined || value === null || !String(value).trim()) return 'missing';
        if (check(de, value)) return 'broken';
        if (String(value) === de && /\p{L}{4,}/u.test(de) && !/^[\p{Lu}\d\s.\-+/]+$/u.test(de)) return 'same';
        return 'ok';
    }
    /** Datei mit fehlenden/veralteten Texten (mode 'missing') oder allen Texten (mode 'all') */
    function exportPack({ src, over, lang, name, mode = 'missing', app = '' }) {
        const l = normLang(lang);
        if (!l || l === 'de') throw new Error('Ungültige Sprache.');
        const cur = current(src, over, l), strings = [];
        const n = { missing: 0, same: 0, broken: 0, ok: 0 };
        for (const de of src.keys) {
            const st = status(de, cur[de]);
            n[st]++;
            if (mode !== 'all' && st === 'ok') continue;
            strings.push({ de, current: cur[de] === undefined ? '' : String(cur[de]), status: st, translation: '' });
        }
        const o = (over && over.langs && over.langs[l]) || {};
        const stale = Object.keys(o.strings || {}).filter(k => !src.keys.includes(k));
        return { format: FORMAT, version: 1, lang: l, name: String(name || o.name || '').slice(0, 40), base: 'de', app: String(app || ''), generated: new Date().toISOString(),
            total: src.keys.length, counts: n, stale: stale.length,
            hint: 'Fill in "translation" (keep # placeholders, no HTML). Leave empty to skip. / „translation“ ausfüllen (# behalten, kein HTML). Leer = überspringen.',
            strings };
    }
    /** Datei lesen: JSON-Paket oder TSV (Deutsch<TAB>Übersetzung) → { lang, name, entries:[{ de, value, line }] } */
    function parsePack(text, fallbackLang) {
        const t = String(text || '').replace(/^﻿/, '');
        if (t.length > 8 * 1048576) throw new Error('Datei zu groß (höchstens 8 MB).');
        let lang = '', name = '';
        const entries = [];
        if (/^\s*[{[]/.test(t)) {
            let d;
            try { d = JSON.parse(t); } catch (e) { throw new Error('Keine gültige JSON-Datei.'); }
            if (!d || typeof d !== 'object' || Array.isArray(d) || d.format !== FORMAT) throw new Error('Das ist keine Nexus-Übersetzungsdatei (format „' + FORMAT + '“).');
            lang = d.lang; name = d.name || '';
            const list = Array.isArray(d.strings) ? d.strings : [];
            list.forEach((s, i) => { if (s && typeof s === 'object' && typeof s.de === 'string') entries.push({ de: s.de.trim(), value: typeof s.translation === 'string' ? s.translation.trim() : '', line: i + 1 }); });
        } else {
            t.split(/\r?\n/).forEach((line, i) => {
                const m = /^\/\/\s*(lang|name)\s*:\s*(.+)$/i.exec(line.trim());
                if (m) { if (m[1].toLowerCase() === 'lang') lang = m[2].trim(); else name = m[2].trim(); return; }
                if (!line.trim() || line.startsWith('//')) return;
                const c = line.split('\t');
                entries.push({ de: (c[0] || '').trim(), value: (c.length >= 2 ? c[c.length - 1] : '').trim(), line: i + 1, cols: c.length });
            });
        }
        lang = normLang(lang || fallbackLang);
        if (!lang) throw new Error('Sprache fehlt oder ist ungültig (z. B. „en“, „es“, „pt-BR“).');
        if (lang === 'de') throw new Error('Deutsch ist die Quelle und kann nicht ersetzt werden.');
        if (entries.length > MAX_ENTRIES) throw new Error('Zu viele Einträge (höchstens ' + MAX_ENTRIES + ').');
        return { lang, name: String(name).replace(/[<>&"]/g, '').slice(0, 40), entries };
    }
    /** Prüfen + Vorschau gegen den aktuellen Stand → { lang, name, changes:[{ de, old, value, kind:'new'|'changed' }], same, skipped, errors:[{ de, value, line, reason }] } */
    function validate(pack, src, over) {
        const keys = new Set(src.keys), cur = current(src, over, pack.lang), seen = new Map();
        const changes = [], errors = [];
        let same = 0, skipped = 0;
        for (const e of pack.entries) {
            if (e.cols !== undefined && e.cols < 2) { errors.push({ de: e.de, value: '', line: e.line, reason: 'Spalte fehlt (Deutsch<TAB>Übersetzung)' }); continue; }
            if (!e.value) { skipped++; continue; }
            if (!keys.has(e.de)) { errors.push({ de: e.de, value: e.value, line: e.line, reason: 'unbekannter Text (veraltet?)' }); continue; }
            if (seen.has(e.de)) { errors.push({ de: e.de, value: e.value, line: e.line, reason: seen.get(e.de) === e.value ? 'doppelt' : 'doppelt mit anderer Übersetzung' }); continue; }
            seen.set(e.de, e.value);
            const r = check(e.de, e.value);
            if (r) { errors.push({ de: e.de, value: e.value, line: e.line, reason: r }); continue; }
            if (cur[e.de] === e.value) { same++; continue; }
            changes.push({ de: e.de, old: cur[e.de] === undefined ? '' : String(cur[e.de]), value: e.value, kind: cur[e.de] === undefined || !String(cur[e.de]).trim() ? 'new' : 'changed' });
        }
        return { lang: pack.lang, name: pack.name, changes, same, skipped, errors };
    }
    /** Änderungen in die Ersatz-Daten übernehmen (neues Objekt) */
    function merge(over, lang, name, changes) {
        const l = normLang(lang);
        if (!l || l === 'de') throw new Error('Ungültige Sprache.');
        const o = { version: 1, langs: {} };
        for (const [k, v] of Object.entries((over && over.langs) || {})) o.langs[k] = { name: v.name || '', strings: Object.assign({}, v.strings || {}), updated: v.updated || 0 };
        const t = o.langs[l] || (o.langs[l] = { name: '', strings: {}, updated: 0 });
        if (name) t.name = String(name).replace(/[<>&"]/g, '').slice(0, 40);
        for (const c of changes) { if (check(c.de, c.value)) throw new Error('Ungültiger Text: ' + c.de.slice(0, 60)); t.strings[c.de] = c.value; }
        if (Object.keys(t.strings).length > MAX_ENTRIES) throw new Error('Zu viele Einträge.');
        t.updated = Date.now();
        return o;
    }
    /** Ersatz-Daten (von der Festplatte oder vom Backend) bereinigen – alles Ungültige fällt weg */
    function clean(over) {
        const o = { version: 1, langs: {} };
        if (!over || typeof over !== 'object') return o;
        for (const [k, v] of Object.entries(over.langs || {})) {
            const l = normLang(k);
            if (!l || l === 'de' || !v || typeof v !== 'object') continue;
            const strings = {};
            let n = 0;
            for (const [de, val] of Object.entries(v.strings || {})) { if (n >= MAX_ENTRIES) break; if (typeof val === 'string' && de.length <= MAX_LEN && !check(de, val)) { strings[de] = val; n++; } }
            o.langs[l] = { name: String(v.name || '').replace(/[<>&"]/g, '').slice(0, 40), strings, updated: Number(v.updated) || 0 };
        }
        return o;
    }
    /** TSV-Export (für Tabellen): Kopf „// lang: xx“, dann Deutsch<TAB>aktuell<TAB>Übersetzung */
    function packToTsv(pack) {
        const esc = s => String(s).replace(/[\t\r\n]+/g, ' ');
        return ['// lang: ' + pack.lang, pack.name ? '// name: ' + pack.name : '', '// Deutsch\taktuell / current\tÜbersetzung / translation'].filter(Boolean)
            .concat(pack.strings.map(s => esc(s.de) + '\t' + esc(s.current) + '\t' + esc(s.translation))).join('\n') + '\n';
    }
    return { BUILTIN, FORMAT, LANG_RX, normLang, parseTsv, sourceFromRows, sourceFromDict, check, status, current, exportPack, parsePack, validate, merge, clean, packToTsv };
});
