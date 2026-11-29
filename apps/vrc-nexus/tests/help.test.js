'use strict';
/* 9.4 – Offline-Hilfe: eigene Volltextsuche (renderer/js/nexus-helpsearch.js) und die Hilfe-Artikel (renderer/help/*).
 * Prüft Faltung (Diakritika, ß, ae/oe/ue), Präfix-/Tippfehler-Treffer, Rangfolge, Ausschnitte mit Markierungen sowie die Dateien selbst:
 * Index vollständig, Kopfdaten, Verweise auf echte Seiten, nur https-Links, keine 18+-Inhalte in der allgemeinen Hilfe. Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const HS = require('../renderer/js/nexus-helpsearch');

const HELP = path.join(__dirname, '..', 'renderer', 'help');
const read = f => fs.readFileSync(path.join(HELP, f), 'utf8');
const LANGS = ['de', 'en'];
const docsOf = lang => JSON.parse(read('index.json')).articles.map(a => {
    const p = HS.parseArticle(read(lang + '/' + a.id + '.md'));
    return { id: a.id, cat: a.cat, title: p.meta.title, summary: p.meta.summary, keywords: p.meta.keywords, body: p.body };
});

module.exports = test => {
    test('9.4 Hilfe-Suche: Faltung, Präfix, Tippfehler, Rangfolge, Ausschnitt', () => {
        assert.strictEqual(HS.fold('Übersetzer Straße Čeština ÆØ'), 'ubersetzer strasse cestina aeo');
        assert.deepStrictEqual(HS.queryTokens('Chat-Box, a 7  Chat-Box'), ['chat', 'box', '7'], 'ein Zeichen nur bei Zahlen, ohne Doppelte');
        assert.ok(HS.near('mikrofon', 'mikrofn') && HS.near('mikrofon', 'mikrofno') && HS.near('abc', 'abd') && !HS.near('abc', 'axx') && !HS.near('abc', 'abcde'));
        const ix = HS.build([
            { id: 'a', title: 'Übersetzer', summary: 'Texte übersetzen', keywords: 'untertitel', body: '## Anbieter\nDeepL oder Google nutzen.\nDie Chatbox wird mit übersetzt.' },
            { id: 'b', title: 'Chatbox', summary: 'Nachrichten senden', keywords: 'chat', body: 'Die Chatbox zeigt 144 Zeichen. Der Übersetzer kann sie übersetzen.' },
            { id: 'c', title: 'Mikrofon', summary: 'Audio', keywords: 'ton', body: 'Wähle dein Mikrofon unter Einstellungen.' },
        ]);
        assert.strictEqual(HS.search(ix, 'uebersetzer')[0].id, 'a', 'ue ≙ ü');
        assert.strictEqual(HS.search(ix, 'UBERSETZER')[0].id, 'a', 'ohne Umlaut');
        assert.strictEqual(HS.search(ix, 'chatb')[0].id, 'b', 'Präfix, Titel zählt mehr als Text');
        assert.strictEqual(HS.search(ix, 'mikrofn')[0].id, 'c', 'Tippfehler');
        assert.deepStrictEqual(HS.search(ix, 'chatbox übersetzer').map(r => r.id).sort(), ['a', 'b'], 'alle Begriffe müssen vorkommen');
        assert.deepStrictEqual(HS.search(ix, 'xyzxyz'), []); assert.deepStrictEqual(HS.search(ix, ''), []); assert.deepStrictEqual(HS.search(ix, ' - '), []);
        assert.strictEqual(HS.search(ix, 'mikrofon xyzxyz')[0].id, 'c', 'passt nichts auf alle, kommen Teiltreffer');
        assert.strictEqual(HS.search(ix, 'chatbox', 1).length, 1, 'Begrenzung');
        const r = HS.search(ix, 'deepl')[0];
        assert.strictEqual(r.id, 'a'); assert.strictEqual(r.snippet.text, 'DeepL oder Google nutzen.');
        assert.deepStrictEqual(r.snippet.marks.map(([a, b]) => r.snippet.text.slice(a, b)), ['DeepL']);
        const s2 = HS.search(ix, 'übersetz')[0].snippet;
        assert.ok(s2.marks.length && s2.marks.every(([a, b]) => HS.fold(s2.text.slice(a, b)).startsWith('ubersetz')), 'Markierungen sitzen auf den Treffern');
    });

    test('9.4 Hilfe-Suche: lange Zeilen werden gekürzt, Markdown verschwindet im Ausschnitt', () => {
        const long = 'Anfang ' + 'wort '.repeat(60) + '**fett** [Link](https://example.org/x) Zielwort und Rest ' + 'ende '.repeat(60);
        const ix = HS.build([{ id: 'x', title: 'T', summary: '', keywords: '', body: '- ' + long }]);
        const s = HS.search(ix, 'zielwort')[0].snippet;
        assert.ok(s.text.length <= 175 && s.text.startsWith('…') && s.text.endsWith('…'), s.text.length + '');
        assert.ok(!/[*\[\]()]/.test(s.text) && s.text.includes('Link Zielwort'), 'Markdown entfernt: ' + s.text);
        assert.strictEqual(s.text.slice(s.marks[0][0], s.marks[0][1]), 'Zielwort');
        const p = HS.parseArticle('﻿---\ntitle: A: B\nkeywords: x y\n---\n## H\nText');
        assert.deepStrictEqual(p.meta, { title: 'A: B', keywords: 'x y' }); assert.strictEqual(p.body, '## H\nText');
        assert.deepStrictEqual(HS.parseArticle('nur Text').meta, {});
    });

    test('9.4 Hilfe-Artikel: Index vollständig, Kopfdaten, Verweise, Links, keine 18+-Inhalte', () => {
        const index = JSON.parse(read('index.json'));
        const cats = new Set(index.categories.map(c => c.id));
        const ids = index.articles.map(a => a.id);
        assert.strictEqual(new Set(ids).size, ids.length, 'keine doppelten Artikel');
        assert.ok(ids.length >= 10, 'die Hauptbereiche sind abgedeckt');
        for (const c of index.categories) for (const l of LANGS) assert.ok(c.title[l], 'Kategorie ' + c.id + ' ' + l);
        const page = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'page.html'), 'utf8');
        const SET_TABS = ['system', 'ui', 'social', 'notify', 'vr', 'media', 'audio', 'tr', 'link', 'int', 'adv'];
        for (const a of index.articles) {
            assert.ok(cats.has(a.cat), a.id + ': Kategorie');
            assert.ok(a.open && a.open.length, a.id + ': Ziel zum Öffnen');
            for (const o of a.open) {
                assert.ok(page.includes('data-tab="' + o.tab + '"'), a.id + ': Seite ' + o.tab + ' gibt es im Menü');
                assert.ok(o.label, a.id + ': Beschriftung');
                if (o.set) assert.ok(o.tab === 'settings' && SET_TABS.includes(o.set), a.id + ': Einstellungs-Reiter ' + o.set);
            }
            for (const l of LANGS) {
                const f = path.join(HELP, l, a.id + '.md');
                assert.ok(fs.existsSync(f), a.id + ' fehlt in ' + l);
                const p = HS.parseArticle(fs.readFileSync(f, 'utf8'));
                for (const k of ['title', 'summary', 'keywords']) assert.ok(p.meta[k] && p.meta[k].length > 3, a.id + '/' + l + ': ' + k);
                assert.ok(p.body.length > 300, a.id + '/' + l + ': Text');
                assert.ok(!/^#\s/m.test(p.body), a.id + '/' + l + ': Titel kommt aus dem Kopf, keine H1');
                for (const m of p.body.matchAll(/\]\(([^)]*)\)/g)) assert.ok(/^https:\/\//.test(m[1]), a.id + ': nur https-Links');
                assert.ok(!/nsfw|18\+|🔞|erp\b|sexual|adult|spielzeug|toy/i.test(fs.readFileSync(f, 'utf8')), a.id + '/' + l + ': 18+-Hilfe gehört in den 18+-Bereich');
            }
        }
        for (const l of fs.readdirSync(HELP).filter(x => fs.statSync(path.join(HELP, x)).isDirectory()))
            for (const f of fs.readdirSync(path.join(HELP, l))) assert.ok(ids.includes(f.replace(/\.md$/, '')), l + '/' + f + ' steht nicht im Index');
    });

    test('9.4 Hilfe-Suche mit den echten Artikeln (de + en)', () => {
        const de = HS.build(docsOf('de')), en = HS.build(docsOf('en'));
        const top = (ix, q) => (HS.search(ix, q)[0] || {}).id;
        assert.strictEqual(top(de, 'chatbox'), 'game'); assert.strictEqual(top(de, 'Uebersetzer'), 'game');
        assert.strictEqual(top(de, 'push to talk'), 'voice'); assert.strictEqual(top(de, 'sprachraeume'), 'voice');
        assert.strictEqual(top(de, 'mikrofon'), 'audio'); assert.strictEqual(top(de, 'testton'), 'audio');
        assert.strictEqual(top(de, 'jahresrückblick'), 'year'); assert.strictEqual(top(de, 'heatmap'), 'year');
        assert.strictEqual(top(de, 'cloud sicherung passwort'), 'privacy'); assert.strictEqual(top(de, 'backup'), 'privacy');
        assert.strictEqual(top(de, 'twitch'), 'stream'); assert.strictEqual(top(de, 'nxp'), 'plugins');
        assert.strictEqual(top(de, 'steamvr'), 'tools'); assert.strictEqual(top(de, 'geburtstag'), 'friends');
        assert.strictEqual(top(de, 'tastenkürzel'), 'start'); assert.strictEqual(top(de, 'kontrast'), 'settings');
        assert.strictEqual(top(en, 'voice rooms'), 'voice'); assert.strictEqual(top(en, 'heatmap'), 'year'); assert.strictEqual(top(en, 'backup password'), 'privacy');
        assert.strictEqual(top(en, 'shortcuts'), 'start'); assert.strictEqual(top(en, 'microphone'), 'audio');
        const r = HS.search(de, 'osc');
        assert.strictEqual(r[0].id, 'game'); assert.ok(r[0].snippet.text.length > 10);
        assert.deepStrictEqual(HS.search(de, 'qqqq'), []);
        assert.ok(HS.search(de, 'a').length === 0, 'ein Buchstabe sucht nichts');
    });
};
