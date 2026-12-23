'use strict';
/*
 * 9.0 SteamVR-Werkzeuge (Teil 2, eigene Umsetzung) – reine Logik, ohne Electron:
 *  📐 Spielbereich-Profile: aktuellen Spielbereich (Nullpunkt stehend/sitzend, Größe, Begrenzungen) unter einem Namen speichern,
 *     umbenennen, löschen, anwenden. Vor dem Anwenden wird der aktuelle Stand als Sicherung gemerkt („Rückgängig“).
 *     Alle Daten werden vor dem Schreiben geprüft (hier und noch einmal im Helfer).
 *  🖥 Render-Auflösung je Welt: Regeln Welt-ID → Supersampling; beim Weltwechsel Regel, sonst Standard (Wert, automatisch oder unverändert).
 *  📍 Tracker: Übersicht (Seriennummer, Akku, Verbindung, Tracking, SteamVR-Rolle) + eigene Zuordnung als Nexus-Bezeichnung.
 *     In SteamVR wird bewusst NICHTS geschrieben (Rollen-Änderungen brauchen einen SteamVR-Neustart und können Bindungen
 *     anderer Apps verstellen) – die Bezeichnung lebt nur in VRC Nexus.
 * Gespeichert als JSON in der Tabelle settings (Schlüssel svr_areas, svr_area_backup, svr_ss_rules, svr_trk_labels).
 */
const { str, cut, UserError } = require('./util');

const MAX_PROFILES = 20, MAX_QUADS = 2000, MAX_RULES = 100, LIM = 200;   // LIM: Koordinaten im Roh-Tracking (m)
const WRLD = /^wrld_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// eigene Rollen-Bezeichnungen (nur in VRC Nexus)
const ROLES = [['', '– keine –'], ['waist', 'Hüfte'], ['chest', 'Brust'], ['left_foot', 'Linker Fuß'], ['right_foot', 'Rechter Fuß'], ['left_knee', 'Linkes Knie'], ['right_knee', 'Rechtes Knie'],
    ['left_elbow', 'Linker Ellbogen'], ['right_elbow', 'Rechter Ellbogen'], ['left_shoulder', 'Linke Schulter'], ['right_shoulder', 'Rechte Schulter'], ['head', 'Kopf'], ['camera', 'Kamera'], ['other', 'Sonstiges']];
// Rollen aus SteamVR (Einstellungen → Controller → Tracker verwalten) → Anzeige
const SVR_ROLES = { TrackerRole_Waist: 'Hüfte', TrackerRole_Chest: 'Brust', TrackerRole_LeftFoot: 'Linker Fuß', TrackerRole_RightFoot: 'Rechter Fuß', TrackerRole_LeftKnee: 'Linkes Knie',
    TrackerRole_RightKnee: 'Rechtes Knie', TrackerRole_LeftElbow: 'Linker Ellbogen', TrackerRole_RightElbow: 'Rechter Ellbogen', TrackerRole_LeftShoulder: 'Linke Schulter',
    TrackerRole_RightShoulder: 'Rechte Schulter', TrackerRole_Camera: 'Kamera', TrackerRole_Keyboard: 'Tastatur', TrackerRole_Handed: 'Hand', TrackerRole_LeftWrist: 'Linkes Handgelenk',
    TrackerRole_RightWrist: 'Rechtes Handgelenk', TrackerRole_LeftAnkle: 'Linker Knöchel', TrackerRole_RightAnkle: 'Rechter Knöchel', TrackerRole_None: '' };
const SS_DEF = { on: false, def: 'keep', rules: [] };   // def: 'keep' = unverändert, 'auto' = SteamVR-Automatik, Zahl = fester Standard

const fin = v => typeof v === 'number' && Number.isFinite(v);
const nums = (a, n) => Array.isArray(a) && (n === undefined || a.length === n) && a.every(fin);

/** 3×4-Pose prüfen: Zahlen, Drehteil orthonormal (Toleranz), Verschiebung in sinnvollen Grenzen */
function validPose(m) {
    if (!nums(m, 12)) return false;
    const r = [[m[0], m[1], m[2]], [m[4], m[5], m[6]], [m[8], m[9], m[10]]];
    for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
            const d = r[i][0] * r[j][0] + r[i][1] * r[j][1] + r[i][2] * r[j][2];
            if (Math.abs(d - (i === j ? 1 : 0)) > 0.02) return false;
        }
    }
    const det = r[0][0] * (r[1][1] * r[2][2] - r[1][2] * r[2][1]) - r[0][1] * (r[1][0] * r[2][2] - r[1][2] * r[2][0]) + r[0][2] * (r[1][0] * r[2][1] - r[1][1] * r[2][0]);
    if (Math.abs(det - 1) > 0.05) return false;   // keine Spiegelung
    return [m[3], m[7], m[11]].every(v => Math.abs(v) <= LIM);
}
/** Spielbereich-Daten prüfen und auf die erlaubten Felder kürzen – wirft bei Fehlern (nie halb gültige Daten schreiben) */
function validateArea(d) {
    if (!d || typeof d !== 'object') throw new UserError('Keine Spielbereich-Daten.');
    if (!validPose(d.std)) throw new UserError('Ungültiger Nullpunkt (stehend).');
    if (d.sit !== undefined && d.sit !== null && !validPose(d.sit)) throw new UserError('Ungültiger Nullpunkt (sitzend).');
    if (!nums(d.size, 2) || d.size.some(v => v < 0 || v > 100)) throw new UserError('Ungültige Spielbereich-Größe.');
    const b = d.bounds === undefined || d.bounds === null ? [] : d.bounds;
    if (!nums(b) || b.length % 12 !== 0 || b.length > MAX_QUADS * 12 || b.some(v => Math.abs(v) > LIM)) throw new UserError('Ungültige Begrenzung (Chaperone).');
    return { std: d.std.slice(), sit: d.sit ? d.sit.slice() : null, size: d.size.slice(), bounds: b.slice() };
}
/** Befehl an den Helfer (NexusOverlay.exe) */
function areaCommand(data, id) {
    const a = validateArea(data);
    const c = { cmd: 'area_set', id: str(id), std: a.std, size: a.size, bounds: a.bounds };
    if (a.sit) c.sit = a.sit;
    return c;
}
/** Antwort des Helfers (ev "area") → Daten */
function parseArea(ev) {
    if (!ev || !ev.ok) throw new UserError(ev && ev.msg ? str(ev.msg) : 'Spielbereich konnte nicht gelesen werden.');
    return validateArea({ std: ev.std, sit: Array.isArray(ev.sit) && ev.sit.length === 12 ? ev.sit : null, size: ev.size, bounds: ev.bounds });
}
const cleanName = n => { const s = cut(str(n).replace(/[\r\n\t]+/g, ' ').trim(), 60); if (!s) throw new UserError('Bitte einen Namen eingeben.'); return s; };

/** Supersampling-Wert prüfen: 0 = automatisch, sonst 0,2…5,0 */
function ssValue(v) {
    if (v === 'auto' || v === 0 || v === '0') return 0;
    const n = Number(v);
    if (!(n > 0) || !Number.isFinite(n)) throw new UserError('Ungültiger Wert für die Render-Auflösung.');
    return Math.round(Math.max(0.2, Math.min(5, n)) * 100) / 100;
}
function cleanRules(c) {
    const o = Object.assign({}, SS_DEF, c || {});
    const def = o.def === 'keep' || o.def === 'auto' ? o.def : (() => { try { return ssValue(o.def) || 'auto'; } catch (e) { return 'keep'; } })();
    const seen = new Set(), rules = [];
    for (const r of Array.isArray(o.rules) ? o.rules : []) {
        const w = str(r && r.world).trim().toLowerCase();
        if (!WRLD.test(w) || seen.has(w)) continue;
        let v; try { v = ssValue(r.value); } catch (e) { continue; }
        seen.add(w); rules.push({ world: w, name: cut(str(r.name).trim(), 80), value: v });
        if (rules.length >= MAX_RULES) break;
    }
    return { on: !!o.on, def, rules };
}
/** Welt → Wert: Regel, sonst Standard; null = nichts ändern */
function ssForWorld(cfg, worldId) {
    const w = str(worldId).toLowerCase(), r = (cfg.rules || []).find(x => x.world === w);
    if (r) return { value: r.value, rule: true };
    if (cfg.def === 'keep' || cfg.def === undefined) return null;
    return { value: cfg.def === 'auto' ? 0 : Number(cfg.def) || 0, rule: false };
}

/** Tracking-Zustand (vom Helfer: ok, range, calib, init, rot, none) */
const trkOk = d => !!d && d.on && (d.trk === undefined || d.trk === 'ok');
/** Tracker-Liste mit Bezeichnungen und Gesamtzustand */
function trackers(devices, labels) {
    const list = ((devices && devices.list) || []).filter(d => d.cls === 'tracker').map(d => {
        const key = str(d.serial) || 'i' + d.i;
        return { i: d.i, serial: str(d.serial), model: str(d.model), maker: str(d.maker), on: !!d.on, bat: Number.isFinite(Number(d.bat)) ? Number(d.bat) : -1, chg: !!d.chg,
            trk: d.on ? str(d.trk || 'ok') : 'none', svr_role: str(d.trole), svr_label: SVR_ROLES[str(d.trole)] || '', type: str(d.type), label: str((labels || {})[key]), key };
    });
    return { list, all_ok: list.length > 0 && list.every(trkOk), lost: list.filter(d => !trkOk(d)).length };
}
function cleanLabels(l) {
    const out = {}, ok = new Set(ROLES.map(r => r[0]));
    for (const [k, v] of Object.entries(l || {})) if (/^[\w.:-]{1,64}$/.test(k) && ok.has(str(v)) && v) out[k] = str(v);
    return out;
}
const roleName = k => (ROLES.find(r => r[0] === k) || ['', ''])[1];

/** 🔋 kurze Akku-Zeile fürs HUD: Controller und Tracker, schwache zuerst */
function hudBatteries(devices, labels, warn) {
    const w = Math.max(5, Math.min(60, Number(warn) || 20));
    let t = 0;
    return ((devices && devices.list) || []).filter(d => (d.cls === 'controller' || d.cls === 'tracker') && d.on && Number(d.bat) >= 0).map(d => {
        const lab = d.cls === 'controller' ? (d.role === 'left' ? 'L' : d.role === 'right' ? 'R' : '\uE05C') : (roleName((labels || {})[str(d.serial) || 'i' + d.i]) || SVR_ROLES[str(d.trole)] || 'T' + (++t));
        return { icon: d.cls === 'controller' ? '\uE05C' : '\uE04E', label: lab, bat: Number(d.bat), chg: !!d.chg, low: !d.chg && Number(d.bat) <= w };
    }).sort((a, b) => (b.low - a.low) || a.bat - b.bat).slice(0, 10);
}

class VrTools {
    constructor(app) { this.app = app; this.last = null; }
    host() { const h = this.app.tools && this.app.tools.host; return h && h.vrTools ? h : null; }
    get(k, d) { try { const v = JSON.parse(this.app.db.setting(k, '')); return v === null || v === undefined ? d : v; } catch (e) { return d; } }
    put(k, v) { this.app.db.setSetting(k, v === null ? '' : JSON.stringify(v)); }
    profiles() { const p = this.get('svr_areas', []); return Array.isArray(p) ? p : []; }
    ssCfg() { return cleanRules(this.get('svr_ss_rules', SS_DEF)); }
    labels() { return cleanLabels(this.get('svr_trk_labels', {})); }
    async call(op, input) {
        const h = this.host();
        if (!h) throw new UserError('SteamVR-Werkzeuge gibt es nur in der Windows-App.');
        try { return await h.vrTools(op, input || {}); } catch (e) { throw new UserError(e.message); }
    }
    devices() { const h = this.host(); if (!h) return null; try { const s = h.vrTools('state', {}); return s && s.devices; } catch (e) { return null; } }

    /** Weltwechsel → Render-Auflösung nach Regel */
    onGameEvent(e) {
        if (!e || e.kind !== 'world_join') return;
        const c = this.ssCfg();
        if (!c.on) return;
        const r = ssForWorld(c, e.world_id);
        if (!r) { this.last = { world: str(e.world_name), value: null, at: Date.now() }; return; }
        const h = this.host();
        this.last = { world: str(e.world_name), value: r.value, rule: r.rule, at: Date.now(), msg: '' };
        if (!h) return;
        try { h.vrTools('ss', { value: r.value ? r.value : 'auto' }); } catch (err) { this.last.msg = err.message; }
    }

    profileList() { return this.profiles().map(p => ({ id: p.id, name: p.name, at: p.at, size: p.data && p.data.size, quads: p.data && p.data.bounds ? p.data.bounds.length / 12 : 0 })); }
    state() {
        const b = this.get('svr_area_backup', null), g = this.app.game && this.app.game.state;
        return { profiles: this.profileList(), backup: b && b.data ? { at: b.at, name: str(b.name) } : null, ss: this.ssCfg(), ss_last: this.last,
            world: g && g.worldId ? { id: g.worldId, name: g.worldName } : null, trackers: trackers(this.devices(), this.labels()), roles: ROLES };
    }
    async action(act, input) {
        input = input || {};
        switch (act) {
            case 'svr_x_state': return this.state();
            // ---------- 📐 Spielbereich-Profile ----------
            case 'svr_area_save': {
                const name = cleanName(input.name), list = this.profiles();
                if (list.length >= MAX_PROFILES) throw new UserError('Höchstens ' + MAX_PROFILES + ' Profile.');
                const data = parseArea(await this.call('area_get'));
                list.push({ id: 'a' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36), name, at: Date.now(), data });
                this.put('svr_areas', list);
                return Object.assign(this.state(), { msg: 'Spielbereich „' + name + '“ gespeichert.' });
            }
            case 'svr_area_rename': {
                const list = this.profiles(), p = list.find(x => x.id === str(input.id));
                if (!p) throw new UserError('Profil nicht gefunden.');
                p.name = cleanName(input.name); this.put('svr_areas', list);
                return Object.assign(this.state(), { msg: 'Umbenannt.' });
            }
            case 'svr_area_delete': {
                const list = this.profiles(), n = list.filter(x => x.id !== str(input.id));
                if (n.length === list.length) throw new UserError('Profil nicht gefunden.');
                this.put('svr_areas', n);
                return Object.assign(this.state(), { msg: 'Gelöscht.' });
            }
            case 'svr_area_apply': {
                const p = this.profiles().find(x => x.id === str(input.id));
                if (!p) throw new UserError('Profil nicht gefunden.');
                const cmd = areaCommand(p.data);   // erst prüfen, dann sichern, dann schreiben
                const cur = parseArea(await this.call('area_get'));
                this.put('svr_area_backup', { at: Date.now(), name: p.name, data: cur });
                const r = await this.call('area_set', { data: p.data });
                if (!r || !r.ok) throw new UserError('Nicht übernommen: ' + str(r && r.msg) + ' – der bisherige Spielbereich bleibt.');
                return Object.assign(this.state(), { msg: 'Spielbereich „' + p.name + '“ angewendet.', cmd_quads: cmd.bounds.length / 12 });
            }
            case 'svr_area_undo': {
                const b = this.get('svr_area_backup', null);
                if (!b || !b.data) throw new UserError('Keine Sicherung vorhanden.');
                validateArea(b.data);
                const r = await this.call('area_set', { data: b.data });
                if (!r || !r.ok) throw new UserError('Wiederherstellen fehlgeschlagen: ' + str(r && r.msg));
                this.put('svr_area_backup', null);
                return Object.assign(this.state(), { msg: 'Vorheriger Spielbereich wiederhergestellt.' });
            }
            // ---------- 🖥 Render-Auflösung je Welt ----------
            case 'svr_ss_cfg': {
                const c = this.ssCfg();
                if (input.on !== undefined) c.on = input.on === true || input.on === '1';
                if (input.def !== undefined) c.def = str(input.def) === 'keep' || str(input.def) === 'auto' ? str(input.def) : ssValue(input.def) || 'auto';
                this.put('svr_ss_rules', cleanRules(c));
                return Object.assign(this.state(), { msg: 'Gespeichert.' });
            }
            case 'svr_ss_rule': {   // anlegen/ändern (Welt-ID oder aktuelle Welt)
                const c = this.ssCfg(), g = this.app.game && this.app.game.state;
                let w = str(input.world).trim().toLowerCase(), name = str(input.name);
                if (input.current === '1' || input.current === true) { if (!g || !g.worldId) throw new UserError('Gerade in keiner Welt (VRChat-Log).'); w = g.worldId.toLowerCase(); name = g.worldName; }
                const m = /wrld_[0-9a-f-]{36}/i.exec(w); w = m ? m[0].toLowerCase() : '';
                if (!WRLD.test(w)) throw new UserError('Ungültige Welt-ID (wrld_…).');
                const v = ssValue(input.value === undefined || input.value === '' ? 1 : input.value), old = c.rules.find(x => x.world === w);
                if (old) { old.value = v; if (name) old.name = cut(name, 80); } else { if (c.rules.length >= MAX_RULES) throw new UserError('Höchstens ' + MAX_RULES + ' Regeln.'); c.rules.push({ world: w, name: cut(name, 80), value: v }); }
                this.put('svr_ss_rules', cleanRules(c));
                return Object.assign(this.state(), { msg: 'Regel gespeichert.' });
            }
            case 'svr_ss_rule_del': {
                const c = this.ssCfg(), w = str(input.world).toLowerCase();
                c.rules = c.rules.filter(x => x.world !== w);
                this.put('svr_ss_rules', c);
                return Object.assign(this.state(), { msg: 'Regel entfernt.' });
            }
            // ---------- 📍 Tracker ----------
            case 'svr_trk_label': {
                const k = str(input.key), v = str(input.role), l = this.labels();
                if (!/^[\w.:-]{1,64}$/.test(k)) throw new UserError('Ungültiger Tracker.');
                if (!ROLES.some(r => r[0] === v)) throw new UserError('Unbekannte Rolle.');
                if (v) l[k] = v; else delete l[k];
                this.put('svr_trk_labels', cleanLabels(l));
                return Object.assign(this.state(), { msg: 'Zuordnung gespeichert.' });
            }
            case 'svr_find': { const r = await this.call('find', { index: input.index, ms: input.ms }); return Object.assign(this.state(), { msg: r && r.msg }); }
        }
        // bisherige Befehle (state, refresh, haptic, ss) direkt an den Helfer
        const h = this.host();
        if (!h) { if (act === 'svr_state') return { running: false, status: 'nur in der Windows-App', devices: null }; throw new UserError('SteamVR-Werkzeuge gibt es nur in der Windows-App.'); }
        try { return await h.vrTools(act.slice(4), input); } catch (e) { throw new UserError(e.message); }
    }
}

module.exports = { VrTools, validateArea, validPose, areaCommand, parseArea, ssValue, cleanRules, ssForWorld, trackers, cleanLabels, hudBatteries, ROLES, SVR_ROLES };
