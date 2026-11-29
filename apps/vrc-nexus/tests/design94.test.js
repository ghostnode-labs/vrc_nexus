'use strict';
/* 9.4 – Design-System und gemeinsames Widget-Layout (nur Dateien und reine Funktionen, keine Konten):
 * tokens.css aktuell (aus renderer/design/tokens.json, gleiche Datei wie im Webseiten-Repo), components.css passt zur Prüfsumme,
 * Kontrast ≥ 4,5:1 in jedem Thema, Einbindung in allen Fenstern, Theme-Variablen zeigen auf die Tokens, Widget-Layout-Format
 * (Beispiel-Dateien identisch mit ghostenode/tools/tests/fixtures/widget-layout) und Umwandlung Startseite ⇄ Datei.
 * Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const BT = require('../scripts/build-tokens');
const WL = require('../renderer/js/nexus-widgetlayout');

const R = path.join(__dirname, '..', 'renderer');
const read = f => fs.readFileSync(path.join(R, f), 'utf8');
const FX = path.join(__dirname, 'fixtures', 'widget-layout');

module.exports = test => {
    test('9.4 Design-Tokens: tokens.css aktuell, Bausteine unverändert, Kontrast in jedem Thema', () => {
        const tok = JSON.parse(fs.readFileSync(BT.SRC, 'utf8'));
        assert.strictEqual(fs.readFileSync(BT.OUT, 'utf8'), BT.expected(), 'renderer/css/tokens.css ist veraltet – node scripts/build-tokens.js');
        assert.strictEqual(tok.components_sha256, BT.sha256File(BT.COMP), 'components.css muss gleich wie im Webseiten-Repo sein (Prüfsumme in tokens.json)');
        assert.deepStrictEqual(Object.keys(tok.themes), ['ghostnode', 'light', 'warm']);
        const rep = BT.report(tok), bad = rep.filter(r => !r[4]);
        assert.ok(rep.length >= 50); assert.deepStrictEqual(bad, [], 'Kontrast < 4,5:1');
        assert.ok(Math.abs(BT.contrast('#000', '#fff') - 21) < 0.01 && Math.abs(BT.contrast('#777777', '#ffffff') - 4.48) < 0.01);
        for (const v of Object.values(tok.text)) assert.ok(parseFloat(v) * (v.endsWith('rem') ? 16 : 1) >= 12, 'Schrift ≥ 12 px: ' + v);
        assert.ok(parseFloat(tok.hit.desktop) >= 28 && parseFloat(tok.hit.touch) >= 44);
        const css = read('css/tokens.css');
        assert.ok(css.includes('html[data-theme="snow"] {') && css.includes('html[data-theme="warm"] {') && css.includes('prefers-reduced-motion'));
        const comp = read('css/components.css').replace(/\/\*[\s\S]*?\*\//g, '');
        for (const c of ['.gn-card', '.gn-btn-primary', '.gn-btn-secondary', '.gn-btn-danger', '.gn-chip', '.gn-toggle', '.gn-input', '.gn-tab', '.gn-badge', '.gn-empty', '.gn-toast', ':focus-visible', 'forced-colors']) assert.ok(comp.includes(c), c);
        assert.ok(!/#[0-9a-f]{3,6}\b/i.test(comp), 'components.css nur mit Tokens');
    });

    test('9.4 Design-Tokens: in allen Fenstern eingebunden, Theme-Variablen zeigen auf die Tokens', () => {
        const page = read('page.html');
        const iT = page.indexOf('css/tokens.css'), iH = page.indexOf('css/hud.css'), iG = page.indexOf('css/hig.css'), iC = page.indexOf('css/components.css');
        assert.ok(iT > 0 && iT < iH && iG < iC, 'page.html: tokens.css zuerst, components.css nach hig.css');
        for (const f of ['hud.html', 'mini.html', 'overlay.html']) { const s = read(f); assert.ok(s.indexOf('css/tokens.css') > 0 && s.indexOf('css/tokens.css') < s.indexOf('css/themes.css'), f); }
        const hud = read('css/hud.css'), th = read('css/themes.css');
        assert.ok(hud.includes('--accent-cyan: var(--gn-accent, #38d5e6);') && hud.includes('--bg-color: var(--gn-bg, #040609);'), 'Standard-Look: Rückfall = bisheriger Wert');
        assert.ok(th.includes('--accent-rgb: var(--gn-accent-rgb, 56, 213, 230);'));
        const snow = th.slice(th.indexOf('html[data-theme="snow"] {'), th.indexOf('}', th.indexOf('html[data-theme="snow"] {')));
        assert.ok(snow.includes('--accent-cyan: var(--gn-accent);') && !/--text-main: #/.test(snow), 'Schnee = Token-Thema „light“');
        assert.ok(/data-tab="design" hidden/.test(page) && page.includes('data-pane="design"') && page.includes('js/nexus-design.js'), 'Design-System-Seite');
        assert.ok(read('js/nexus-about.js').includes('data-ab="design"'), 'erreichbar über Einstellungen → Über');
        assert.ok(!page.includes('<script>'), 'keine Inline-Skripte (CSP)');
    });

    test('9.4 Widget-Layout: Beispiel-Dateien (gleich wie auf der Webseite) gültig/abgelehnt', () => {
        const files = fs.readdirSync(FX).filter(f => f.endsWith('.json'));
        assert.ok(files.length >= 15);
        for (const f of files) {
            const txt = fs.readFileSync(path.join(FX, f), 'utf8');
            if (f.startsWith('valid-')) assert.doesNotThrow(() => WL.parse(txt), f);
            else assert.throws(() => WL.parse(txt), /abgelehnt|ungültige|zu groß/, f);
        }
        const full = WL.parse(fs.readFileSync(path.join(FX, 'valid-full.json'), 'utf8'));
        assert.deepStrictEqual(full.items[1], { id: 'friends', size: 'm', hidden: false });
        assert.strictEqual(full.page, 'home:overview');
        assert.throws(() => WL.parse(' '.repeat(16385) + '{}'), /zu groß/);
        assert.throws(() => WL.parse('{nope'), /JSON/);
    });

    test('9.4 Widget-Layout: Startseite ⇄ Datei (nur Anordnung, keine Inhalte)', () => {
        const ALLOWED = { clock: 'sm', friends: 'smlx', pulse: 'smlx', chat: 'sml', notes: 'sml', market: 'sml' };
        const meta = k => ALLOWED[k] || null;
        const full = WL.parse(fs.readFileSync(path.join(FX, 'valid-full.json'), 'utf8'));
        const r = WL.toApp(full, meta);
        // clock s · friends m · news (ausgeblendet) übersprungen · app:chat m · web:weather übersprungen · notes xl → l (erlaubt sml)
        assert.deepStrictEqual(r.layout, [{ k: 'clock', s: 's', min: false }, { k: 'friends', s: 'm', min: false }, { k: 'chat', s: 'm', min: false }, { k: 'notes', s: 'l', min: false }]);
        assert.strictEqual(r.skipped, 2);
        const ex = WL.fromApp([{ k: 'friends', s: 'x', min: true }, { k: 'pulse', s: 'm' }, { k: 'chat', s: 'l', text: 'geheim' }, { k: 'friends', s: 's' }, { k: '../x', s: 'm' }], 'home:overview');
        assert.deepStrictEqual(ex, { format: 'ghostnode-widget-layout', version: 1, columns: 4, page: 'home:overview',
            items: [{ id: 'friends', size: 'xl', hidden: false }, { id: 'news', size: 'm', hidden: false }, { id: 'app:chat', size: 'l', hidden: false }] });
        assert.ok(!JSON.stringify(ex).includes('geheim'));
        assert.deepStrictEqual(WL.validate(JSON.parse(JSON.stringify(ex))), ex, 'Export besteht die eigene Prüfung');
        // Rundweg App → Datei → App
        assert.deepStrictEqual(WL.toApp(ex, meta).layout, [{ k: 'friends', s: 'x', min: false }, { k: 'pulse', s: 'm', min: false }, { k: 'chat', s: 'l', min: false }]);
        assert.strictEqual(WL.appKey('web:weather'), null); assert.strictEqual(WL.appId('osclog'), 'app:osclog');
        const home = read('js/nexus-home.js');
        assert.ok(home.includes('layoutGet()') && home.includes('layoutSet(items)') && home.includes('data-wlx="export"'), 'Startseite: Export/Import-Knöpfe');
    });
};
