'use strict';
/*
 * 9.3: 🖼️ Avatar-Galerie – eigene Tags und private Notizen je Avatar (nur lokal, Tabelle avatar_notes in der App-Datenbank)
 *   • wird nie hochgeladen oder synchronisiert; sie steckt nur in der verschlüsselten Cloud-Sicherung der ganzen Datenbank
 *   • 18+-Avatare (Inhalts-Tags) und ihre Einträge sind nur bei Freischaltung sichtbar (nicht im Privat-Modus / nach Panik)
 *   • Leistungs-Check: nur was die VRChat-API wirklich liefert (performanceRating je Plattform in unityPackages)
 */
const { str, now, arr, UserError } = require('./util');
const { UID } = require('./vrchat');

const MAX_TAGS = 12, MAX_TAG = 24, MAX_NOTE = 2000;
const ID_RE = /^avtr_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ADULT_TAGS = ['content_sex', 'content_adult', 'admin_content_adult', 'author_tag_nsfw', 'author_tag_18+', 'author_tag_erp', 'author_tag_adult', 'author_tag_lewd'];
const isAdult = tags => arr(tags).some(t => ADULT_TAGS.includes(str(t).toLowerCase()));

/** Bewertungsstufen der VRChat-API (performanceRating), von gut nach schlecht */
const RATINGS = ['Excellent', 'Good', 'Medium', 'Poor', 'VeryPoor'];
const PLATFORMS = { standalonewindows: 'PC', android: 'Quest', ios: 'iOS' };

/** Aktuelle Bewertung je Plattform aus unityPackages → { PC: 'Poor', Quest: 'VeryPoor', iOS: … } (nur gültige Stufen; Impostor-Varianten zählen nicht) */
function perfOf(packages) {
    const out = {}, best = {};
    for (const p of arr(packages)) {
        const pf = PLATFORMS[str(p && p.platform)], r = str(p && p.performanceRating);
        if (!pf || !RATINGS.includes(r)) continue;
        const variant = str(p.variant || 'standard');
        if (variant === 'impostor') continue;
        const rank = (variant === 'standard' ? 1e15 : 0) + (Date.parse(str(p.created_at)) || 0);
        if (best[pf] === undefined || rank > best[pf]) { best[pf] = rank; out[pf] = r; }
    }
    return out;
}
/** Zusatzangaben je Plattform, soweit die API sie liefert (Unity-Version, Stand, vorhandene Varianten) */
function perfDetail(packages) {
    const out = {};
    for (const p of arr(packages)) {
        const pf = PLATFORMS[str(p && p.platform)];
        if (!pf) continue;
        const d = out[pf] = out[pf] || { unity: '', updated: '', variants: [] };
        const variant = str(p.variant || 'standard');
        if (!d.variants.includes(variant)) d.variants.push(variant);
        if (variant !== 'impostor' && str(p.created_at) > d.updated) { d.updated = str(p.created_at); d.unity = str(p.unityVersion); }
    }
    return out;
}

function cleanTags(v) {
    const list = Array.isArray(v) ? v : str(v).split(/[,\n;]/);
    const out = [];
    for (let t of list) {
        t = str(t).replace(/[\u0000-\u001f\u007f<>"'`]/g, '').trim().replace(/^#+/, '').trim().toLowerCase();
        t = [...t].slice(0, MAX_TAG).join('').trim();
        if (t && !out.includes(t)) out.push(t);
        if (out.length >= MAX_TAGS) break;
    }
    return out;
}

class AvatarGallery {
    constructor(app) { this.app = app; }
    get db() { return this.app.db; }
    uid() { return UID; }
    visible() { return typeof this.app.nsfwVisible === 'function' ? this.app.nsfwVisible() : false; }
    /** alle Einträge dieses Kontos: { avtr_…: { tags, note } } – 18+-Einträge nur sichtbar, wenn freigeschaltet */
    all() {
        const vis = this.visible(), out = {};
        for (const r of this.db.prepare('SELECT vrc_id, tags, note, adult FROM avatar_notes WHERE user_id = ?').all(this.uid())) {
            if (r.adult && !vis) continue;
            let tags = []; try { tags = cleanTags(JSON.parse(r.tags)); } catch (e) { /* leer */ }
            out[r.vrc_id] = { tags, note: str(r.note) };
        }
        return out;
    }
    set(input) {
        const id = str(input.id);
        if (!ID_RE.test(id)) throw new UserError('Ungültige Avatar-ID.');
        const tags = cleanTags(input.tags), note = [...str(input.note).replace(/\u0000/g, '')].slice(0, MAX_NOTE).join('').trim();
        const adult = input.adult === true || ['1', 'true'].includes(str(input.adult)) ? 1 : 0;
        if (adult && !this.visible()) throw new UserError('Nicht verfügbar.');
        const uid = this.uid();
        if (!tags.length && !note) this.db.prepare('DELETE FROM avatar_notes WHERE user_id = ? AND vrc_id = ?').run(uid, id);
        else this.db.prepare('INSERT OR REPLACE INTO avatar_notes (user_id, vrc_id, tags, note, adult, updated) VALUES (?, ?, ?, ?, ?, ?)').run(uid, id, JSON.stringify(tags), note, adult, Math.round(now()));
        return { id, tags, note };
    }
    async action(act, input) {
        input = input || {};
        switch (act) {
            case 'avgal_get': return { entries: this.all() };
            case 'avgal_set': return Object.assign({ msg: 'Gespeichert.' }, this.set(input));
            default: throw new UserError('Unbekannte Aktion.');
        }
    }
}

module.exports = { AvatarGallery, perfOf, perfDetail, cleanTags, isAdult, RATINGS, ADULT_TAGS };
