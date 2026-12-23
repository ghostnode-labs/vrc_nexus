'use strict';
/* Wächter (Besitzerin 2026-12-22): keine Emojis als Symbole in der Bedienung, eigene Zeichen und Seitenbilder.
 * Statische Prüfung der Quellen + Logik der Laufzeit (backend/zeichen.js = renderer/js/gn-zeichen.js). */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const S = require('./zeichen-scan');
const Z = require('../backend/zeichen');
const APP = S.APP, R = path.join(APP, 'renderer');

/*
 * Ausnahmen: Datei → [höchstens so viele Emojis, Grund]. Nur Inhalte, die Menschen schreiben oder wählen, und alles, was die App verlässt
 * (VRChat-Chatbox/Status, Discord/Twitch, Webhooks, System-Benachrichtigungen, Uhr/Stream Deck, Export-Dateien) oder ein gespeicherter Wert ist.
 * Neue Bedienung bekommt ein Zeichen (scripts/zeichen/motive.js) – nicht diese Zahl erhöhen, ohne den Grund zu prüfen.
 */
const CHATBOX = 'Text für VRChat-Chatbox/Status oder Chat-Antwort', NOTIZ = 'System-Benachrichtigung/Webhook (reiner Text)', WAHL = 'Emoji-Auswahl/Reaktionen von Menschen';
const AUSNAHMEN = {
    'vrc-nexus/renderer/js/nexus-a11y.js': [22, 'Namen der Emoji-Auswahl für Screenreader; Filter-Muster'],
    'vrc-nexus/renderer/js/nexus-app.js': [1, 'Text einer Chat-Nachricht'],
    'vrc-nexus/renderer/js/nexus-buttons.js': [1, 'gespeicherter Vorgabewert alter Knöpfe'],
    'vrc-nexus/renderer/js/nexus-chat2.js': [1, 'Muster: 18+ nie in Vorschauen (fremde Texte)'],
    'vrc-nexus/renderer/js/nexus-client.js': [30, 'Makro-Vorlagen und Platzhalter-Beispiele: ' + CHATBOX],
    'vrc-nexus/renderer/js/nexus-intent.js': [1, 'Muster: 18+ in eingegebenen Texten'],
    'vrc-nexus/renderer/js/nexus-kit.js': [4, CHATBOX],
    'vrc-nexus/renderer/js/nexus-nsfw.js': [18, CHATBOX],
    'vrc-nexus/renderer/js/nexus-nsfw8.js': [4, 'von Menschen änderbare Stufen-Zeichen (gespeichert)'],
    'vrc-nexus/renderer/js/nexus-osctools.js': [4, CHATBOX],
    'vrc-nexus/renderer/js/nexus-overlay.js': [13, WAHL],
    'vrc-nexus/renderer/js/nexus-photocore.js': [12, 'Foto-Sticker (Bildinhalt)'],
    'vrc-nexus/renderer/js/nexus-rooms.js': [8, WAHL],
    'vrc-nexus/renderer/js/nexus-stream.js': [10, CHATBOX],
    'vrc-nexus/renderer/js/nexus-studio.js': [1, CHATBOX],
    'vrc-nexus/renderer/js/nexus-together.js': [2, CHATBOX + ', gespeichertes Gruppen-Zeichen'],
    'vrc-nexus/renderer/js/nexus-tools9.js': [1, NOTIZ],
    'vrc-nexus/renderer/js/nexus-translate.js': [16, WAHL],
    'vrc-nexus/renderer/js/nexus.js': [2, NOTIZ],
    'vrc-nexus/backend/account.js': [1, NOTIZ], 'vrc-nexus/backend/admin.js': [31, CHATBOX], 'vrc-nexus/backend/app.js': [6, NOTIZ + '; 18+-Zeile im Changelog'],
    'vrc-nexus/backend/buttons.js': [6, 'gespeicherte Vorgabe-Knöpfe (Anzeige über GN_Z.sym)'], 'vrc-nexus/backend/chat.js': [24, 'Chat-Verlauf und Zitate (Nachrichten)'],
    'vrc-nexus/backend/chatmods.js': [60, CHATBOX], 'vrc-nexus/backend/clips.js': [1, NOTIZ], 'vrc-nexus/backend/coach.js': [12, NOTIZ], 'vrc-nexus/backend/comfort.js': [8, NOTIZ + ', ' + CHATBOX],
    'vrc-nexus/backend/companion.js': [14, CHATBOX], 'vrc-nexus/backend/diag.js': [5, 'Export-Bericht'], 'vrc-nexus/backend/diary.js': [18, 'Stimmungen von Menschen, Export-Datei'],
    'vrc-nexus/backend/gamelog.js': [15, CHATBOX], 'vrc-nexus/backend/insights.js': [4, NOTIZ + '; Muster für Geburtstage aus Notizen'], 'vrc-nexus/backend/instqueue.js': [1, NOTIZ],
    'vrc-nexus/backend/kit.js': [9, NOTIZ + ', Kalender-Export'], 'vrc-nexus/backend/layouts.js': [5, 'gespeicherte Vorgabe-Zeichen'], 'vrc-nexus/backend/license.js': [5, NOTIZ],
    'vrc-nexus/backend/livepush.js': [4, NOTIZ], 'vrc-nexus/backend/localapi.js': [28, 'OBS-Quellen (außerhalb der App, ohne unsere Schrift)'], 'vrc-nexus/backend/market.js': [1, 'Vorgabe-Zeichen eines Plugins'],
    'vrc-nexus/backend/modtools.js': [1, NOTIZ], 'vrc-nexus/backend/nsfw.js': [8, CHATBOX], 'vrc-nexus/backend/nsfwcare.js': [23, 'an andere Personen verschickt'], 'vrc-nexus/backend/nsfwsafe.js': [14, 'geteilte Texte (werden wieder eingelesen), ' + NOTIZ],
    'vrc-nexus/backend/obs.js': [2, 'Vorgabe der OBS-Textquelle'], 'vrc-nexus/backend/perfmon.js': [1, 'Export-Bericht'], 'vrc-nexus/backend/pipeline.js': [1, NOTIZ], 'vrc-nexus/backend/plugins.js': [1, 'Vorgabe-Zeichen eines Plugins'],
    'vrc-nexus/backend/remote.js': [20, 'Handy-Webseite der Fernbedienung (ohne unsere Schrift)'], 'vrc-nexus/backend/safety.js': [5, 'an andere Personen verschickt'], 'vrc-nexus/backend/settings.js': [3, 'Vorgaben: ' + CHATBOX],
    'vrc-nexus/backend/speech.js': [1, CHATBOX], 'vrc-nexus/backend/streambot.js': [60, CHATBOX], 'vrc-nexus/backend/subtitles.js': [71, CHATBOX], 'vrc-nexus/backend/templates.js': [11, 'Vorlagen: ' + CHATBOX],
    'vrc-nexus/backend/timeline.js': [1, 'Muster: 18+ in fremden Texten'], 'vrc-nexus/backend/together.js': [21, CHATBOX], 'vrc-nexus/backend/tools.js': [22, NOTIZ], 'vrc-nexus/backend/toyplay.js': [1, NOTIZ],
    'vrc-nexus/backend/toyremote.js': [7, 'Antworten an die Fernbedienung, ' + NOTIZ], 'vrc-nexus/backend/toys.js': [13, CHATBOX + ', ' + NOTIZ], 'vrc-nexus/backend/updater.js': [1, NOTIZ],
    'vrc-nexus/backend/voice.js': [11, 'Einträge im Chat-Verlauf'], 'vrc-nexus/backend/warnlist.js': [1, NOTIZ], 'vrc-nexus/backend/watch.js': [34, 'Texte für die Uhr (kommt später)'],
    'vrc-nexus/backend/worldauto.js': [1, NOTIZ], 'vrc-nexus/backend/worldstats.js': [1, NOTIZ], 'vrc-nexus/vroverlay.js': [1, NOTIZ],
};
const quellen = () => S.files(R, /\.(js|html|css|md|json|tsv)$/).concat(S.files(path.join(APP, 'backend'), /\.(js|json)$/),
    S.files(path.join(S.APPS, 'vrc-nexus-android', 'src'), /\.(js|css)$/), S.files(path.join(S.APPS, 'vrc-nexus-android', 'native'), /\.(java|xml)$/),
    ['main.js', 'preload.js', 'vroverlay.js'].map(f => path.join(APP, f)))
    .filter(f => !/i18n-dict\.js$|gn-zeichen\.js$|backend[\\/]zeichen\.js$|changelog|supporters|links\.json/i.test(f));

module.exports = function (test) {
    test('Zeichen: keine Emojis in der Bedienung (Ausnahmen begründet und gezählt)', () => {
        const zuviel = [];
        for (const f of quellen()) {
            const n = (S.ohneKommentare(f).match(S.EMOJI) || []).length, a = AUSNAHMEN[S.rel(f)];
            if (n > (a ? a[0] : 0)) zuviel.push(S.rel(f) + ': ' + n + (a ? ' (erlaubt ' + a[0] + ')' : ''));
        }
        assert.deepStrictEqual(zuviel, []);
        for (const [f, [, grund]] of Object.entries(AUSNAHMEN)) assert.ok(grund && fs.existsSync(path.join(S.APPS, f)), 'Ausnahme ohne Datei oder Grund: ' + f);
    });
    test('Zeichen: Schrift, Bilder und Laufzeit entsprechen den Generatoren; jeder Zeichenpunkt und jedes Bild gibt es', () => {
        const zeichen = require('../scripts/build-zeichen');
        for (const [rel, data] of Object.entries(zeichen.files)) assert.ok(fs.readFileSync(path.join(APP, rel)).equals(data), 'veraltet: ' + rel + ' (node scripts/build-zeichen.js)');
        const bilder = require('../scripts/build-page-icons');
        assert.deepStrictEqual(fs.readdirSync(bilder.dir).sort(), Object.keys(bilder.files).sort());
        for (const [f, data] of Object.entries(bilder.files)) assert.strictEqual(fs.readFileSync(path.join(bilder.dir, f), 'utf8'), data, 'veraltet: ' + f);
        const bekannt = new Set(Object.values(zeichen.code).concat(zeichen.dots.map(d => d.cp)));
        const unbekannt = [];
        for (const f of quellen()) for (const m of fs.readFileSync(f, 'utf8').matchAll(/\\u([Ee][01][0-9A-Fa-f]{2})|&#x([Ee][01][0-9A-Fa-f]{2});|([\uE000-\uE1FF])/g)) {
            const cp = m[3] ? m[3].codePointAt(0) : parseInt(m[1] || m[2], 16);
            if (!bekannt.has(cp) && !/scripts|zeichen/.test(f) && ![0xE000, 0xE1FF].includes(cp)) unbekannt.push(S.rel(f) + ' U+' + cp.toString(16));
        }
        assert.deepStrictEqual(unbekannt, []);
    });
    test('Zeichen: jede Seite der Leiste hat ihr eigenes Bild', () => {
        const page = fs.readFileSync(path.join(R, 'page.html'), 'utf8');
        const nav = page.slice(page.indexOf('<nav class="vx-menu"'), page.indexOf('</nav>'));
        const eintraege = (nav.match(/class="vx-(tabbtn|mtop)/g) || []).length;
        const bilder = [...nav.matchAll(/img\/pages\/([a-z0-9-]+)\.svg/g)].map(m => m[1]);
        assert.strictEqual(bilder.length, eintraege, 'Eintrag ohne Bild');
        assert.strictEqual(new Set(bilder).size, bilder.length, 'Bild doppelt');
        for (const b of bilder) assert.ok(fs.existsSync(path.join(R, 'img', 'pages', b + '.svg')), b);
    });
    test('Zeichen: keine leeren Knöpfe, Zeichen allein nur mit Namen', () => {
        const out = [];
        for (const f of S.files(R, /\.(js|html)$/).filter(x => !/i18n-dict|gn-zeichen/.test(x))) for (const k of S.knoepfe(S.ohneKommentare(f))) out.push(S.rel(f) + ':' + k.line + ' ' + k.html);
        assert.deepStrictEqual(out, []);
    });
    test('Zeichen: Klartext für alles, was die App verlässt; gespeicherte Werte bleiben erkannt', () => {
        const speichern = Z.zeichen('speichern'), stern = Z.sym('⭐'), gruen = Z.sym('🟢');
        assert.ok(speichern && stern !== '⭐' && gruen !== '🟢');
        assert.strictEqual(Z.klar(speichern + ' Speichern'), 'Speichern');
        assert.strictEqual(Z.klar(gruen + ' weiter'), 'Grün = weiter');
        assert.strictEqual(Z.klar('Gruppen (' + stern + ')'), 'Gruppen');
        assert.strictEqual(Z.klar('Hallo 🦊'), 'Hallo 🦊', 'Emojis von Menschen bleiben');
        // Vorgabe-Symbole (nur Zeichen) werden als Emoji gespeichert und wieder als Zeichen angezeigt – auch in JSON
        assert.strictEqual(Z.eingabe(stern), '⭐');
        assert.strictEqual(Z.sym(Z.eingabe(stern)), stern);
        assert.strictEqual(JSON.parse(Z.eingabe(JSON.stringify({ icon: stern, name: stern + ' Meine' }))).icon, '⭐');
        assert.deepStrictEqual(Z.klarAlles({ a: [speichern + ' x'], b: 1 }), { a: ['x'], b: 1 });
        assert.strictEqual(Z.sym('🧩'), Z.sym('🧩\uFE0F'));
        assert.strictEqual(Z.sym('eigenes'), 'eigenes');
        assert.strictEqual(Z.ohne('🎉 Neu · 🔞 18+ · 🔞 ***'), 'Neu · 18+ · 18+ ***');
        // Muster für alte/fremde Texte sind unverändert und nie leer
        const q = f => fs.readFileSync(path.join(APP, f), 'utf8');
        assert.match(q('backend/timeline.js'), /const ADULT_RE = \/\(\?:18\\s\*\\\+\|🔞/);
        assert.match(q('renderer/js/nexus-intent.js'), /const ADULT_RAW = \/18\\s\*\\\+\|🔞/);
        assert.match(q('renderer/js/nexus-chat2.js'), /\/🔞\/\.test/);
        assert.match(q('backend/nsfwsafe.js'), /\(🟢\|🟡\|🔴\)/);
        assert.match(q('backend/insights.js'), /🎂\)/);
    });
    test('Zeichen: Panik, Stopp und 18+ bleiben mit Wort erkennbar', () => {
        const dict = q => fs.readFileSync(path.join(APP, q), 'utf8');
        assert.match(dict('../vrc-nexus-android/native/res/layout/nexus_widget_quick.xml'), /wq_panic"[^>]*android:text="Panik"/);
        assert.ok(!/(^|[^0-9+])-Bereich/.test(dict('backend/nsfwhub.js').replace(/[A-Za-zÄÖÜäöü]-Bereich/g, '')));
        assert.match(dict('backend/nsfwhub.js'), /label: '18\+-Bereich'/);
    });
};
