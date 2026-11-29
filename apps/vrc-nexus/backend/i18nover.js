'use strict';
/*
 * 9.2: 🌍 Community-Übersetzungen – eigene Ersatz-Texte je Sprache (auch neue Sprachen).
 *   • Liegen nur bei dir: userData/i18n-override.json (Handy: in der App-Datenbank). Die Übersetzungen der App
 *     (renderer/i18n/*.tsv) werden nie verändert.
 *   • Die Oberfläche prüft und zeigt eine Vorschau (renderer/js/nexus-i18n-tools.js); hier wird beim Speichern jeder Text
 *     noch einmal geprüft (Platzhalter #, kein HTML/Skript, keine Steuerzeichen, Größe) – Ungültiges wird abgelehnt.
 */
const fs = require('fs');
const path = require('path');
const { str, UserError } = require('./util');
const T = require('../renderer/js/nexus-i18n-tools');

const FILE = 'i18n-override.json';
const MAX_BYTES = 6 * 1048576;

class I18nOverride {
    constructor(app) { this.app = app; }
    file() { const ud = this.app.tools && this.app.tools.userData; return !this.app.mobile && ud ? path.join(ud, FILE) : ''; }
    load() {
        let raw = null;
        const f = this.file();
        try { raw = f ? (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '') : this.app.db.setting('i18n_override', ''); } catch (e) { raw = ''; }
        if (!raw) return T.clean(null);
        try { return T.clean(JSON.parse(raw)); } catch (e) { return T.clean(null); }
    }
    write(o) {
        const json = JSON.stringify(T.clean(o));
        if (json.length > MAX_BYTES) throw new UserError('Zu viele eigene Übersetzungen (höchstens 6 MB).');
        const f = this.file();
        if (!f) { this.app.db.setSetting('i18n_override', json); return; }
        fs.mkdirSync(path.dirname(f), { recursive: true });
        if (fs.existsSync(f)) { try { fs.copyFileSync(f, f + '.bak'); } catch (e) { /* egal */ } }   // vorherigen Stand als Reserve behalten
        const tmp = f + '.tmp';
        fs.writeFileSync(tmp, json);
        fs.renameSync(tmp, f);
    }
    summary(o = this.load()) { return Object.entries(o.langs).map(([lang, v]) => ({ lang, name: v.name, count: Object.keys(v.strings).length, updated: v.updated, builtin: T.BUILTIN.includes(lang) })); }
    /** strings: { deutsch: übersetzung } – jeder Text wird geprüft; ein Fehler → nichts gespeichert */
    save(lang, name, strings) {
        const l = T.normLang(lang);
        if (!l || l === 'de') throw new UserError('Ungültige Sprache.');
        let s = strings;
        if (typeof s === 'string') { try { s = JSON.parse(s); } catch (e) { throw new UserError('Ungültige Daten.'); } }
        if (!s || typeof s !== 'object' || Array.isArray(s)) throw new UserError('Ungültige Daten.');
        const changes = [];
        for (const [de, value] of Object.entries(s)) {
            const why = T.check(de, value);
            if (typeof value !== 'string' || why) throw new UserError('Abgelehnt: „' + str(de).slice(0, 60) + '“ – ' + (why || 'kein Text'));
            changes.push({ de, value: value.trim() });
        }
        if (!changes.length) throw new UserError('Keine Änderungen.');
        let o;
        try { o = T.merge(this.load(), l, name, changes); } catch (e) { throw new UserError(e.message); }
        this.write(o);
        return { over: o, summary: this.summary(o), msg: changes.length + ' Übersetzung(en) für „' + l + '“ übernommen (nur auf diesem Gerät).' };
    }
    reset(lang) {
        const o = this.load(), l = T.normLang(lang);
        if (!o.langs[l]) throw new UserError('Für diese Sprache gibt es keine eigenen Übersetzungen.');
        delete o.langs[l];
        this.write(o);
        return { over: o, summary: this.summary(o), msg: 'Eigene Übersetzungen für „' + l + '“ entfernt.' };
    }
    async action(act, input) {
        switch (act) {
            case 'i18n_over_get': { const o = this.load(); return { over: o, summary: this.summary(o) }; }
            case 'i18n_over_save': return this.save(input.lang, str(input.name), input.strings);
            case 'i18n_over_reset': return this.reset(input.lang);
        }
        throw new UserError('Unbekannte Aktion.');
    }
}
module.exports = { I18nOverride, FILE };
