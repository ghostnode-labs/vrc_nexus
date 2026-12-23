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
    // Geburtstags-Hinweis: das 🎂 ist eine EINGABE, die in Freundes-Notizen erkannt wird (backend/insights.js) – es muss wörtlich dastehen
    'vrc-nexus/renderer/js/nexus-recap.js': [1, 'Geburtstags-Hinweis: Eingabe wird am Zeichen erkannt'],
    'vrc-nexus/renderer/i18n/11.tsv': [4, 'derselbe Geburtstags-Hinweis in vier Sprachen'],
    'vrc-nexus/renderer/help/de/friends.md': [1, 'Geburtstags-Hinweis (Eingabe)'], 'vrc-nexus/renderer/help/en/friends.md': [1, 'Geburtstags-Hinweis (Eingabe)'],
    'vrc-nexus/renderer/js/nexus-a11y.js': [22, 'Namen der Emoji-Auswahl für Screenreader; Filter-Muster'],
    'vrc-nexus/renderer/js/nexus-app.js': [2, 'Text einer Chat-Nachricht und eines Community-Beitrags'],
    'vrc-nexus/renderer/js/nexus-buttons.js': [1, 'gespeicherter Vorgabewert alter Knöpfe'],
    'vrc-nexus/renderer/js/nexus-chat2.js': [1, 'Muster: 18+ nie in Vorschauen (fremde Texte)'],
    'vrc-nexus/renderer/js/nexus-client.js': [30, 'Makro-Vorlagen und Platzhalter-Beispiele: ' + CHATBOX],
    'vrc-nexus/renderer/js/nexus-intent.js': [1, 'Muster: 18+ in eingegebenen Texten'],
    'vrc-nexus/renderer/js/nexus-kit.js': [5, CHATBOX + '; Geburtstags-Hinweis (Eingabe)'],
    'vrc-nexus/renderer/js/nexus-nsfw.js': [21, CHATBOX],
    'vrc-nexus/renderer/js/nexus-nsfw2.js': [1, CHATBOX],
    'vrc-nexus/renderer/js/nexus-nsfw8.js': [4, 'von Menschen änderbare Stufen-Zeichen (gespeichert)'],
    'vrc-nexus/renderer/js/nexus-osctools.js': [4, CHATBOX],
    'vrc-nexus/renderer/js/nexus-overlay.js': [24, WAHL + ' samt ihren Namen'],
    'vrc-nexus/renderer/js/nexus-photocore.js': [12, 'Foto-Sticker (Bildinhalt)'],
    'vrc-nexus/renderer/js/nexus-rooms.js': [8, WAHL],
    'vrc-nexus/renderer/js/nexus-stream.js': [10, CHATBOX],
    'vrc-nexus/renderer/js/nexus-studio.js': [1, CHATBOX],
    'vrc-nexus/renderer/js/nexus-together.js': [2, CHATBOX + ', gespeichertes Gruppen-Zeichen'],
    'vrc-nexus/renderer/js/nexus-tools9.js': [2, NOTIZ + ', Vorgabe-Text des Timers in der Chatbox'],
    'vrc-nexus/renderer/js/nexus-translate.js': [16, WAHL],
    'vrc-nexus/renderer/js/nexus.js': [2, NOTIZ],
    'vrc-nexus/backend/account.js': [1, NOTIZ], 'vrc-nexus/backend/extra.js': [1, 'gespeicherter Benachrichtigungs-Text (Einladung mit Weltname)'], 'vrc-nexus/backend/gnaccount.js': [1, 'Seite im externen Browser; Datei gleich wie in D2 Nexus'], 'vrc-nexus/backend/admin.js': [31, CHATBOX], 'vrc-nexus/backend/app.js': [6, NOTIZ + '; 18+-Zeile im Changelog'],
    'vrc-nexus/backend/buttons.js': [6, 'gespeicherte Vorgabe-Knöpfe (Anzeige über GN_Z.sym)'], 'vrc-nexus/backend/chat.js': [24, 'Chat-Verlauf und Zitate (Nachrichten)'],
    'vrc-nexus/backend/chatmods.js': [60, CHATBOX], 'vrc-nexus/backend/clips.js': [1, NOTIZ], 'vrc-nexus/backend/coach.js': [12, NOTIZ], 'vrc-nexus/backend/comfort.js': [8, NOTIZ + ', ' + CHATBOX],
    'vrc-nexus/backend/companion.js': [14, CHATBOX], 'vrc-nexus/backend/diag.js': [5, 'Export-Bericht'], 'vrc-nexus/backend/diary.js': [18, 'Stimmungen von Menschen, Export-Datei'],
    'vrc-nexus/backend/gamelog.js': [15, CHATBOX], 'vrc-nexus/backend/insights.js': [4, NOTIZ + '; Muster für Geburtstage aus Notizen'], 'vrc-nexus/backend/instqueue.js': [1, NOTIZ],
    'vrc-nexus/backend/kit.js': [9, NOTIZ + ', Kalender-Export'], 'vrc-nexus/backend/layouts.js': [5, 'gespeicherte Vorgabe-Zeichen'], 'vrc-nexus/backend/license.js': [5, NOTIZ],
    'vrc-nexus/backend/livepush.js': [4, NOTIZ], 'vrc-nexus/backend/localapi.js': [28, 'OBS-Quellen (außerhalb der App, ohne unsere Schrift)'], 'vrc-nexus/backend/market.js': [1, 'Vorgabe-Zeichen eines Plugins'],
    'vrc-nexus/backend/modtools.js': [1, NOTIZ], 'vrc-nexus/backend/nsfw.js': [8, CHATBOX], 'vrc-nexus/backend/nsfwcare.js': [23, 'an andere Personen verschickt'], 'vrc-nexus/backend/nsfwsafe.js': [14, 'geteilte Texte (werden wieder eingelesen), ' + NOTIZ],
    'vrc-nexus/backend/obs.js': [2, 'Vorgabe der OBS-Textquelle'], 'vrc-nexus/backend/perfmon.js': [1, 'Export-Bericht'], 'vrc-nexus/backend/pipeline.js': [1, NOTIZ], 'vrc-nexus/backend/plugins.js': [1, 'Vorgabe-Zeichen eines Plugins'],
    'vrc-nexus/backend/remote.js': [20, 'Handy-Webseite der Fernbedienung (ohne unsere Schrift)'], 'vrc-nexus/backend/safety.js': [5, 'an andere Personen verschickt'], 'vrc-nexus/backend/settings.js': [4, 'Vorgaben: ' + CHATBOX + '; Geburtstags-Hinweis (Eingabe)'],
    'vrc-nexus/backend/speech.js': [1, CHATBOX], 'vrc-nexus/backend/streambot.js': [60, CHATBOX], 'vrc-nexus/backend/subtitles.js': [71, CHATBOX], 'vrc-nexus/backend/templates.js': [11, 'Vorlagen: ' + CHATBOX],
    'vrc-nexus/backend/timeline.js': [1, 'Muster: 18+ in fremden Texten'], 'vrc-nexus/backend/together.js': [21, CHATBOX], 'vrc-nexus/backend/tools.js': [22, NOTIZ], 'vrc-nexus/backend/toyplay.js': [1, NOTIZ],
    'vrc-nexus/backend/toyremote.js': [7, 'Antworten an die Fernbedienung, ' + NOTIZ], 'vrc-nexus/backend/toys.js': [13, CHATBOX + ', ' + NOTIZ], 'vrc-nexus/backend/updater.js': [1, NOTIZ],
    'vrc-nexus/backend/voice.js': [11, 'Einträge im Chat-Verlauf'], 'vrc-nexus/backend/warnlist.js': [1, NOTIZ], 'vrc-nexus/backend/watch.js': [34, 'Texte für die Uhr (kommt später)'],
    'vrc-nexus/backend/worldauto.js': [1, NOTIZ], 'vrc-nexus/backend/worldstats.js': [1, NOTIZ], 'vrc-nexus/vroverlay.js': [1, NOTIZ],
};
const quellen = () => S.files(R, /\.(js|html|css|md|json|tsv)$/).concat(S.files(path.join(APP, 'backend'), /\.(js|json)$/),
    S.VOLL ? S.files(path.join(S.ANDROID, 'src'), /\.(js|css)$/).concat(S.files(path.join(S.ANDROID, 'native'), /\.(java|xml)$/)) : [],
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
        for (const [f, [, grund]] of Object.entries(AUSNAHMEN)) assert.ok(grund && fs.existsSync(S.datei(f)), 'Ausnahme ohne Datei oder Grund: ' + f);
    });
    test('Zeichen: Schrift, Bilder und Laufzeit entsprechen den Generatoren; jeder Zeichenpunkt und jedes Bild gibt es', () => {
        const zeichen = require('../scripts/build-zeichen');
        for (const [rel, data] of Object.entries(zeichen.files)) if (S.VOLL || !rel.startsWith('../')) assert.ok(fs.readFileSync(path.join(APP, rel)).equals(data), 'veraltet: ' + rel + ' (node scripts/build-zeichen.js)');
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
        if (S.VOLL) assert.match(dict('../vrc-nexus-android/native/res/layout/nexus_widget_quick.xml'), /wq_panic"[^>]*android:text="Panik"/);
        assert.ok(!/(^|[^0-9+])-Bereich/.test(dict('backend/nsfwhub.js').replace(/[A-Za-zÄÖÜäöü]-Bereich/g, '')));
        assert.match(dict('backend/nsfwhub.js'), /label: '18\+-Bereich'/);
    });
    test('Zeichen: jeder Text mit Zeichen wird in Englisch, Französisch und Japanisch gefunden', () => {
        const vm = require('vm');
        const code = ['i18n-dict.js', 'nexus-i18n.js'].map(f => fs.readFileSync(path.join(R, 'js', f), 'utf8'));
        const zeichen = [Z.zeichen('speichern'), Z.sym('🟢'), Z.zeichen('herz')];
        // Texte der Oberfläche, die ein Zeichen tragen (Textstücke zwischen den Tags)
        const stuecke = new Set();
        for (const f of S.files(path.join(R, 'js'), /\.js$/).concat(path.join(R, 'page.html')).filter(x => !/i18n-dict|gn-zeichen/.test(x))) {
            const src = fs.readFileSync(f, 'utf8').replace(/\\u([Ee][01][0-9A-Fa-f]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16))).replace(/&#x([Ee][01][0-9A-Fa-f]{2});/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
            for (const m of src.matchAll(/'((?:[^'\\\n]|\\.)*)'|>([^<>\n]+)</g)) for (const t of String(m[1] || m[2] || '').split(/<[^>]*>?|^[^<'"]*">/)) if (/[\uE000-\uE1FF]/.test(t)) stuecke.add(t.trim());
        }
        assert.ok(stuecke.size > 800, 'zu wenige Texte gefunden: ' + stuecke.size);
        for (const lang of ['en', 'fr', 'ja']) {
            const w = { VRCX: { ui: { 'ui.lang': lang } }, GN_Z: Z };
            const ctx = vm.createContext({ window: w, document: { readyState: 'loading', addEventListener() {} }, navigator: { languages: [lang] }, localStorage: { getItem: () => null, setItem() {} }, MutationObserver: class { observe() {} } });
            for (const c of code) vm.runInContext(c, ctx);
            const d = w.NexusDict[lang], fehlt = [];
            for (const [k, v] of Object.entries(d)) {
                if (k === v || /[\uE000-\uE1FF]/.test(k) || k.includes('#')) continue;
                for (const s of zeichen.map(z => z + ' ' + k).concat(k + ' ' + zeichen[0])) if (d[s] === undefined && w.t(s) === s) { fehlt.push(s); break; }
            }
            for (const s of stuecke) {
                const rein = Z.klar(s).replace(/\s+/g, ' ').trim();
                if (d[s] === undefined && rein && d[rein] !== undefined && d[rein] !== rein && w.t(s) === s) fehlt.push(s);
            }
            assert.deepStrictEqual(fehlt.slice(0, 10), [], lang + ': ' + fehlt.length + ' Texte bleiben deutsch');
            // gleiches deutsches Wort, andere Bedeutung: das Zeichen entscheidet
            if (lang === 'en') for (const [emoji, de, en] of [['🗣', 'Sprache', 'Voice'], ['💓', 'Puls', 'Heart rate'], ['🎯', 'Ziele', 'Goals'], ['👋', 'Bekannt', 'Acquaintance']]) assert.strictEqual(Z.klar(w.t(Z.sym(emoji) + ' ' + de)), en);
        }
    });
    test('Zeichen: Knopf öffnen und speichern ändert das Symbol nicht; neue Werte bekommen das feste Haupt-Emoji', () => {
        const { HAUPT, MAP, UI } = require('../scripts/zeichen/motive');
        for (const [name] of UI) assert.ok(HAUPT[name] && MAP[HAUPT[name]] === name, 'Haupt-Emoji fehlt oder passt nicht: ' + name);
        for (const [name, e] of [['herz', '❤'], ['uhr', '🕒'], ['welt', '🌐'], ['warnung', '⚠'], ['person', '👤'], ['stopp', '🛑'], ['bearbeiten', '✏'], ['tropfen', '💧']]) {
            assert.strictEqual(HAUPT[name], e);
            assert.strictEqual(Z.eingabe(Z.zeichen(name)), e);
        }
        const settings = {};
        const app = { db: { setting: (k, d) => (k in settings ? settings[k] : d), setSetting: (k, v) => { settings[k] = v; } } };
        const { Buttons } = require('../backend/buttons');
        const b = new Buttons(app), c = b.cfg();
        const eigene = ['💜', '☕', '🕐', '🦊', '✍️', '🧸', 'AB'];
        assert.ok(c.pages[0].buttons.length >= 5);
        eigene.length = Math.min(eigene.length, c.pages[0].buttons.length);
        eigene.forEach((e, i) => { c.pages[0].buttons[i].icon = e; });
        // wie im Editor: Feld zeigt das Zeichen, merkt sich das Original
        const feld = (orig, value) => Z.feld({ dataset: { orig }, value: value === undefined ? Z.sym(orig) : value });
        for (const x of c.pages[0].buttons) x.icon = feld(x.icon);
        const out = b.save({ cfg: Z.eingabe(JSON.stringify(c)) });
        assert.deepStrictEqual(out.pages[0].buttons.slice(0, eigene.length).map(x => x.icon), eigene);
        assert.strictEqual(feld('💜', '🐺'), '🐺', 'geändertes Feld gilt');
        for (const f of ['nexus-buttons.js', 'nexus-workspace.js']) {
            const src = fs.readFileSync(path.join(R, 'js', f), 'utf8');
            assert.match(src, /data-orig="' \+ esc\(/, f);
            assert.match(src, /GN_Z\.feld\(/, f);
        }
    });
    test('Zeichen: nichts davon landet in Datenbank oder Dateien', async () => {
        const os = require('os');
        const PUA = /[\uE000-\uE1FF]/;
        const g = Z.zeichen('speichern');
        const { openDatabase } = require('../backend/db');
        const db = await openDatabase(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nx-z-')), 'z.sqlite'));
        db.setSetting('speech_log', JSON.stringify([{ sent: g + ' Hallo 🦊' }]));
        db.setSetting('tpl_user', JSON.stringify([{ icon: g }]));
        assert.deepStrictEqual(JSON.parse(db.setting('speech_log', '')), [{ sent: 'Hallo 🦊' }]);
        assert.deepStrictEqual(JSON.parse(db.setting('tpl_user', '')), [{ icon: '💾' }]);
        // verschlüsselte Speicher: Klartext vor dem Verschlüsseln prüfen
        let roh = '';
        const fake = { app: { db: { setSetting: (k, v) => { roh = v; } } }, crypt: { encrypt: s => s } };
        const { Chat } = require('../backend/chat');
        Chat.prototype.put.call(fake, 'chat_msgs:usr_x', { a: [{ sys: true, text: g + ' Gruppe erstellt' }, { text: '🦊 Hallo' }] });
        assert.ok(!PUA.test(roh) && roh.includes('🦊 Hallo') && roh.includes('"Gruppe erstellt"'));
        const { NsfwHub } = require('../backend/nsfwhub');
        NsfwHub.prototype.save.call({ crypt: fake.crypt, app: fake.app }, { log: [{ text: g + ' Grenzen geändert' }] });
        assert.ok(!PUA.test(roh));
        const { NsfwSafe } = require('../backend/nsfwsafe');
        NsfwSafe.prototype.save.call({ crypt: fake.crypt, app: fake.app, cache: { log: [{ text: g + ' x' }] } });
        assert.ok(!PUA.test(roh));
        // Exporte und gespeicherte Namen des Kreativ-Bereichs
        const kreativ = fs.readFileSync(path.join(APP, 'backend', 'nsfwkreativ.js'), 'utf8').split('\n').filter(l => /\badd\(|normTimeline\(\{/.test(l));
        assert.ok(kreativ.length > 3 && !kreativ.some(l => /\\u[Ee][01][0-9A-Fa-f]{2}|[\uE000-\uE1FF]/.test(l)));
        assert.doesNotMatch(fs.readFileSync(path.join(APP, 'backend', 'gnaccount.js'), 'utf8'), /\\uE0|[\uE000-\uE1FF]/, 'gemeinsame Datei mit D2 Nexus (externer Browser)');
    });
};
