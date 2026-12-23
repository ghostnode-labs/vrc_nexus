'use strict';
/*
 * 9.9: Vorlagen-Sammlung für Chatbox, Overlays (Nexus-Szenen des Stream-Studios) und Tasten (Seiten der Nexus-Knöpfe).
 *   • eingebaute Vorlagen (im Code, nicht änderbar) + eigene Vorlagen (lokal gespeichert, höchstens 60)
 *   • „Anwenden“ legt eine Kopie an (Schnellknopf / Nexus-Szene / Knopf-Seite) – nichts wird überschrieben
 *   • Export/Import als JSON-Text: { format: "nexus-template", v: 1, kind, name, note?, data } – rein beschreibend, nie Code, Makros,
 *     Webhooks oder Schlüssel; strenge Prüfung (Größe, Felder, Zeichensatz, keine unbekannten Felder), Import speichert nur in die
 *     eigene Sammlung, ausgeführt wird nichts. Persönliche IDs (Freunde, Avatare) werden beim Export weggelassen.
 *   • kein 18+ in Vorlagen; Panik/Stop bleiben unberührt (Vorlagen steuern nichts selbst).
 * Teilen über den Marktplatz: dafür gibt es in der App noch keinen Weg für Vorlagen (der Marktplatz kennt nur Plugins/.nxp) – bewusst offen gelassen.
 */
const crypto = require('crypto');
const { str, cut, UserError } = require('./util');

const FORMAT = 'nexus-template', VERSION = 1;
const KINDS = { chatbox: ['\uE03F', 'Chatbox'], scene: ['\uE047', 'Overlays / Szene'], buttons: ['\uE03B', 'Tasten'] };
const LIM = { text: 32 * 1024, user: 60, name: 40, note: 200, chat: 144, buttons: 24 };
const BAD_TEXT = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/;
const PERSONAL = ['user', 'avatar', 'world', 'group'];   // persönliche IDs: nicht exportieren

/** eingebaute Vorlagen – Platzhalter wie {zeit} {musik} {welt} füllt die Chatbox beim Senden */
const BUILTIN = [
    { id: 'b-chat-afk', kind: 'chatbox', name: 'Gleich zurück', note: 'Kurze Pause', data: { text: '💤 bin gleich zurück' } },
    { id: 'b-chat-music', kind: 'chatbox', name: 'Musik läuft', note: 'Zeigt den aktuellen Song', data: { text: '🎵 {musik}' } },
    { id: 'b-chat-world', kind: 'chatbox', name: 'Wo ich bin', note: 'Welt und Uhrzeit', data: { text: '🌐 {welt} · {zeit}' } },
    { id: 'b-chat-hello', kind: 'chatbox', name: 'Hallo-Gruß', note: '', data: { text: '👋 Hallo zusammen!' } },
    { id: 'b-scene-all', kind: 'scene', name: 'Alle Overlays an', note: 'Info-Leiste, Chat, Leiste und Untertitel sichtbar', data: { overlays: { obs: true, chat: true, bar: true, subs: true } } },
    { id: 'b-scene-min', kind: 'scene', name: 'Nur Info-Leiste', note: 'Ruhiger Stream', data: { overlays: { obs: true, chat: false, bar: false, subs: false } } },
    { id: 'b-scene-off', kind: 'scene', name: 'Alle Overlays aus', note: 'Pause', data: { overlays: { obs: false, chat: false, bar: false, subs: false } } },
    { id: 'b-btn-status', kind: 'buttons', name: 'Status-Seite', note: 'Vier Status-Knöpfe',
        data: { buttons: [{ icon: '🔵', label: 'Join Me', color: 'cyan', kind: 'status', status: 'join me' }, { icon: '🟢', label: 'Online', color: 'green', kind: 'status', status: 'active' }, { icon: '🟡', label: 'Fragen', color: 'gold', kind: 'status', status: 'ask me' }, { icon: '🔴', label: 'Beschäftigt', color: 'red', kind: 'status', status: 'busy' }] } },
    { id: 'b-btn-nav', kind: 'buttons', name: 'Navigation', note: 'Schnell zu Freunden, Community, Start', data: { buttons: [{ icon: '🏠', label: 'Start', color: '', kind: 'tab', tab: 'home' }, { icon: '👥', label: 'Freunde', color: 'cyan', kind: 'tab', tab: 'friends' }, { icon: '🫂', label: 'Community', color: 'violet', kind: 'tab', tab: 'community' }] } },
];

const id = () => 'u' + crypto.randomBytes(5).toString('hex');
const text = (v, n, what) => {
    const s = str(v).replace(/\r/g, '');
    if (BAD_TEXT.test(s)) throw new UserError(what + ': Steuerzeichen sind nicht erlaubt.');
    return cut(s.trim(), n);
};

class Templates {
    constructor(app) { this.app = app; }
    user() {
        let l; try { l = JSON.parse(this.app.db.setting('tpl_user', '[]')); } catch (e) { l = []; }
        return (Array.isArray(l) ? l : []).filter(t => t && KINDS[t.kind] && /^u[0-9a-f]{10}$/.test(str(t.id))).slice(0, LIM.user);
    }
    write(l) { this.app.db.setSetting('tpl_user', JSON.stringify(l.slice(0, LIM.user))); }

    /** Nutzdaten je Art prüfen und säubern; wirft UserError bei Unsinn */
    cleanData(kind, d) {
        if (!d || typeof d !== 'object' || Array.isArray(d)) throw new UserError('Vorlage: Daten fehlen.');
        if (kind === 'chatbox') {
            const t = text(d.text, LIM.chat, 'Chatbox-Text');
            if (!t) throw new UserError('Chatbox-Text ist leer.');
            return { text: t };
        }
        if (kind === 'scene') {
            const studio = this.app.studio; if (!studio) throw new UserError('Overlays gibt es nur in der PC-App.');
            const o = studio.clean({ name: 'x', obs_scene: d.obs_scene, chatbox: d.chatbox, timers: d.timers, overlays: d.overlays });
            const out = { overlays: o.overlays };
            if (o.obs_scene) out.obs_scene = o.obs_scene;
            if (o.chatbox) out.chatbox = o.chatbox;
            if (o.timers !== 'keep') out.timers = o.timers;
            return out;
        }
        if (kind === 'buttons') {
            const { clean } = require('./buttons');
            if (!Array.isArray(d.buttons) || !d.buttons.length) throw new UserError('Tasten-Vorlage: keine Knöpfe.');
            return { buttons: d.buttons.slice(0, LIM.buttons).map(b => { const c = clean(b && typeof b === 'object' ? b : {}); delete c.id; return c; }) };
        }
        throw new UserError('Unbekannte Art.');
    }
    entry(t, builtin) { return { id: t.id, kind: t.kind, name: t.name, note: t.note || '', data: t.data, builtin: !!builtin }; }
    find(tid) {
        const t = BUILTIN.find(x => x.id === str(tid)) || this.user().find(x => x.id === str(tid));
        if (!t) throw new UserError('Vorlage nicht gefunden.');
        return t;
    }
    list() {
        return { kinds: Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, { icon: v[0], name: v[1], ok: k !== 'scene' || !!this.app.studio }])),
            items: BUILTIN.map(t => this.entry(t, true)).concat(this.user().map(t => this.entry(t, false))), max: LIM.user };
    }
    add(kind, name, note, data) {
        if (!KINDS[kind]) throw new UserError('Unbekannte Art.');
        const l = this.user();
        if (l.length >= LIM.user) throw new UserError('Höchstens ' + LIM.user + ' eigene Vorlagen.');
        const nm = text(name, LIM.name, 'Name').replace(/\s+/g, ' ');
        if (!nm) throw new UserError('Name fehlt.');
        const t = { id: id(), kind, name: nm, note: text(note, LIM.note, 'Notiz'), data: this.cleanData(kind, data) };
        l.push(t); this.write(l);
        return t;
    }
    /** aus etwas Vorhandenem eine Vorlage machen: Schnellknopf (Chatbox), Nexus-Szene, Knopf-Seite */
    saveFrom(kind, source, name) {
        if (kind === 'chatbox') {
            const p = this.app.game.presets().find(x => String(x.id) === str(source) && x.kind === 'chatbox');
            if (!p) throw new UserError('Schnellknopf nicht gefunden.');
            return this.add('chatbox', name || p.label, '', { text: p.payload && p.payload.text });
        }
        if (kind === 'scene') {
            const p = this.app.studio && this.app.studio.cfg().presets.find(x => x.id === str(source));
            if (!p) throw new UserError('Szene nicht gefunden.');
            return this.add('scene', name || p.name, '', { obs_scene: p.obs_scene, chatbox: p.chatbox, timers: p.timers, overlays: p.overlays });
        }
        if (kind === 'buttons') {
            const pg = this.app.buttons.cfg().pages.find(x => x.id === str(source));
            if (!pg) throw new UserError('Seite nicht gefunden.');
            return this.add('buttons', name || pg.name, '', { buttons: pg.buttons.map(b => this.strip(b)) });
        }
        throw new UserError('Unbekannte Art.');
    }
    strip(b) { const o = Object.assign({}, b); for (const k of PERSONAL) delete o[k]; return o; }
    del(tid) {
        const l = this.user(), n = l.filter(t => t.id !== str(tid));
        if (n.length === l.length) throw new UserError('Nur eigene Vorlagen lassen sich löschen.');
        this.write(n);
    }
    /** Kopie anlegen (Schnellknopf / Nexus-Szene / Knopf-Seite) – nichts bestehendes wird überschrieben */
    apply(tid) {
        const t = this.find(tid), d = this.cleanData(t.kind, t.data);
        if (t.kind === 'chatbox') { this.app.game.presetSave(t.name, 'chatbox', { text: d.text }); return { msg: '\uE03F Schnellknopf „' + t.name + '“ angelegt.' }; }
        if (t.kind === 'scene') {
            const s = this.app.studio, c = s.cfg();
            if (c.presets.length >= 30) throw new UserError('Höchstens 30 Nexus-Szenen.');
            const p = s.clean(Object.assign({ name: t.name }, d, { id: '' }));
            c.presets.push(p); s.write(c);
            return { msg: '\uE047 Nexus-Szene „' + t.name + '“ angelegt.' };
        }
        const b = this.app.buttons, c = b.cfg();
        if (c.pages.length >= 12) throw new UserError('Höchstens 12 Seiten.');
        c.pages.push({ id: '', name: cut(t.name, 20), buttons: d.buttons });
        b.save({ cfg: c, quiet: 1 });
        return { msg: '\uE03B Seite „' + t.name + '“ angelegt.' };
    }
    export(tid) {
        const t = this.find(tid), o = { format: FORMAT, v: VERSION, kind: t.kind, name: t.name };
        if (t.note) o.note = t.note;
        const d = JSON.parse(JSON.stringify(this.cleanData(t.kind, t.data)));
        if (d.buttons) d.buttons = d.buttons.map(b => this.strip(b));
        o.data = d;
        return JSON.stringify(o, null, 1);
    }
    import(raw) {
        raw = str(raw);
        if (raw.length > LIM.text) throw new UserError('Datei zu groß.');
        let o; try { o = JSON.parse(raw); } catch (e) { throw new UserError('Das ist keine gültige Vorlage (JSON).'); }
        if (!o || typeof o !== 'object' || Array.isArray(o) || o.format !== FORMAT) throw new UserError('Das ist keine VRC-Nexus-Vorlage.');
        if (o.v !== VERSION) throw new UserError('Diese Vorlage hat eine unbekannte Version.');
        const extra = Object.keys(o).filter(k => !['format', 'v', 'kind', 'name', 'note', 'data'].includes(k));
        if (extra.length) throw new UserError('Unbekanntes Feld: ' + cut(extra[0], 20));
        if (!KINDS[o.kind]) throw new UserError('Unbekannte Art.');
        return this.add(o.kind, o.name, o.note, o.data);
    }
    async action(act, input) {
        const out = extra => Object.assign(this.list(), extra || {});
        switch (act) {
            case 'tpl_list': return out();
            case 'tpl_apply': return out(this.apply(input.id));
            case 'tpl_save_from': this.saveFrom(str(input.kind), input.source, input.name); return out({ msg: 'Vorlage gespeichert.' });
            case 'tpl_save': { let d = input.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { throw new UserError('Daten ungültig.'); } } this.add(str(input.kind), input.name, input.note, d); return out({ msg: 'Vorlage gespeichert.' }); }
            case 'tpl_del': this.del(input.id); return out({ msg: 'Gelöscht.' });
            case 'tpl_export': return { json: this.export(input.id), name: this.find(input.id).name };
            case 'tpl_import': { const t = this.import(input.json); return out({ msg: 'Vorlage „' + t.name + '“ importiert.' }); }
            case 'tpl_sources': return { chatbox: this.app.game.presets().filter(p => p.kind === 'chatbox').map(p => ({ id: String(p.id), name: p.label })),
                scene: this.app.studio ? this.app.studio.cfg().presets.map(p => ({ id: p.id, name: p.name })) : [], buttons: this.app.buttons.cfg().pages.map(p => ({ id: p.id, name: p.name })) };
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { Templates, BUILTIN, FORMAT };
