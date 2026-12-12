'use strict';
/*
 * 9.9: Poster-Verwaltung in der App (Spiel & OSC → Poster). Eigene Umsetzung.
 * Die App zeigt die VRChat-Poster des GhostNode-Kontos, ändert Einstellungen und Bilder und setzt den Zeitplan – über die vorhandene
 * Dashboard-Verbindung (dashlink.js → client.php?a=poster_*, Geräte-Token). Was erlaubt ist, entscheidet allein die Webseite nach den
 * Rechten des Kontos (Besitz, Freigaben, Rollen); die App prüft hier nur Form und Grenzen der Eingaben und leitet Fehler verständlich weiter.
 * Nicht Teil der App: Poster anlegen/löschen, Freigaben ändern, Bilder hochladen – das bleibt auf der Webseite.
 * Es werden keine Zugangsdaten und keine Bilddaten gespeichert; die Liste liegt nur im Arbeitsspeicher.
 */
const { UserError, str, int, cut } = require('./util');

const MODES = ['fixed', 'rotate', 'schedule'];
const NEED = 'Nicht mit dem Dashboard verbunden – erst unter Einstellungen → Dashboard-Verbindung die Adresse und das Geräte-Token eintragen (Dashboard → Nexus → Client → Geräte).';
const id = v => { const n = int(v); if (n < 1 || n > 2147483647) throw new UserError('Ungültige Nummer.'); return n; };
/** Datum/Uhrzeit aus <input type="datetime-local"> („2026-12-24T18:00“) oder leer (= offen); sonst Fehler */
function when(v) {
    v = str(v).trim();
    if (v === '') return '';
    const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})$/.exec(v);
    if (!m) throw new UserError('Datum/Uhrzeit nicht lesbar (Form: 2026-12-24 18:00).');
    const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
    if (d.getFullYear() !== +m[1] || d.getMonth() !== +m[2] - 1 || d.getDate() !== +m[3] || d.getHours() !== +m[4]) throw new UserError('Datum/Uhrzeit gibt es nicht.');
    return m[1] + '-' + m[2] + '-' + m[3] + ' ' + m[4] + ':' + m[5];
}
const bool = v => v === true || v === 1 || v === '1' || v === 'true';
const slot = s => ({ id: int(s && s.id), slug: cut(s && s.slug, 48), title: cut(s && s.title, 80), folder: cut(s && s.folder, 40), note: cut(s && s.note, 500), enabled: bool(s && s.enabled), mode: MODES.includes(s && s.mode) ? s.mode : 'fixed',
    interval_min: int(s && s.interval_min), active_image: int(s && s.active_image), current: int(s && s.current), url: /^https:\/\//.test(str(s && s.url)) ? str(s.url) : '', level: cut(s && s.level, 10), own: bool(s && s.own), hits: int(s && s.hits), updated: int(s && s.updated) });
const image = i => ({ id: int(i && i.id), title: cut(i && i.title, 120), w: int(i && i.w), h: int(i && i.h), enabled: bool(i && i.enabled), start_at: int(i && i.start_at), end_at: int(i && i.end_at), live_now: bool(i && i.live_now), level: cut(i && i.level, 10) });

class PosterLink {
    constructor(app) { this.app = app; }
    link() {
        const l = this.app.link;
        if (!l || !l.base() || !l.token()) throw new UserError(NEED);
        return l;
    }
    async action(act, input) {
        input = input && typeof input === 'object' ? input : {};
        const l = this.link();
        switch (act) {
            case 'poster_list': {
                const r = await l.req('GET', 'poster_list&scope=' + (str(input.scope) === 'all' ? 'all' : 'mine'));
                return { slots: (Array.isArray(r.slots) ? r.slots : []).slice(0, 300).map(slot) };
            }
            case 'poster_get': {
                const r = await l.req('GET', 'poster_get&id=' + id(input.id));
                return { slot: slot(r.slot), images: (Array.isArray(r.images) ? r.images : []).slice(0, 500).map(image) };
            }
            case 'poster_save': {
                const b = { id: id(input.id) };
                if (input.title !== undefined) { b.title = cut(str(input.title).trim(), 80); if (!b.title) throw new UserError('Der Titel darf nicht leer sein.'); }
                if (input.note !== undefined) b.note = cut(str(input.note), 500);
                if (input.enabled !== undefined) b.enabled = bool(input.enabled) ? '1' : '0';
                if (input.mode !== undefined) { if (!MODES.includes(str(input.mode))) throw new UserError('Unbekannter Modus.'); b.mode = str(input.mode); }
                if (input.interval_min !== undefined) { const n = int(input.interval_min); if (n < 1 || n > 10080) throw new UserError('Wechsel-Zeit: 1 bis 10080 Minuten.'); b.interval_min = n; }
                const r = await l.req('POST', 'poster_slot_save', b);
                return { slot: slot(r.slot), msg: 'Gespeichert.' };
            }
            case 'poster_image': {
                const b = { id: id(input.id) };
                if (input.title !== undefined) b.title = cut(str(input.title).trim(), 120);
                if (input.enabled !== undefined) b.enabled = bool(input.enabled) ? '1' : '0';
                const r = await l.req('POST', 'poster_image_save', b);
                return { image: image(r.image), msg: 'Gespeichert.' };
            }
            case 'poster_plan': {
                const a = when(input.start), z = when(input.end);
                if (a && z && Date.parse(z.replace(' ', 'T')) <= Date.parse(a.replace(' ', 'T'))) throw new UserError('„Zeigen bis“ muss nach „Zeigen ab“ liegen.');
                const r = await l.req('POST', 'poster_plan', { slot: id(input.slot), image: id(input.image), start: a, end: z, set_mode: bool(input.set_mode) });
                return { image: image(r.image), msg: a || z ? 'Zeitplan gespeichert.' : 'Zeitplan entfernt.' };
            }
            case 'poster_activate': {
                await l.req('POST', 'poster_activate', { slot: id(input.slot), image: id(input.image) });
                return { msg: 'Aktives Bild gewechselt.' };
            }
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { PosterLink, when, slot, image };
