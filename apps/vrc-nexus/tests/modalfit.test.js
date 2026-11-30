'use strict';
/* 9.5.3 – Detail-Fenster zwischen den Seitenleisten, volle Höhe, Moderations-Auswahl ohne doppelte Gruppenanzeige (statische Prüfung; Browser: tests/ui/chat2.js). */
const assert = require('assert'), fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..', 'renderer');
const rd = f => fs.readFileSync(path.join(R, f), 'utf8');
module.exports = test => {
    test('Fenster: Detail-Fenster füllen den Inhaltsbereich und laufen nie unter eine Seitenleiste', () => {
        const css = rd('css/app.css');
        assert.ok(/#userModal, #groupModal \{[^}]*bottom: 0 !important[^}]*align-items: flex-start/.test(css), 'Overlay mit fester Ober-/Unterkante');
        assert.ok(/#userModal \.pm-box, #groupModal \.pm-box \{[^}]*min-height: 100%[^}]*min-width: 0[^}]*max-width: 100%/.test(css), 'Fenster: min-height 100 %, min-width 0, max-width 100 %');
        assert.ok(!/height: 92vh/.test(css + rd('css/chat2.css')), 'keine feste 92vh-Höhe mehr');
        assert.ok(/\.u-left > \* \{ flex-shrink: 0; \}/.test(css), 'Karten der Info-Spalte schrumpfen nicht unter ihren Inhalt');
    });
    test('Moderation: eine Auswahl (Karte), kein zusätzliches <select> für die Gruppe', () => {
        const js = rd('js/nexus.js');
        assert.ok(!/data-umodpick/.test(js), 'kein Gruppen-<select> mehr');
        assert.ok(/data-umodsel/.test(js) && /t\.id !== 'uMod'/.test(js), 'Auswahl in der aufgeklappten Karte; Klick in #uMod lädt das Profil nicht neu');
    });
};
