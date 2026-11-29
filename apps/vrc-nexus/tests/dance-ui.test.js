'use strict';
/* 9.5.1 – Tanz-Studio-Oberfläche: Attrappe antwortet wie die Schnittstelle, alle Texte der Seite haben Übersetzungen (en/fr/ja), Kachel ist nur am PC. Nur Mocks. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { DanceUiMock } = require('./dance-ui-mock');
const R = path.join(__dirname, '..', 'renderer');

module.exports = test => {
    test('9.5.1 Tanz-Studio: Attrappe – Laden, Wiedergabe, Einstellungen, Vorschau, Stopp', async () => {
        const d = new DanceUiMock({ empty: true });
        assert.strictEqual((await d.handle('dance_state')).loaded, null);
        await assert.rejects(() => d.handle('dance_play'), /Tanzdatei/);
        await assert.rejects(() => d.handle('dance_load', { base64: '' }));
        const s = await d.handle('dance_load', { base64: Buffer.from('x').toString('base64'), name: 'a.vmd' });
        assert.strictEqual(s.loaded.name, 'a.vmd');
        const c = await d.handle('dance_cfg', { height_cm: '180', mirror: '1', loop: '', 'trackers[]': ['hips', 'chest'], a: '2.5' });
        assert.deepStrictEqual([c.cfg.height_cm, c.cfg.mirror, c.cfg.loop, c.cfg.trackers, c.cfg.a], [180, true, false, ['hips', 'chest'], 2.5]);
        assert.strictEqual((await d.handle('dance_play')).playing, true);
        const j = (await d.handle('dance_preview', { t: 1.2 })).joints;
        for (const k of ['hips', 'chest', 'head', 'l_wrist', 'r_toe', 'l_knee']) assert.ok(Array.isArray(j[k]) && j[k].length === 3, k);
        assert.strictEqual((await d.handle('dance_stop')).playing, false);
        assert.strictEqual((await d.handle('dance_state')).t, 0);
    });
    test('9.5.1 Tanz-Studio: Texte übersetzt, Kachel nur am PC, Seite eingebunden', () => {
        const js = fs.readFileSync(path.join(R, 'js', 'nexus-dance.js'), 'utf8');
        const src = fs.readFileSync(path.join(R, 'js', 'i18n-dict.js'), 'utf8');
        const d = JSON.parse(src.slice(src.indexOf('{'), src.lastIndexOf('}') + 1));
        for (const m of js.matchAll(/\bT\('((?:[^'\\]|\\.)*)'\)/g)) {
            const k = m[1].replace(/\\'/g, "'");
            for (const l of ['en', 'fr', 'ja']) assert.ok(d[l][k], l + ': ' + k);
        }
        const app = fs.readFileSync(path.join(R, 'js', 'nexus-app.js'), 'utf8');
        assert.ok(/PC_ONLY = new Set\([^)]*'dn:studio'/.test(app), 'Kachel nur am PC');
        const page = fs.readFileSync(path.join(R, 'page.html'), 'utf8');
        assert.ok(page.includes('js/nexus-dance.js') && page.includes('css/dance.css'));
        assert.ok(!/\son[a-z]+\s*=|<script>(?!<)/.test(js.replace(/'[^']*'/g, '')), 'keine Inline-Handler');
    });
};
