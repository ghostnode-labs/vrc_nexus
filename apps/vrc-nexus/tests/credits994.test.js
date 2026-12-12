'use strict';
/* 9.9.4 Herkunftsangaben: credits-map, THIRD_PARTY_NOTICES, ⓘ je Seite (nur Mocks, keine Netzzugriffe). */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const APP = path.join(__dirname, '..');
const ROOT = path.join(APP, '..', '..');
const rd = (...p) => fs.readFileSync(path.join(...p), 'utf8');

module.exports = test => {
    // der Windows-Build hat nur den App-Ordner: dann gilt die App-Kopie (renderer/help), Root-Vergleiche prüft der Test-Job im vollen Checkout
    const FULL = fs.existsSync(path.join(ROOT, 'THIRD_PARTY_NOTICES.md'));
    const notices = FULL ? rd(ROOT, 'THIRD_PARTY_NOTICES.md') : rd(APP, 'renderer', 'help', 'THIRD_PARTY_NOTICES.md');
    const M = require('../renderer/js/credits-map.js');

    test('9.9.4 Credits: Karte gültig (Pflichtfelder, bekannte Projekte, Seiten-IDs existieren)', () => {
        const page = rd(APP, 'renderer', 'page.html');
        assert.ok(Object.keys(M.MAP).length >= 8);
        for (const [key, items] of Object.entries(M.MAP)) {
            assert.ok(items.length, key);
            if (key === 'login' || key.startsWith('modal:')) { assert.ok(/^(login|modal:(user|world|instance|group))$/.test(key), key); }
            else assert.ok(page.includes('data-pane="' + key + '"'), 'Seite ' + key);
            for (const it of items) {
                for (const f of ['funktion', 'projekt', 'quelle', 'lizenz', 'art']) assert.ok(typeof it[f] === 'string' && it[f], key + '.' + f);
                assert.ok(['übernommen', 'angelehnt'].includes(it.art));
                assert.ok(M.PROJECTS[it.projekt], 'Projekt ' + it.projekt);
                assert.strictEqual(it.lizenz, 'MIT');
                assert.ok(!items.some((o, i) => o !== it && o.funktion === it.funktion), 'keine doppelten Einträge');
            }
        }
        assert.deepStrictEqual(M.forPage('gibt-es-nicht'), [], 'Seiten ohne Einträge: kein ⓘ');
        assert.ok(M.PROJECTS.vrcx.copyright.includes('2019-2026 pypy and individual contributors'));
        assert.ok(M.PROJECTS.qrcode.copyright.includes('Kazuhiko Arase'));
    });

    test('9.9.4 Credits: THIRD_PARTY_NOTICES – Dateien existieren, volle Lizenztexte, Kopie in der App', () => {
        assert.ok(notices.includes('Copyright (c) 2019-2026 pypy and individual contributors'));
        assert.ok(notices.includes('Copyright (c) 2009 Kazuhiko Arase'));
        assert.strictEqual((notices.match(/THE SOFTWARE IS PROVIDED "AS IS"/g) || []).length, 2, 'beide MIT-Texte vollständig');
        assert.ok(notices.includes('f61760d') && notices.includes('qrcode-generator 1.4.4'));
        const files = [...notices.matchAll(/`((?:backend|renderer)\/[^`\s]+\.js)`/g)].map(m => m[1]);
        assert.ok(files.length >= 8);
        for (const f of files) assert.ok(fs.existsSync(path.join(APP, f)), f);
        assert.strictEqual(rd(APP, 'renderer', 'help', 'THIRD_PARTY_NOTICES.md'), notices, 'App-Kopie (renderer/help) = Root-Datei');
        const pkg = JSON.parse(rd(APP, 'package.json'));
        assert.ok(pkg.build.extraResources.some(r => r.to === 'THIRD_PARTY_NOTICES.md'), 'electron-builder liefert sie aus');
        for (const n of ['MagicChatbox', 'OscGoesBrrr', 'HRtoVRChat', 'VRCNext']) assert.ok(notices.includes(n));
    });

    test('9.9.4 Credits: jede Datei mit „Adapted from VRCX“ steht in THIRD_PARTY_NOTICES', () => {
        const hits = [];
        const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
            if (e.name === 'node_modules' || e.name === 'dist' || e.name === 'tests' || e.name === 'i18n-dict.js') continue;
            const f = path.join(d, e.name);
            if (e.isDirectory()) walk(f); else if (/\.(js|cs|html)$/.test(e.name) && /Adapted from VRCX/.test(fs.readFileSync(f, 'utf8'))) hits.push(path.relative(APP, f).replace(/\\/g, '/'));
        } };
        walk(path.join(APP, 'backend')); walk(path.join(APP, 'renderer')); walk(path.join(APP, 'overlay'));
        assert.ok(hits.length >= 6, hits.join(', '));
        for (const f of hits) assert.ok(notices.includes('`' + f + '`'), 'fehlt in THIRD_PARTY_NOTICES: ' + f);
        const qr = rd(APP, 'backend', 'vendor', 'qrcode-generator.js');
        assert.ok(qr.includes('Kazuhiko Arase') && qr.includes('SPDX-License-Identifier: MIT'));
    });

    test('9.9.4 Credits: ⓘ nur einmal pro Seite, Tastatur/ARIA, keine Inline-Handler, Über → Danke', () => {
        const js = rd(APP, 'renderer', 'js', 'nexus-credits.js');
        assert.ok(js.includes(":scope > .nx-cr-wrap") , 'je Host höchstens ein ⓘ');
        assert.ok(js.includes("aria-label") && js.includes("aria-expanded") && js.includes("Escape"));
        assert.ok(!/\son[a-z]+\s*=/.test(js) && !/innerHTML\s*=\s*['"][^'"]*\son[a-z]+=/.test(js));
        const page = rd(APP, 'renderer', 'page.html');
        assert.ok(page.indexOf('js/credits-map.js') > 0 && page.indexOf('js/credits-map.js') < page.indexOf('js/nexus-credits.js'));
        const css = rd(APP, 'renderer', 'css', 'app.css');
        assert.ok(/\.nx-cr \{[^}]*min-width: 28px; min-height: 28px/.test(css) && css.includes('.nx-cr:focus-visible'));
        const about = rd(APP, 'renderer', 'js', 'nexus-about.js');
        assert.ok(about.includes('Fremdcode & Lizenzen') && about.includes('qrcode-generator') && about.includes('data-ab="lic"') && about.includes('thanks()'));
        const dict = rd(APP, 'renderer', 'js', 'i18n-dict.js');
        for (const k of ['Herkunft & Lizenzen', 'Lizenzen anzeigen']) assert.ok(dict.includes(k), k);
        // Seiten mit ⓘ je Wrap genau einmal im statischen Markup: kein eigenes ⓘ in page.html
        assert.ok(!/class="nx-cr"/.test(page));
        const readme = FULL ? rd(ROOT, 'README.md') : null;
        if (readme) assert.ok(readme.includes('THIRD_PARTY_NOTICES.md') && !/password is never stored/.test(readme) && !/each implemented independently/.test(readme));
    });
};
