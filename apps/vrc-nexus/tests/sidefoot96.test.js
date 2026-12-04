'use strict';
/* 9.6 – Fuß der linken Leiste (Direkt-Zugriff, Einstellungen, Design/Admin/Moderation/Sprache) liegt nie über Menüeinträgen.
 * Statische Prüfung von CSS/JS; die Darstellung selbst prüft tests/ui/layout-sweep.js mit Playwright. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const R = path.join(__dirname, '..', 'renderer');

module.exports = function (test) {
    test('9.6 Linke Leiste: Fuß bleibt unten (sticky, deckend) und hält Platz für die festen Knöpfe frei', () => {
        const css = fs.readFileSync(path.join(R, 'css', 'app.css'), 'utf8');
        const rule = css.match(/body\.nav-side \.vx-sidefoot \{([^}]*)\}/);
        assert.ok(rule, 'Regel für den Fuß fehlt');
        assert.match(rule[1], /position:\s*sticky/);
        assert.match(rule[1], /bottom:\s*0/);
        assert.match(rule[1], /var\(--nx-corner-h/, 'Platz für die Knöpfe unten');
        assert.match(rule[1], /var\(--bg-color\)/, 'deckender Hintergrund (Menüeinträge scheinen nicht durch)');
        // keine alten festen Abstände mehr, mit denen der Fuß über Menüeinträgen lag
        assert.ok(!/\.vx-menu \{ padding-bottom: (58|96|170)px/.test(css));
        const js = fs.readFileSync(path.join(R, 'js', 'nexus.js'), 'utf8');
        assert.match(js, /function reserveCorner\(\)/);
        assert.match(js, /setProperty\('--nx-corner-h'/);
    });
};
