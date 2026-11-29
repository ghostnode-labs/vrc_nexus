'use strict';
/* 9.3 – globale Audio-Einstellungen (backend/settings.js, Reiter „Audio“): Standard, Prüfung, Speichern/Laden, Sicherung ohne Geräte-IDs. Nur Mocks. */
const assert = require('assert');
const { openDatabase } = require('../backend/db');

module.exports = function (test) {
    test('Audio-Einstellungen: Standard = Systemstandard, Prüfung, Speichern und Laden', async () => {
        const { Settings, TABS } = require('../backend/settings');
        const db = await openDatabase(null);
        const s = new Settings(db);
        assert.ok(TABS.audio);
        assert.strictEqual(s.get('audio.mic_id'), '');
        assert.strictEqual(s.get('audio.out_id'), '');
        assert.strictEqual(s.get('audio.volume'), 100);
        assert.strictEqual(s.get('audio.echo'), '');   // nichts vorgegeben → Funktion entscheidet
        const r = s.save({ 'audio.mic_id': 'abc123', 'audio.mic_label': 'USB-Mikrofon', 'audio.out_id': 'out9', 'audio.out_label': 'Kopfhörer', 'audio.volume': 250, 'audio.echo': 'off', 'audio.noise': 'quatsch', 'audio.agc': 'on' });
        assert.ok(r.changed.includes('audio.mic_id'));
        assert.strictEqual(s.get('audio.volume'), 100, 'Lautstärke auf 0–100 begrenzt');
        assert.strictEqual(s.get('audio.noise'), '', 'ungültige Auswahl → Standard');
        assert.strictEqual(s.get('audio.echo'), 'off');
        s.save({ 'audio.volume': -5, 'audio.mic_label': 'x'.repeat(900) });
        assert.strictEqual(s.get('audio.volume'), 0);
        assert.ok(s.get('audio.mic_label').length <= 400);
        // neu laden (andere Instanz, gleiche Datenbank)
        const s2 = new Settings(db);
        assert.strictEqual(s2.get('audio.out_label'), 'Kopfhörer');
        assert.strictEqual(s2.get('audio.agc'), 'on');
        // Oberfläche bekommt die Audio-Werte (window.VRCX.ui) – versteckte Felder tragen den Typ „hidden“
        assert.strictEqual(s2.ui()['audio.out_id'], 'out9');
        assert.ok(s2.schema().fields.filter(f => f.key.startsWith('audio.') && /_(id|label)$/.test(f.key)).every(f => f.type === 'hidden'));
    });

    test('Audio-Einstellungen: Sicherung enthält Namen, aber keine Geräte-IDs; Import übernimmt keine IDs', async () => {
        const { Settings } = require('../backend/settings');
        const { ClientTools } = require('../backend/clienttools');
        const db = await openDatabase(null);
        const s = new Settings(db);
        const ct = new ClientTools({ settings: s });
        s.save({ 'audio.mic_id': 'abc123', 'audio.mic_label': 'USB-Mikrofon', 'audio.out_id': 'out9', 'audio.out_label': 'Kopfhörer', 'audio.volume': 40 });
        const ex = ct.exportSettings();
        assert.ok(!('audio.mic_id' in ex.settings) && !('audio.out_id' in ex.settings), 'keine Geräte-IDs in der Sicherung');
        assert.strictEqual(ex.settings['audio.mic_label'], 'USB-Mikrofon');
        assert.strictEqual(ex.settings['audio.volume'], 40);
        const s2 = new Settings(await openDatabase(null)), ct2 = new ClientTools({ settings: s2 });
        const im = ct2.importSettings(JSON.stringify({ settings: { 'audio.mic_id': 'fremde-id', 'audio.mic_label': 'USB-Mikrofon', 'audio.volume': 40 } }));
        assert.strictEqual(im.imported, 2); assert.strictEqual(im.skipped, 1);
        assert.strictEqual(s2.get('audio.mic_id'), '', 'ID vom anderen Rechner wird nicht übernommen');
        assert.strictEqual(s2.get('audio.mic_label'), 'USB-Mikrofon', 'Name bleibt → Gerät wird per Name wiedergefunden');
    });
};
