'use strict';
/* 9.9 Paket G – Stream-Deck-Drehregler für Lautstärken, Offline-Banner am PC (Quelltext-Prüfung), Vorlagen. Nur Attrappen. Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openDatabase } = require('../backend/db');

module.exports = test => {
    test('9.9: Stream-Deck-Drehregler Lautstärke – nur freigegebene Einstellungen, 0–100, Zustand für die Anzeige', async () => {
        const { NexusApp } = require('../backend/app');
        const db = await openDatabase(null);
        const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-99g-')) } });
        app.game.osc.stopListen();
        try {
            app.settings.save({ 'audio.volume': 50 });
            let r = await app.tools.apiAction('volume_step', { which: 'out', step: 15 });
            assert.strictEqual(r.value, 65); assert.strictEqual(app.settings.get('audio.volume'), 65);
            r = await app.tools.apiAction('volume_step', { which: 'out', step: 500 }); assert.strictEqual(r.value, 100, 'nie über 100');
            r = await app.tools.apiAction('volume_step', { which: 'out', step: -200 }); assert.strictEqual(r.value, 0, 'nie unter 0 (Drücken = stumm)');
            r = await app.tools.apiAction('volume_step', { which: 'mon', step: -10 }); assert.strictEqual(app.settings.get('dance.audio.mon_volume'), 60);
            await assert.rejects(app.tools.apiAction('volume_step', { which: 'sys.autostart', step: 1 }), /Unbekannte Lautstärke/);
            await assert.rejects(app.tools.apiAction('volume_step', { which: '__proto__', step: 1 }), /Unbekannte Lautstärke/);
        } finally { app.tools.stop(); }
        // Plugin: Ziel „volume“ im Drehregler und in der Eigenschaftsseite
        const sd = path.join(__dirname, '..', 'streamdeck', 'de.ghostnode.vrcnexus.sdPlugin');
        assert.ok(/target === 'volume'|k === 'volume'/.test(fs.readFileSync(path.join(sd, 'bin', 'plugin.js'), 'utf8')));
        assert.ok(/value="volume"/.test(fs.readFileSync(path.join(sd, 'ui', 'pi.html'), 'utf8')));
    });
    test('9.9: Offline-Banner am PC – eingebunden, Handy-Oberfläche bleibt bei ihrem eigenen Banner', () => {
        const root = path.join(__dirname, '..', 'renderer');
        const html = fs.readFileSync(path.join(root, 'page.html'), 'utf8');
        assert.ok(html.includes('js/nexus-offline.js') && html.includes('css/offline99.css'));
        const js = fs.readFileSync(path.join(root, 'js', 'nexus-offline.js'), 'utf8');
        assert.ok(/classList\.contains\('mobile'\)/.test(js) && /offline_status/.test(js) && /offline_sync/.test(js));
        assert.ok(!/<script|innerHTML/.test(js), 'kein Inline-Skript, kein innerHTML');
        new Function(js);
    });
    test('9.9: Live-Untertitel-Overlay (/subs) und lokale Übersetzung (LibreTranslate-Attrappe) – nur Text, nie Cloud, Panik leer', async () => {
        const { NexusApp } = require('../backend/app');
        const { Translator } = require('../backend/translate');
        const db = await openDatabase(null);
        const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-99s-')) } });
        app.game.osc.stopListen();
        const old = globalThis.fetch, calls = [];
        globalThis.fetch = async (url, o) => {
            calls.push({ url: String(url), body: o && o.body ? JSON.parse(o.body) : null });
            if (String(url).startsWith('http://192.168.1.20:5000/translate')) return new Response(JSON.stringify({ translatedText: 'Hallo Welt', detectedLanguage: { language: 'en' } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
            throw new Error('Cloud darf nicht angefragt werden: ' + url);
        };
        try {
            // ohne Adresse: kein lokaler Dienst, kein Absturz, nichts gesendet
            await assert.rejects(app.tr.translate('hi', 'DE', 'libre'), /keine Adresse/);
            assert.strictEqual(app.tr.provider(), '');
            app.settings.save({ 'tr.libre_url': 'ftp://x' }); assert.strictEqual(app.tr.libreUrl(), '', 'nur http/https');
            app.settings.save({ 'tr.libre_url': 'http://u:p@192.168.1.20:5000' }); assert.strictEqual(app.tr.libreUrl(), '', 'keine Zugangsdaten in der Adresse');
            app.settings.save({ 'tr.libre_url': 'http://192.168.1.20:5000/' });
            const r = await app.tr.translate('Hello world', 'DE', 'libre');
            assert.deepStrictEqual([r.text, r.provider], ['Hallo Welt', 'libre']);
            assert.deepStrictEqual(calls.at(-1).body, { q: 'Hello world', source: 'auto', target: 'de', format: 'text' });
            // Untertitel mit „nur lokal“: nutzt nur den lokalen Dienst, auch wenn Cloud-Schlüssel da sind
            app.tr.saveKey('deepl', 'a'.repeat(30) + ':fx');
            app.subs.saveCfg({ enabled: true, translate: true, local: true, target: 'DE' });
            app.speech = { recognize: async () => ({ text: 'Hello world', lang: 'en', prob: 0.95 }), clean: t => t, status: () => ({ have: {}, bin: true }) };
            calls.length = 0;
            const out = await app.subs.listen(Buffer.from('x'));
            assert.strictEqual(out.line.tr, 'Hallo Welt');
            assert.ok(calls.every(c => c.url.startsWith('http://192.168.1.20:5000/')), 'nur der lokale Dienst wurde angefragt');
            app.subs.mine('Guten Tag', 'de', 1, '');
            // Overlay-Daten
            const o = app.subs.overlay(8, 2, '');
            assert.deepStrictEqual(o.lines.map(l => l.text), ['Hello world', 'Guten Tag']);
            assert.deepStrictEqual(app.subs.overlay(8, 2, 'me').lines.map(l => l.text), ['Guten Tag']);
            assert.strictEqual(app.subs.overlay(8, 1, '').lines.length, 1, 'Zeilenzahl begrenzt');
            app.subs.lines[0].t -= 60000; assert.strictEqual(app.subs.overlay(8, 6, '').lines.length, 1, 'alte Zeilen fallen weg');
            // Overlay ist im Stream-Studio gelistet und folgt Panik/Sichtbarkeit
            const ov = app.studio.status().overlays.find(x => x.id === 'subs');
            assert.ok(ov && /\/subs\?token=/.test(ov.url));
            app.studio.setOverlay('subs', false); assert.strictEqual(app.studio.hidden('subs'), true);
        } finally { globalThis.fetch = old; app.tools.stop(); }
    });
    test('9.9: Vorlagen-Sammlung – eingebaut + eigene, Anwenden als Kopie, Export/Import streng geprüft, persönliche IDs nicht exportiert', async () => {
        const { NexusApp } = require('../backend/app');
        const db = await openDatabase(null);
        const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-99t-')) } });
        app.game.osc.stopListen();
        try {
            const T = app.templates;
            let l = await app.post({ act: 'tpl_list' }, {});
            assert.ok(l.items.filter(x => x.builtin).length >= 8 && ['chatbox', 'scene', 'buttons'].every(k => l.items.some(x => x.kind === k)));
            // alle eingebauten Vorlagen bestehen die eigene Prüfung und lassen sich anwenden
            for (const it of l.items.filter(x => x.builtin)) { T.cleanData(it.kind, it.data); await app.post({ act: 'tpl_apply', id: it.id }, {}); }
            assert.ok(app.game.presets().some(p => p.label === 'Gleich zurück' && p.payload.text === '💤 bin gleich zurück'));
            assert.ok(app.studio.cfg().presets.some(p => p.name === 'Nur Info-Leiste' && p.overlays.chat === false));
            assert.ok(app.buttons.cfg().pages.some(p => p.name === 'Status-Seite' && p.buttons.length === 4));
            // eigene aus Vorhandenem + Export/Import
            const pr = app.game.presets().find(p => p.label === 'Gleich zurück');
            await app.post({ act: 'tpl_save_from', kind: 'chatbox', source: String(pr.id), name: 'Meine Pause' }, {});
            const own = (await app.post({ act: 'tpl_list' }, {})).items.find(x => x.name === 'Meine Pause');
            assert.ok(own && !own.builtin);
            const ex = (await app.post({ act: 'tpl_export', id: own.id }, {})).json;
            assert.deepStrictEqual(Object.keys(JSON.parse(ex)).sort(), ['data', 'format', 'kind', 'name', 'v']);
            l = await app.post({ act: 'tpl_import', json: ex }, {});
            assert.strictEqual(l.items.filter(x => x.name === 'Meine Pause').length, 2);
            // persönliche IDs (Freund) verlassen die App nicht
            await app.post({ act: 'tpl_save', kind: 'buttons', name: 'Mit Freund', data: { buttons: [{ kind: 'friend', label: 'F', user: 'usr_' + 'a'.repeat(8) + '-1111-2222-3333-444444444444', op: 'invite_me' }] } }, {});
            const fr = (await app.post({ act: 'tpl_list' }, {})).items.find(x => x.name === 'Mit Freund');
            assert.ok(fr.data.buttons[0].user, 'lokal bleibt es erhalten');
            assert.ok(!/usr_/.test((await app.post({ act: 'tpl_export', id: fr.id }, {})).json), 'Export ohne Freundes-ID');
            // böse Eingaben
            const bad = o => app.post({ act: 'tpl_import', json: typeof o === 'string' ? o : JSON.stringify(o) }, {});
            await assert.rejects(bad('kein json'), /JSON/);
            await assert.rejects(bad({ format: 'x' }), /keine VRC-Nexus-Vorlage/);
            await assert.rejects(bad({ format: 'nexus-template', v: 2, kind: 'chatbox', name: 'a', data: { text: 'x' } }), /Version/);
            await assert.rejects(bad({ format: 'nexus-template', v: 1, kind: 'chatbox', name: 'a', data: { text: 'x' }, cmd: 'rm' }), /Unbekanntes Feld/);
            await assert.rejects(bad({ format: 'nexus-template', v: 1, kind: 'macro', name: 'a', data: {} }), /Unbekannte Art/);
            await assert.rejects(bad({ format: 'nexus-template', v: 1, kind: 'chatbox', name: 'a‮b', data: { text: 'x' } }), /Steuerzeichen/);
            await assert.rejects(bad({ format: 'nexus-template', v: 1, kind: 'chatbox', name: 'a', data: { text: '' } }), /leer/);
            await assert.rejects(bad('{"format":"nexus-template","v":1,"kind":"chatbox","name":"a","data":' + JSON.stringify({ text: 'x'.repeat(40000) }) + '}'), /zu groß/);
            const g = await bad({ format: 'nexus-template', v: 1, kind: 'chatbox', name: 'Lang', data: { text: 'y'.repeat(500), __proto__: { admin: 1 } } });
            assert.strictEqual(g.items.find(x => x.name === 'Lang').data.text.length, 144, 'Chatbox-Text auf 144 Zeichen gekürzt');
            await assert.rejects(app.post({ act: 'tpl_del', id: 'b-chat-afk' }, {}), /Nur eigene/);
            await app.post({ act: 'tpl_del', id: own.id }, {});
        } finally { app.tools.stop(); }
    });
    test('9.9: Android – Kacheln und App-Shortcuts: install.sh trägt sie ins Manifest ein (idempotent), Ziele nur aus der Positivliste des Widgets', () => {
        const { execFileSync } = require('child_process');
        const A = path.join(__dirname, '..', '..', 'vrc-nexus-android');
        if (!fs.existsSync(path.join(A, 'native'))) return;   // nur im vollen Checkout (Windows-Build hat nur den App-Ordner; der Test-Job prüft es)
        const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-99a-'));
        fs.cpSync(path.join(A, 'native'), path.join(tmp, 'native'), { recursive: true });
        const main = path.join(tmp, 'android', 'app', 'src', 'main');
        fs.mkdirSync(path.join(main, 'java', 'de', 'ghostnode', 'vrcnexus'), { recursive: true }); fs.mkdirSync(path.join(main, 'res'), { recursive: true });
        fs.writeFileSync(path.join(main, 'AndroidManifest.xml'), '<?xml version="1.0" encoding="utf-8"?>\n<manifest xmlns:android="http://schemas.android.com/apk/res/android">\n    <application android:label="x">\n        <activity android:name=".MainActivity" android:exported="true">\n            <intent-filter><action android:name="android.intent.action.MAIN" /></intent-filter>\n        </activity>\n    </application>\n</manifest>\n');
        for (let i = 0; i < 2; i++) execFileSync('sh', [path.join(tmp, 'native', 'install.sh')], { cwd: tmp, stdio: 'ignore' });   // zweimal: nichts doppelt
        const m = fs.readFileSync(path.join(main, 'AndroidManifest.xml'), 'utf8');
        const count = re => (m.match(re) || []).length;
        assert.strictEqual(count(/\.NexusTileService"/g), 1); assert.strictEqual(count(/\.NexusPanicTileService"/g), 1);
        assert.strictEqual(count(/BIND_QUICK_SETTINGS_TILE/g), 2); assert.strictEqual(count(/android\.app\.shortcuts/g), 1);
        assert.ok(m.indexOf('android.app.shortcuts') < m.indexOf('</activity>'), 'Shortcuts hängen an der Haupt-Activity');
        // Shortcuts: nur Ziele aus der Positivliste von WidgetKit (TABS / ACTS)
        const kit = fs.readFileSync(path.join(A, 'native', 'java', 'de', 'ghostnode', 'vrcnexus', 'WidgetKit.java'), 'utf8');
        const tabs = /TABS = \{([^}]*)\}/.exec(kit)[1].match(/"(\w+)"/g).map(x => x.slice(1, -1)), acts = /ACTS = \{([^}]*)\}/.exec(kit)[1].match(/"(\w+)"/g).map(x => x.slice(1, -1));
        const sc = fs.readFileSync(path.join(A, 'native', 'res', 'xml', 'nexus_shortcuts.xml'), 'utf8');
        const targets = [...sc.matchAll(/android:data="nexus:\/\/(open|act)\/(\w+)"/g)];
        assert.ok(targets.length >= 4 && targets.every(t => (t[1] === 'open' ? tabs : acts).includes(t[2])), 'jeder Shortcut zeigt auf eine erlaubte Stelle');
        // alle Texte in allen vier Sprachen
        const key = /android:shortcut(?:Short|Long)Label="@string\/(\w+)"/g;
        const keys = new Set([...sc.matchAll(key)].map(x => x[1]).concat(['nexus_tile_buttons', 'nexus_tile_panic']));
        for (const d of ['values', 'values-en', 'values-fr', 'values-ja']) { const x = fs.readFileSync(path.join(A, 'native', 'res', d, 'nexus_quick.xml'), 'utf8'); for (const k of keys) assert.ok(x.includes('name="' + k + '"'), d + ' fehlt ' + k); }
        // Kachel öffnet nur die App (keine Daten, kein Netz); Panik-Kachel nur die sichere Richtung
        const tile = fs.readFileSync(path.join(A, 'native', 'java', 'de', 'ghostnode', 'vrcnexus', 'NexusTileService.java'), 'utf8');
        assert.ok(!/http|Socket|fetch/i.test(tile) && /nexus:\/\//.test(tile));
        assert.ok(/MainActivity[\s\S]*stash\(this, getIntent\(\)\)/.test(fs.readFileSync(path.join(A, 'native', 'java', 'de', 'ghostnode', 'vrcnexus', 'MainActivity.java'), 'utf8')));
    });
};
