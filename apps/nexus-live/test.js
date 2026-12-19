'use strict';
/* Tests des Live-Dienstes ohne Pakete und ohne Netz (nur 127.0.0.1, Attrappen der Webseite): node test.js
   Die Testfälle liegen bei der App (apps/vrc-nexus/tests), weil sie dort mit dem Gegenstück zusammen geprüft werden – hier laufen nur die
   Fälle, die den Dienst betreffen: Browser-Fernsteuerung (toyweb, Ghost18 E5) und App-Empfang (toyapp, Ghost18 E6). */
process.env.NEXUS_NO_SERVER_CHECK = '1'; process.env.NEXUS_NO_LIVE = '1'; process.env.NEXUS_NO_PIPELINE = '1';
const path = require('path');
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const app = path.join(__dirname, '..', 'vrc-nexus', 'tests');
require(path.join(app, 'toyweb.test'))(test);
require(path.join(app, 'g18e6.test'))((name, fn) => { if (/toyapp/.test(name)) test(name, fn); });
(async () => {
    let bad = 0;
    for (const [name, fn] of tests) {
        try { await fn(); console.log('✔ ' + name); } catch (e) { bad++; console.error('✘ ' + name + '\n', e); }
    }
    console.log(bad ? '✘ ' + bad + ' von ' + tests.length + ' fehlgeschlagen' : '✔ alle ' + tests.length + ' Tests bestanden');
    process.exit(bad ? 1 : 0);
})();
