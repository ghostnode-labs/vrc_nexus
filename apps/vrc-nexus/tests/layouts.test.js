'use strict';
/* 9.4 – Arbeitsbereiche & Layouts teilen (backend/layouts.js): Speichern in den App-Einstellungen, strenge Prüfung beim Import,
 * Export ohne Kennungen/18+, Vorschau ≠ Anwenden, 18+-Seiten bleiben unberührt, ältere Einstellungen bleiben lesbar. Nur Mocks. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openDatabase } = require('../backend/db');
const L = require('../backend/layouts');

module.exports = test => {
    test('9.4: Arbeitsbereiche – Prüfung, 18+/Admin nie im Bereich, eingebaute bearbeiten/duplizieren, abwärtskompatibel', async () => {
        assert.deepStrictEqual(L.BUILTIN.map(w => w.id), ['play', 'stream', 'build', 'mod']);
        for (const w of L.BUILTIN) {
            assert.ok(!w.menu.some(k => /nsfw|admin/.test(k)), 'eingebaut ohne 18+/Admin: ' + w.id);
            assert.deepStrictEqual(L.cleanWorkspace(w), Object.assign({}, w), 'eingebaute Bereiche bestehen die eigene Prüfung: ' + w.id);
        }
        const c = L.cleanWorkspaces({ v: 1, list: [
            { id: 'play', name: 'Zocken <b>', icon: '🎲', menu: ['home', 'nsfw', 'admin', 'community:nsfw', 'grp:community', 'home', 'BÖSE', 'x'.repeat(30)], start: 'nsfw', home: ['me', 'me', 'x y'] },
            { id: 'c-abcd1234', name: '  Mein   Bereich ', menu: ['tools'], start: 'tools', home: [] },
            { id: 'c-abcd1234', name: 'doppelt' },
            { id: '../../etc', name: 'böse' }, { id: 'c-x', name: 'zu kurz' }, { id: 'c-zzzz', name: '' }, null, 'quatsch',
        ] });
        assert.strictEqual(c.list.length, 2);
        assert.deepStrictEqual(c.list[0], { id: 'play', name: 'Zocken b', icon: '🎲', menu: ['home', 'grp:community'], start: '', home: ['me'] }, '18+/Admin entfernt, Start auf 18+ verworfen, HTML-Zeichen raus');
        assert.deepStrictEqual(c.list[1], { id: 'c-abcd1234', name: 'Mein Bereich', icon: '🗂', menu: ['tools'], start: 'tools', home: [] });
        assert.deepStrictEqual(L.cleanWorkspaces(undefined), { v: 1, list: [] }, 'fehlende Einstellung → leer (ältere Stände)');
        assert.deepStrictEqual(L.cleanWorkspaces([1, 2]), { v: 1, list: [] });
        assert.strictEqual(L.cleanWorkspaces({ list: Array.from({ length: 40 }, (_, i) => ({ id: 'c-w' + String(i).padStart(4, '0'), name: 'W' + i })) }).list.length, 16, 'höchstens 16');

        const { NexusApp } = require('../backend/app');
        const db = await openDatabase(null);
        const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-ws-')) } });
        app.game.osc.stopListen();
        const l0 = await app.post({ act: 'layout_list' }, {});
        assert.deepStrictEqual(l0.workspaces, { v: 1, list: [] }); assert.strictEqual(l0.builtin.length, 4); assert.deepStrictEqual(l0.layouts, []);
        const r = await app.post({ act: 'layout_ws_save', data: JSON.stringify({ v: 1, list: [{ id: 'c-dup00001', name: 'Spielen (Kopie)', icon: '🎮', menu: ['home', 'nsfw', 'locations'], start: 'locations', home: ['me'] }] }) }, {});
        assert.deepStrictEqual(r.workspaces.list[0].menu, ['home', 'locations']);
        assert.ok('ui.workspaces' in app.settings.ui(), 'Teil der Oberflächen-Einstellungen (Start ohne Abfrage)');
        await assert.rejects(app.post({ act: 'layout_ws_save', data: '{kaputt' }, {}), /Ungültige Daten/);
        app.tools.stop && app.tools.stop();
    });

    test('9.4: Layouts – ausgeblendete Karten, benannte Layouts, Export ohne Kennungen/18+, strenger Import, Vorschau, Anwenden', async () => {
        const { NexusApp } = require('../backend/app');
        const { cleanCardSizes } = require('../backend/settings');
        // ältere Stände (ohne @hide) bleiben gleich, @hide wird wie @order geprüft
        const old = { tools: { overview: 'l', '@order:raster': ['a', 'b'], '@cols:toolsbox': '3' } };
        assert.deepStrictEqual(cleanCardSizes(old), old);
        assert.deepStrictEqual(cleanCardSizes({ tools: { '@hide:raster': ['a', 'a', 'B!', 'b'], '@hide:bad key': ['x'] } }), { tools: { '@hide:raster': ['a', 'b'] } });

        const db = await openDatabase(null);
        const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-lay-')) } });
        app.game.osc.stopListen();
        const post = (act, d) => app.post(Object.assign({ act }, d || {}), {});
        await assert.rejects(post('layout_save', { name: 'Leer' }), /Noch nichts angepasst/);
        const cur = {
            tools: { overview: 'l', 'usr_0a1b2c3d-1111-4222-8333-444455556666': 'm', '@order:raster': ['overview', 'wrld_abc', 'stats'], '@hide:raster': ['stats'] },
            'client:osc#params': { 'ich-12345678': 's', '@cols:liste': '3' },
            'nsfw:toys': { stop: 'xl' }, 'community:nsfw': { feed: 's' },
        };
        await post('tools_settings_save', { data: JSON.stringify({ 'ui.card_sizes': cur }) });
        const sv = await post('layout_save', { name: 'Abend <Stream>' });
        assert.strictEqual(sv.layouts[0].name, 'Abend Stream');
        const named = app.settings.get('ui.layouts')[0];
        assert.ok(!Object.keys(named.pages).some(p => /nsfw/.test(p)), 'benannte Layouts ohne 18+-Seiten');

        // Export: nur format/v/name/pages, keine Kennungen, keine 18+-Seiten, nichts Persönliches
        const ex = await post('layout_export', { name: 'abend stream' });
        const doc = JSON.parse(ex.text);
        assert.deepStrictEqual(Object.keys(doc).sort(), ['format', 'name', 'pages', 'v']);
        assert.strictEqual(doc.format, 'vrcnexus-layout'); assert.strictEqual(doc.v, 1);
        assert.match(ex.file, /^Abend-Stream\.nxlayout\.json$/);
        assert.ok(!/usr_|wrld_|nsfw|12345678|[0-9a-f]{8}-[0-9a-f]{4}/.test(ex.text), 'keine Kennungen, keine 18+-Seiten');
        assert.deepStrictEqual(doc.pages.tools, { overview: 'l', '@order:raster': ['overview', 'stats'], '@hide:raster': ['stats'] });
        assert.deepStrictEqual(doc.pages['client:osc#params'], { '@cols:liste': '3' });
        assert.ok(!/Test|vrc_id|token/i.test(ex.text));

        // Import-Prüfung: streng, mit Grund
        const bad = [
            ['', /leer/], ['{', /JSON/], ['[]', /kein Objekt/], ['"x"', /kein Objekt/],
            [JSON.stringify(Object.assign({}, doc, { extra: 1 })), /unbekanntes Feld/],
            [JSON.stringify(Object.assign({}, doc, { format: 'other' })), /keine VRC-Nexus-Layout/],
            [JSON.stringify(Object.assign({}, doc, { v: 2 })), /Version/],
            [JSON.stringify(Object.assign({}, doc, { name: '' })), /Name fehlt/],
            [JSON.stringify(Object.assign({}, doc, { name: '<script>' })), /unzulässige Zeichen/],
            [JSON.stringify(Object.assign({}, doc, { name: 'x'.repeat(41) })), /zu lang/],
            [JSON.stringify(Object.assign({}, doc, { pages: {} })), /leer/],
            [JSON.stringify(Object.assign({}, doc, { pages: [] })), /pages/],
            [JSON.stringify(Object.assign({}, doc, { pages: { 'nsfw:toys': { stop: 's' } } })), /18\+/],
            [JSON.stringify(Object.assign({}, doc, { pages: { tools: { 'lust-menu': 's' } } })), /18\+/],
            [JSON.stringify(Object.assign({}, doc, { pages: { 'Tools Seite': { a: 's' } } })), /Seiten-Schlüssel/],
            [JSON.stringify(Object.assign({}, doc, { pages: { tools: { a: 'xxl' } } })), /Größe/],
            [JSON.stringify(Object.assign({}, doc, { pages: { tools: { '@cols:l': 5 } } })), /Spaltenzahl/],
            [JSON.stringify(Object.assign({}, doc, { pages: { tools: { '@order:r': 'a' } } })), /Liste/],
            [JSON.stringify(Object.assign({}, doc, { pages: { tools: { '@order:r': ['a', 'a'] } } })), /Doppelte/],
            [JSON.stringify(Object.assign({}, doc, { pages: { tools: { '@hide:r': ['usr_0a1b2c3d'] } } })), /Kennungen/],
            [JSON.stringify(Object.assign({}, doc, { pages: { 'world:wrld_0a1b': { a: 's' } } })), /Kennungen/],
            [JSON.stringify(Object.assign({}, doc, { pages: { tools: { a: 's', 'Kachel A': 's' } } })), /Kachel-Schlüssel/],
            [JSON.stringify(Object.assign({}, doc, { pages: { tools: {} } })), /Einträge/],
            ['{"format":"vrcnexus-layout","v":1,"name":"x","pages":{"t":{"a":"s"}},"pad":"' + 'x'.repeat(70000) + '"}', /zu groß/],
        ];
        for (const [txt, re] of bad) await assert.rejects(post('layout_check', { text: txt }), re, 'abgelehnt: ' + txt.slice(0, 60));
        const before = JSON.stringify(app.settings.get('ui.card_sizes'));
        const chk = await post('layout_check', { text: '﻿' + ex.text });
        assert.strictEqual(chk.name, 'Abend Stream'); assert.strictEqual(chk.summary.pages, 2); assert.strictEqual(chk.summary.hidden, 1); assert.strictEqual(chk.summary.cols, 1);
        assert.strictEqual(JSON.stringify(app.settings.get('ui.card_sizes')), before, 'Vorschau ändert nichts');

        // Anwenden: ersetzen behält 18+-Seiten, zusammenführen behält alle anderen Seiten
        const other = JSON.stringify({ format: 'vrcnexus-layout', v: 1, name: 'Bauen', pages: { worlds: { mine: 'xl' } } });
        let a = await post('layout_apply', { text: other, mode: 'merge' });
        assert.ok(a.card_sizes.worlds && a.card_sizes.tools && a.card_sizes['nsfw:toys'], 'zusammenführen');
        a = await post('layout_apply', { text: other, mode: 'replace' });
        assert.deepStrictEqual(Object.keys(a.card_sizes).sort(), ['community:nsfw', 'nsfw:toys', 'worlds'], 'ersetzen: 18+-Seiten bleiben unberührt');
        await assert.rejects(post('layout_apply', { text: '{"format":"vrcnexus-layout","v":1,"name":"x","pages":{"nsfw":{"a":"s"}}}' }), /18\+/);
        a = await post('layout_apply', { name: 'Abend Stream' });
        assert.strictEqual(a.card_sizes.tools.overview, 'l'); assert.ok(a.card_sizes['nsfw:toys']);

        // Import als benanntes Layout (Namenskonflikt → „(2)“), löschen, Grenze
        const im = await post('layout_import', { text: ex.text });
        assert.strictEqual(im.name, 'Abend Stream (2)');
        assert.strictEqual((await post('layout_list')).layouts.length, 2);
        await post('layout_delete', { name: 'Abend Stream (2)' });
        await assert.rejects(post('layout_delete', { name: 'gibt es nicht' }), /nicht gefunden/);
        await assert.rejects(post('layout_export', { name: 'gibt es nicht' }), /nicht gefunden/);
        for (let i = 0; i < 19; i++) await post('layout_import', { text: other });
        await assert.rejects(post('layout_import', { text: other }), /Höchstens 20/);
        assert.strictEqual(L.cleanLayouts(Array.from({ length: 30 }, (_, i) => ({ name: 'L' + i, pages: { t: { a: 's' } } }))).length, 20);

        // alles zurücksetzen: 18+-Seiten bleiben
        const rs = await post('layout_reset_all');
        assert.deepStrictEqual(Object.keys(rs.card_sizes).sort(), ['community:nsfw', 'nsfw:toys']);
        await assert.rejects(post('layout_quatsch'), /Unbekannte Aktion/);
        app.tools.stop && app.tools.stop();
    });
};
