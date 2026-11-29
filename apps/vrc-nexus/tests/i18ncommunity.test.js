'use strict';
/* 9.2 Öffnung & Föderation – Community-Übersetzungen: Prüfregeln (renderer/js/nexus-i18n-tools.js), CLI (scripts/i18n-community.js),
 * eigene Ersatz-Datei im Backend (backend/i18nover.js). Die tsv der App werden nie verändert. Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { openDatabase } = require('../backend/db');

module.exports = test => {
    test('9.2: Community-Übersetzungen – Export fehlender Texte, Import mit Prüfung (#, kein HTML, keine Doppelten), Vorschau, eigene Ersatz-Datei, CLI', async () => {
        const T = require('../renderer/js/nexus-i18n-tools');
        // Prüfregeln
        assert.strictEqual(T.check('# Freunde', '# friends'), '');
        assert.match(T.check('# Freunde', 'friends'), /Platzhalter/);
        assert.match(T.check('Freunde', '# friends'), /Platzhalter/);
        assert.match(T.check('Freunde', '<b>Friends</b>'), /HTML/);
        assert.match(T.check('Freunde', '<img src=x onerror=alert(1)>'), /HTML/);
        assert.match(T.check('Freunde', 'Friends &amp; more'), /Entitäten/);
        assert.match(T.check('Freunde', 'javascript:alert(1)'), /Skript/);
        assert.match(T.check('Freunde', 'a onclick = x'), /Skript/);
        assert.match(T.check('Freunde', 'Fri\u0007ends'), /Steuerzeichen/);
        assert.match(T.check('Freunde', 'Fr‮iends'), /Steuerzeichen/, 'keine Richtungs-Tricks');
        assert.match(T.check('Freunde', '   '), /leer/);
        assert.match(T.check('Freunde', 'x'.repeat(2001)), /zu lang/);
        assert.strictEqual(T.check('Discord zeigt „Spielt <Welt>“', 'Discord shows “Playing <world>”'), '', 'spitze Klammern wie im Original erlaubt');
        assert.match(T.check('Discord zeigt „Spielt <Welt>“', 'Discord shows Playing <world> <b>'), /Klammern/);
        assert.deepStrictEqual([T.normLang('PT-br'), T.normLang('es'), T.normLang('x'), T.normLang('de-DE<')], ['pt-BR', 'es', '', '']);
        // Quelle aus den echten tsv
        const cli = require('../scripts/i18n-community');
        const src = cli.source();
        assert.ok(src.keys.length > 5000 && src.tr.en['Freunde'], 'Quelle geladen');
        // Export einer neuen Sprache: alles fehlt
        let pack = T.exportPack({ src, over: null, lang: 'es', name: 'Español', app: '9.x' });
        assert.ok(pack.format === 'nexus-i18n' && pack.lang === 'es' && pack.strings.length === src.keys.length && pack.counts.missing === src.keys.length);
        assert.ok(pack.strings.every(s => s.status === 'missing' && s.translation === ''));
        // eingebaute Sprache: nur fehlende/„wie Deutsch“/fehlerhafte
        const en = T.exportPack({ src, over: null, lang: 'en' });
        assert.ok(en.strings.length < src.keys.length && en.strings.every(s => s.status !== 'ok'));
        assert.throws(() => T.exportPack({ src, lang: 'de' }), /Ungültige Sprache/);
        // Import (JSON): neu, unverändert, leer, Fehler, Doppelte, unbekannt
        const pick = pack.strings.find(s => s.de === 'Freunde'), withHash = pack.strings.find(s => /#/.test(s.de) && s.de.split('#').length === 2);
        pick.translation = 'Amigos';
        withHash.translation = withHash.de.replace(/[^#\s]+/g, 'x');
        const dupe = Object.assign({}, pick, { translation: 'Amigas' });
        const bad = pack.strings.find(s => s.de === 'Einstellungen'); bad.translation = '<script>alert(1)</script>';
        const file = JSON.stringify(Object.assign({}, pack, { strings: [pick, withHash, bad, dupe, { de: 'Gibt es nicht 12345', translation: 'Nope' }, { de: 'Welten', translation: '' }] }));
        let v = T.validate(T.parsePack(file), src, null);
        assert.strictEqual(v.lang, 'es'); assert.strictEqual(v.name, 'Español');
        assert.deepStrictEqual(v.changes.map(c => [c.de, c.value, c.kind]), [['Freunde', 'Amigos', 'new'], [withHash.de, withHash.translation, 'new']]);
        assert.deepStrictEqual(v.errors.map(e => e.reason).sort(), ['HTML/spitze Klammern nicht erlaubt', 'doppelt mit anderer Übersetzung', 'unbekannter Text (veraltet?)'].sort());
        assert.strictEqual(v.skipped, 1 + 0);
        assert.throws(() => T.parsePack('{"format":"anders"}'), /keine Nexus-Übersetzungsdatei/);
        assert.throws(() => T.parsePack('{kaputt', 'es'), /JSON/);
        assert.throws(() => T.parsePack(JSON.stringify({ format: 'nexus-i18n', lang: 'de', strings: [] })), /Quelle/);
        // Import (TSV aus dem Export): Kopfzeile mit Sprache, letzte Spalte = Übersetzung
        const tsv = T.packToTsv({ lang: 'fr', name: '', strings: [{ de: 'Freunde', current: 'Amis', translation: 'Copains' }, { de: 'Welten', current: 'Mondes', translation: '' }] });
        v = T.validate(T.parsePack(tsv), src, null);
        assert.deepStrictEqual([v.lang, v.changes.length, v.changes[0].kind, v.changes[0].old, v.skipped], ['fr', 1, 'changed', 'Amis', 1]);
        v = T.validate(T.parsePack('// lang: ja\nFreunde\n'), src, null);
        assert.match(v.errors[0].reason, /Spalte fehlt/);
        // Übernahme → eigene Ersatz-Daten; erneuter Import derselben Datei = unverändert
        const over = T.merge(null, 'es', 'Español', T.validate(T.parsePack(file), src, null).changes);
        assert.strictEqual(over.langs.es.strings.Freunde, 'Amigos');
        v = T.validate(T.parsePack(file), src, over); assert.strictEqual(v.changes.length, 0); assert.strictEqual(v.same, 2);
        assert.throws(() => T.merge(null, 'es', '', [{ de: 'Freunde', value: '<b>x</b>' }]), /Ungültiger Text/);
        // eingeschmuggelte Ersatz-Datei wird bereinigt
        const cleaned = T.clean({ langs: { es: { name: 'Es<script>', strings: { Freunde: 'ok', Welten: '<img src=x onerror=1>' } }, de: { strings: { Freunde: 'x' } }, 'b@d': {} } });
        assert.deepStrictEqual(Object.keys(cleaned.langs), ['es']); assert.deepStrictEqual(cleaned.langs.es.strings, { Freunde: 'ok' }); assert.ok(!cleaned.langs.es.name.includes('<'));

        // CLI: export → check → apply in eine eigene Datei; die tsv der App bleiben unverändert
        const dir = path.join(__dirname, '..', 'renderer', 'i18n');
        const sum = () => crypto.createHash('sha256').update(fs.readdirSync(dir).sort().map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n')).digest('hex');
        const before = sum(), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-i18c-')), lines = [];
        const out = s => lines.push(s);
        assert.strictEqual(cli.run(['export', 'es', '--out', path.join(tmp, 'es.json')], out), 0);
        const ex = JSON.parse(fs.readFileSync(path.join(tmp, 'es.json'), 'utf8'));
        ex.strings.find(s => s.de === 'Freunde').translation = 'Amigos';
        fs.writeFileSync(path.join(tmp, 'es.json'), JSON.stringify(ex));
        assert.strictEqual(cli.run(['check', path.join(tmp, 'es.json')], out), 0);
        ex.strings.find(s => s.de === 'Welten').translation = 'Mundos <iframe>';
        fs.writeFileSync(path.join(tmp, 'bad.json'), JSON.stringify(ex));
        assert.strictEqual(cli.run(['check', path.join(tmp, 'bad.json')], out), 1);
        assert.ok(lines.some(l => /✖ Zeile/.test(l)));
        assert.strictEqual(cli.run(['apply', path.join(tmp, 'bad.json'), '--over', path.join(tmp, 'over.json')], out), 1, 'mit Fehlern wird nichts übernommen');
        assert.ok(!fs.existsSync(path.join(tmp, 'over.json')));
        assert.throws(() => cli.run(['apply', path.join(tmp, 'es.json')], out), /--over/);
        assert.strictEqual(cli.run(['apply', path.join(tmp, 'es.json'), '--over', path.join(tmp, 'over.json'), '--name', 'Español'], out), 0);
        assert.strictEqual(JSON.parse(fs.readFileSync(path.join(tmp, 'over.json'), 'utf8')).langs.es.strings.Freunde, 'Amigos');
        assert.strictEqual(cli.run(['stats', '--over', path.join(tmp, 'over.json')], out), 0);
        assert.ok(lines.some(l => /^es /.test(l)));
        assert.strictEqual(cli.run(['export', 'fr', '--tsv', '--out', path.join(tmp, 'fr.tsv')], out), 0);
        assert.ok(fs.readFileSync(path.join(tmp, 'fr.tsv'), 'utf8').startsWith('// lang: fr'));
        assert.strictEqual(sum(), before, 'renderer/i18n/*.tsv unverändert');

        // Backend: eigene Ersatz-Datei in userData, Prüfung beim Speichern, Reserve-Kopie, Zurücksetzen
        const { NexusApp } = require('../backend/app');
        const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-i18o-'));
        const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, host: { userData: ud } });
        app.game.osc.stopListen(); app.tools.alert = () => {};
        try {
            let r = await app.post({ act: 'i18n_over_get' }, {}); assert.deepStrictEqual(r.summary, []);
            await assert.rejects(app.post({ act: 'i18n_over_save', lang: 'es', strings: JSON.stringify({ Freunde: '<b>Amigos</b>' }) }, {}), /Abgelehnt/);
            await assert.rejects(app.post({ act: 'i18n_over_save', lang: 'de', strings: JSON.stringify({ Freunde: 'x' }) }, {}), /Ungültige Sprache/);
            await assert.rejects(app.post({ act: 'i18n_over_save', lang: 'es', strings: JSON.stringify({ '# Freunde': 'Amigos' }) }, {}), /Platzhalter/);
            assert.ok(!fs.existsSync(path.join(ud, 'i18n-override.json')), 'Abgelehntes wird nicht gespeichert');
            r = await app.post({ act: 'i18n_over_save', lang: 'es', name: 'Español', strings: JSON.stringify({ Freunde: 'Amigos', '# Freunde': '# amigos' }) }, {});
            assert.deepStrictEqual(r.summary.map(s => [s.lang, s.name, s.count, s.builtin]), [['es', 'Español', 2, false]]);
            r = await app.post({ act: 'i18n_over_save', lang: 'en', strings: JSON.stringify({ Freunde: 'Buddies' }) }, {});
            assert.ok(fs.existsSync(path.join(ud, 'i18n-override.json.bak')), 'vorheriger Stand als Reserve');
            const disk = JSON.parse(fs.readFileSync(path.join(ud, 'i18n-override.json'), 'utf8'));
            assert.deepStrictEqual([disk.langs.es.strings.Freunde, disk.langs.en.strings.Freunde], ['Amigos', 'Buddies']);
            // von Hand manipulierte Datei: Ungültiges fällt beim Laden weg
            disk.langs.en.strings.Welten = '<img src=x onerror=alert(1)>';
            fs.writeFileSync(path.join(ud, 'i18n-override.json'), JSON.stringify(disk));
            r = await app.post({ act: 'i18n_over_get' }, {}); assert.ok(!('Welten' in r.over.langs.en.strings));
            r = await app.post({ act: 'i18n_over_reset', lang: 'en' }, {}); assert.deepStrictEqual(Object.keys(r.over.langs), ['es']);
            await assert.rejects(app.post({ act: 'i18n_over_reset', lang: 'en' }, {}), /keine eigenen/);
            // Community-Sprache lässt sich als App-Sprache wählen
            app.settings.save({ 'ui.lang': 'es' }); assert.strictEqual(app.settings.get('ui.lang'), 'es');
            app.settings.save({ 'ui.lang': 'x"><b' }); assert.strictEqual(app.settings.get('ui.lang'), 'auto');
        } finally { app.tools.stop && app.tools.stop(); }
    });
};
