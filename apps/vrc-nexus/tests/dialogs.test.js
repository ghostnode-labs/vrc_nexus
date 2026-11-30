'use strict';
/* 9.5.2 – eingebaute Dialoge (renderer/js/nexus-dialog.js) statt prompt()/confirm()/alert().
 * Prüft ohne Browser: Modul + Stil + Einbindung, Texte, und dass im Renderer kein nacktes prompt(/confirm(/alert( mehr vorkommt
 * (Electron gibt für window.prompt() nichts zurück → Funktionen taten still nichts). Das Verhalten im Browser prüft tests/ui/dialogs.js. */
const assert = require('assert'), fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..', 'renderer');
module.exports = test => {
    test('Dialoge: kein nacktes prompt()/confirm()/alert() im Renderer', () => {
        const bad = [];
        const dirs = [path.join(R, 'js'), path.join(__dirname, '..', '..', 'vrc-nexus-android', 'src')];
        for (const d of dirs) {
            if (!fs.existsSync(d)) continue;
            for (const f of fs.readdirSync(d).filter(x => x.endsWith('.js') && x !== 'i18n-dict.js' && x !== 'nexus-dialog.js')) {
                fs.readFileSync(path.join(d, f), 'utf8').split('\n').forEach((line, i) => {
                    const t = line.trim();
                    if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) return;
                    if (/(^|[^\w.$])(window\.)?(prompt|confirm|alert)\(/.test(line)) bad.push(f + ':' + (i + 1));
                });
            }
        }
        assert.deepStrictEqual(bad, [], 'Native Dialoge übrig (UI.ask / UI.confirmAsk / UI.notice nutzen): ' + bad.join(', '));
    });
    test('Dialoge: Modul, Stil und Einbindung in page.html (vor nexus.js, ohne Inline-Skript)', () => {
        const page = fs.readFileSync(path.join(R, 'page.html'), 'utf8');
        const a = page.indexOf('js/nexus-dialog.js'), b = page.indexOf('js/nexus.js');
        assert.ok(a > 0 && b > a, 'nexus-dialog.js muss vor nexus.js geladen werden');
        assert.ok(/css\/dialog\.css/.test(page));
        const js = fs.readFileSync(path.join(R, 'js', 'nexus-dialog.js'), 'utf8');
        for (const k of ['ask:', 'confirmAsk:', 'notice:', 'aria-modal', 'aria-labelledby', "'Escape'", "'Tab'", '--side-l', 'nexus-nsfw-off', 'textContent']) assert.ok(js.includes(k), k + ' fehlt');
        assert.ok(!/innerHTML\s*=\s*[^;]*message/.test(js), 'Text darf nie als HTML eingesetzt werden');
        const css = fs.readFileSync(path.join(R, 'css', 'dialog.css'), 'utf8');
        assert.ok(/prefers-reduced-motion/.test(css) && /focus-visible/.test(css) && /var\(--nx-hit/.test(css));
        assert.ok(!/#[0-9a-f]{3,6}\b/i.test(css), 'Farben nur über Theme-Variablen (neon/snow/warm)');
    });
    test('Dialoge: Texte „OK“, „Abbrechen“, „Bestätigen“ sind in allen Sprachen übersetzt', () => {
        const all = fs.readdirSync(path.join(R, 'i18n')).filter(f => f.endsWith('.tsv')).map(f => fs.readFileSync(path.join(R, 'i18n', f), 'utf8')).join('\n');
        for (const k of ['OK', 'Abbrechen', 'Bestätigen']) {
            const row = all.split('\n').find(l => l.split('\t')[0] === k);
            assert.ok(row && row.split('\t').length >= 4 && row.split('\t').slice(1, 4).every(x => x.trim()), k + ' ohne Übersetzung');
        }
    });
    test('Dialoge: Aufrufer mit lokalem „UI“ bekommen ask/confirmAsk/notice über NexusUI', () => {
        const s = fs.readFileSync(path.join(R, 'js', 'nexus.js'), 'utf8');
        assert.ok(/Object\.assign\(window\.NexusUI, \{ ask: window\.UI\.ask/.test(s));
    });
};
