'use strict';
/* 9.9 – Poster verwalten in der App (backend/posterlink.js, renderer/js/nexus-posters.js): Eingaben prüfen, Anfragen an client.php, Anzeige maskiert.
 * Nur Attrappen (keine Dashboard-Verbindung, kein Electron, keine echten Konten). Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { PosterLink, when } = require('../backend/posterlink');

function fake(answer) {
    const calls = [];
    const link = { base: () => 'https://gn.test', token: () => 'gnx_' + 'a'.repeat(40), req: async (m, a, b) => { calls.push([m, a, b]); return typeof answer === 'function' ? answer(m, a, b) : answer; } };
    return { pl: new PosterLink({ link }), calls };
}
const SLOT = { id: 7, slug: 'abc', title: 'Bühne <b>', folder: '', note: 'n', enabled: 1, mode: 'rotate', interval_min: 30, active_image: 3, current: 3, url: 'https://gn.test/p/abc.png', level: 'edit', own: true, hits: 5, updated: 1 };

module.exports = test => {
    test('9.9 Poster-App: Datum/Uhrzeit prüfen (leer = offen, unmögliche Daten abgelehnt)', () => {
        assert.strictEqual(when(''), ''); assert.strictEqual(when(null), '');
        assert.strictEqual(when('2026-12-24T18:30'), '2026-12-24 18:30'); assert.strictEqual(when('2026-12-24 18:30'), '2026-12-24 18:30');
        for (const bad of ['morgen', '24.12.2026 18:00', '2026-02-30T10:00', '2026-12-24T25:00', '2026-12-24']) assert.throws(() => when(bad), /nicht lesbar|gibt es nicht/, bad);
    });

    test('9.9 Poster-App: ohne Dashboard-Verbindung klare Meldung, nichts wird gesendet', async () => {
        const pl = new PosterLink({ link: { base: () => '', token: () => '', req: async () => { throw new Error('darf nicht aufgerufen werden'); } } });
        await assert.rejects(() => pl.action('poster_list', {}), /Nicht mit dem Dashboard verbunden/);
        await assert.rejects(() => new PosterLink({}).action('poster_list', {}), /Nicht mit dem Dashboard verbunden/);
    });

    test('9.9 Poster-App: Liste und Details werden gesäubert (nur https-Adresse, feste Felder, begrenzte Länge)', async () => {
        const { pl, calls } = fake((m, a) => a.startsWith('poster_list') ? { ok: true, slots: [Object.assign({}, SLOT, { url: 'javascript:alert(1)', mode: 'evil', token_hash: 'geheim', extra: 1, title: 'x'.repeat(200) }), SLOT] }
            : { ok: true, slot: SLOT, images: [{ id: 1, title: 'Bild', w: 64, h: 32, enabled: 1, start_at: 5, end_at: 9, live_now: 0, level: 'edit', source_url: 'http://intern/' }] });
        const l = await pl.action('poster_list', { scope: 'all' });
        assert.strictEqual(calls[0][1], 'poster_list&scope=all');
        assert.strictEqual(l.slots[0].url, '', 'javascript:-Adresse verworfen'); assert.strictEqual(l.slots[0].mode, 'fixed'); assert.strictEqual(l.slots[0].title.length, 80);
        assert.ok(!('token_hash' in l.slots[0]) && !('extra' in l.slots[0]));
        assert.strictEqual(l.slots[1].url, 'https://gn.test/p/abc.png');
        await pl.action('poster_list', { scope: 'bogus&x=1' });
        assert.strictEqual(calls[1][1], 'poster_list&scope=mine', 'unbekannter Bereich → mine (keine Parameter-Einschleusung)');
        const g = await pl.action('poster_get', { id: '7' });
        assert.strictEqual(calls[2][1], 'poster_get&id=7'); assert.ok(!('source_url' in g.images[0]) && g.images[0].start_at === 5);
        await pl.action('poster_get', { id: '7&evil=1x' });
        assert.strictEqual(calls[3][1], 'poster_get&id=7', 'Nummer wird zur Zahl – nichts wird in die Adresse eingeschleust');
        await assert.rejects(() => pl.action('poster_get', { id: 'abc' }), /Ungültige Nummer/);
        await assert.rejects(() => pl.action('poster_get', { id: 0 }), /Ungültige Nummer/);
    });

    test('9.9 Poster-App: Einstellungen speichern – nur erlaubte Felder, Grenzen', async () => {
        const { pl, calls } = fake({ ok: true, slot: SLOT });
        const r = await pl.action('poster_save', { id: 7, title: ' Neu ', note: 'N', enabled: false, mode: 'schedule', interval_min: 15, slug: 'hack', visibility: 'public', owner: 1, bg: '#000' });
        assert.deepStrictEqual(calls[0], ['POST', 'poster_slot_save', { id: 7, title: 'Neu', note: 'N', enabled: '0', mode: 'schedule', interval_min: 15 }]);
        assert.strictEqual(r.msg, 'Gespeichert.');
        await assert.rejects(() => pl.action('poster_save', { id: 7, title: '   ' }), /Titel/);
        await assert.rejects(() => pl.action('poster_save', { id: 7, mode: 'x' }), /Modus/);
        await assert.rejects(() => pl.action('poster_save', { id: 7, interval_min: 0 }), /Wechsel-Zeit/);
        await assert.rejects(() => pl.action('poster_save', { id: 7, interval_min: 99999 }), /Wechsel-Zeit/);
        assert.strictEqual(calls.length, 1, 'bei Fehlern wird nichts gesendet');
        await pl.action('poster_save', { id: 7, enabled: '1' });
        assert.deepStrictEqual(calls[1][2], { id: 7, enabled: '1' }, 'nur geänderte Felder');
    });

    test('9.9 Poster-App: Bild, Zeitplan, aktives Bild', async () => {
        const { pl, calls } = fake({ ok: true, image: { id: 3, title: 'T', start_at: 1, end_at: 2 } });
        await pl.action('poster_image', { id: 3, title: 'Neu', enabled: true, source_url: 'http://x', visibility: 'public' });
        assert.deepStrictEqual(calls[0][2], { id: 3, title: 'Neu', enabled: '1' });
        const p = await pl.action('poster_plan', { slot: 7, image: 3, start: '2026-12-24T18:00', end: '2026-12-26T18:00', set_mode: '1' });
        assert.deepStrictEqual(calls[1], ['POST', 'poster_plan', { slot: 7, image: 3, start: '2026-12-24 18:00', end: '2026-12-26 18:00', set_mode: true }]); assert.strictEqual(p.msg, 'Zeitplan gespeichert.');
        const q = await pl.action('poster_plan', { slot: 7, image: 3, start: '', end: '' });
        assert.strictEqual(q.msg, 'Zeitplan entfernt.'); assert.strictEqual(calls[2][2].set_mode, false);
        await assert.rejects(() => pl.action('poster_plan', { slot: 7, image: 3, start: '2026-12-26T18:00', end: '2026-12-24T18:00' }), /nach/);
        await assert.rejects(() => pl.action('poster_plan', { slot: 7, image: 3, start: '2026-12-26T18:00', end: '2026-12-26T18:00' }), /nach/);
        await assert.rejects(() => pl.action('poster_plan', { slot: 7, image: 3, start: 'gestern' }), /nicht lesbar/);
        assert.strictEqual(calls.length, 3);
        await pl.action('poster_activate', { slot: 7, image: 3 });
        assert.deepStrictEqual(calls[3], ['POST', 'poster_activate', { slot: 7, image: 3 }]);
        await assert.rejects(() => pl.action('poster_delete', { id: 1 }), /Unbekannte Aktion/);
        await assert.rejects(() => pl.action('poster_create', {}), /Unbekannte Aktion/);
    });

    test('9.9 Poster-App: Fehler des Servers (fehlende Rechte) kommen unverändert bei der Person an', async () => {
        const { pl } = fake(() => { throw new (require('../backend/util').UserError)('Dafür fehlt dir das Recht in diesem Slot (✎ Bearbeiten).'); });
        await assert.rejects(() => pl.action('poster_save', { id: 7, title: 'x' }), /fehlt dir das Recht/);
    });

    test('9.9 Poster-App: Oberfläche maskiert Texte vom Server, Nur-Ansehen sperrt die Felder', async () => {
        const src = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'js', 'nexus-posters.js'), 'utf8');
        const listeners = {};
        const box = { dataset: {}, innerHTML: '', addEventListener: (t, f) => { listeners[t] = f; } };
        const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
        const evil = '<img src=x onerror=alert(1)>';
        const calls = [];
        const win = { NexusUI: { esc, toast: () => {}, api: async (a, d) => { calls.push([a, d]);
            if (a === 'poster_list') return { slots: [{ id: 1, title: evil, note: evil, mode: 'fixed', enabled: true, level: 'edit' }, { id: 2, title: 'Fremd', mode: 'fixed', enabled: true, level: 'view' }] };
            if (a === 'poster_get') return d.id === 1 ? { slot: { id: 1, title: evil, note: '', mode: 'schedule', enabled: true, level: 'edit', interval_min: 30, active_image: 5, url: 'https://gn.test/p/x.png' }, images: [{ id: 5, title: evil, w: 8, h: 8, enabled: true, start_at: 0, end_at: 0, level: 'edit' }] }
                : { slot: { id: 2, title: 'Fremd', note: '', mode: 'fixed', enabled: true, level: 'view', interval_min: 0, active_image: 0, url: '' }, images: [{ id: 9, title: 'x', w: 8, h: 8, enabled: true, start_at: 0, end_at: 0, level: 'view' }] };
            return { msg: 'OK' }; } }, t: s => s, matchMedia: null };
        vm.runInNewContext(src, { window: win, document: {}, FormData: class {} });
        win.NexusPosters.open(box);
        await new Promise(r => setImmediate(r));
        assert.ok(box.innerHTML.includes('&lt;img src=x onerror=alert(1)&gt;') && !box.innerHTML.includes('<img src=x'), 'Titel maskiert');
        listeners.click({ target: { closest: () => ({ dataset: { ps: 'open', id: '1' } }) } });
        await new Promise(r => setImmediate(r));
        assert.ok(!box.innerHTML.includes('<img src=x') && box.innerHTML.includes('type="datetime-local"') && !/disabled/.test(box.innerHTML), 'Detail maskiert; mit Recht bearbeitbar');
        assert.ok(box.innerHTML.includes('Als aktives Bild') === false, 'aktives Bild bekommt keinen „aktiv“-Knopf');
        listeners.click({ target: { closest: () => ({ dataset: { ps: 'open', id: '2' } }) } });
        await new Promise(r => setImmediate(r));
        assert.ok(/disabled/.test(box.innerHTML) && !box.innerHTML.includes('Zeitplan speichern') && box.innerHTML.includes('nur ansehen'), 'Nur-Ansehen: Felder gesperrt, keine Speichern-Knöpfe');
        assert.ok(!/<script|innerHTML\s*=\s*[^;]*\+\s*(?:s|i)\.(?:title|note)/.test(src), 'kein Titel/Notiz ohne esc()');
    });

    test('9.9 Poster-App: in Anwendung, Client-Tab, Seite und Wörterbuch eingebunden', () => {
        const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
        assert.ok(rd('backend/app.js').includes("act.startsWith('poster_')") && rd('backend/app.js').includes('posterlink'));
        assert.ok(rd('renderer/js/nexus-client.js').includes('data-sub="posters"') && rd('renderer/js/nexus-client.js').includes('NexusPosters.open'));
        assert.ok(rd('renderer/page.html').includes('js/nexus-posters.js'));
        const dict = rd('renderer/js/i18n-dict.js');
        for (const k of ['Alle Poster', 'Zeitplan speichern', 'Zeigen ab']) assert.ok(dict.includes('"' + k + '"'), 'Wörterbuch: ' + k);
    });
};
