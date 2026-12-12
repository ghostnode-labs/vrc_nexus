'use strict';
/*
 * 🚀 VR-Bewegung – Belegung in der App ändern (eigene Umsetzung).
 * Die Belegung je Controllertyp steht als kurzer JSON-Text in `vr.bind_<ctrl>` (leer = Standard der App):
 *   {"fly_left":["left","a","click"], "snap_left":["right","b","double"], …}   (nicht genannte Aktionen = nicht belegt)
 * Hier: strenge Prüfung (nur bekannte Aktionen, nur Eingaben aus der Positivliste je Controllertyp, nur erlaubte Auslöser, begrenzte Größe),
 * Erzeugen der SteamVR-Eingabedateien (`actions.json` + `bindings_<ctrl>.json`) im Datenordner der App – atomar geschrieben – und
 * Lesen der mitgelieferten Standard-Belegung. Es wird nie etwas ungeprüft in eine Datei geschrieben.
 * Dateiformat: aus der öffentlichen OpenVR-Dokumentation (Input / Action Manifest, Binding Files) nur als Orientierung gelesen; die Umsetzung ist eigen.
 */
const fs = require('fs');
const path = require('path');
const { UserError } = require('./util');

/** Alle Aktionen von /actions/nexus in Anzeige-Reihenfolge: [Name, Beschreibung, Gruppe] */
const ACTIONS = [
    ['toggle', 'Overlay ein/aus', 'general'],
    ['handmenu', 'Handmenü öffnen', 'general'],
    ['fly_left', 'Space Flight (links greifen)', 'fly'],
    ['fly_right', 'Space Flight (rechts greifen)', 'fly'],
    ['space_reset', 'Spielbereich zurücksetzen', 'fly'],
    ['gravity', 'Gravitation an/aus', 'fly'],
    ['height_up', 'Boden heben', 'fly'],
    ['height_down', 'Boden senken', 'fly'],
    ['boost', 'Flug-Boost (halten)', 'fly'],
    ['turn_left', 'Space Turn (links)', 'turn'],
    ['turn_right', 'Space Turn (rechts)', 'turn'],
    ['snap_left', 'Sofortdrehung links', 'turn'],
    ['snap_right', 'Sofortdrehung rechts', 'turn'],
    ['walk_left', 'Space Walk (links)', 'walk'],
    ['walk_right', 'Space Walk (rechts)', 'walk'],
    ['move_pause', 'Bewegung pausieren/fortsetzen', 'general'],
    ['mark_save', 'Position merken', 'general'],
    ['mark_go', 'Zur gemerkten Position', 'general'],
];
const ACTION_IDS = new Set(ACTIONS.map(a => a[0]));
const ACTION_PREFIX = '/actions/nexus/in/';
const SET = '/actions/nexus';

/** Eingabe-Arten (Modus in der Binding-Datei) → erlaubte Auslöser (Slots). Nur Tasten haben Doppel-/Lang-/Halten-Auslöser, die anderen nur „Klick“. */
const SLOTS = { button: ['click', 'double', 'held', 'long'], joystick: ['click'], trackpad: ['click'], trigger: ['click'] };
const SLOT_LABEL = { click: 'Klick', double: 'Doppelklick', held: 'Halten', long: 'Lang' };
const BOTH = ['left', 'right'];
/** Positivliste je Controllertyp: Eingabe → { Modus, Hände, Name }. Nur was hier steht, darf in eine Belegung. System-/Menü-Taste von SteamVR ist nie dabei. */
const INPUTS = {
    knuckles: {
        a: { mode: 'button', hands: BOTH, name: 'A' }, b: { mode: 'button', hands: BOTH, name: 'B' },
        thumbstick: { mode: 'joystick', hands: BOTH, name: 'Stick' }, trackpad: { mode: 'trackpad', hands: BOTH, name: 'Trackpad' },
        trigger: { mode: 'trigger', hands: BOTH, name: 'Trigger' },
    },
    oculus_touch: {
        x: { mode: 'button', hands: ['left'], name: 'X' }, y: { mode: 'button', hands: ['left'], name: 'Y' },
        a: { mode: 'button', hands: ['right'], name: 'A' }, b: { mode: 'button', hands: ['right'], name: 'B' },
        joystick: { mode: 'joystick', hands: BOTH, name: 'Stick' }, trigger: { mode: 'trigger', hands: BOTH, name: 'Trigger' },
        grip: { mode: 'button', hands: BOTH, name: 'Grip' },
    },
    vive_controller: {
        grip: { mode: 'button', hands: BOTH, name: 'Grip' }, application_menu: { mode: 'button', hands: BOTH, name: 'Menü' },
        trackpad: { mode: 'trackpad', hands: BOTH, name: 'Trackpad' }, trigger: { mode: 'trigger', hands: BOTH, name: 'Trigger' },
    },
    holographic_controller: {
        grip: { mode: 'button', hands: BOTH, name: 'Grip' }, application_menu: { mode: 'button', hands: BOTH, name: 'Menü' },
        joystick: { mode: 'joystick', hands: BOTH, name: 'Stick' }, trackpad: { mode: 'trackpad', hands: BOTH, name: 'Trackpad' },
        trigger: { mode: 'trigger', hands: BOTH, name: 'Trigger' },
    },
};
const CTRLS = Object.keys(INPUTS);
const MAX_JSON = 3500;   // die Einstellung ist ein „textarea“-Feld (4000 Zeichen) – nie abschneiden lassen
const BIND_KEY = /^vr\.bind_(knuckles|oculus_touch|vive_controller|holographic_controller)$/;

const actionOf = n => ACTIONS.find(a => a[0] === n);

/**
 * Belegung prüfen. raw = JSON-Text oder Objekt; leer/undefined → '' (Standard der App). Wirft UserError bei allem Unzulässigen.
 * Rückgabe: { map: { Aktion: [Hand, Eingabe, Auslöser] }, json: Kurzform in fester Reihenfolge }.
 */
function clean(ctrl, raw) {
    if (!CTRLS.includes(ctrl)) throw new UserError('Unbekannter Controllertyp.');
    if (raw === undefined || raw === null || raw === '') return { map: null, json: '' };
    let o = raw;
    if (typeof raw === 'string') {
        if (raw.length > MAX_JSON) throw new UserError('Belegung zu groß.');
        try { o = JSON.parse(raw); } catch (e) { throw new UserError('Belegung ist kein gültiges JSON.'); }
    }
    if (!o || typeof o !== 'object' || Array.isArray(o)) throw new UserError('Belegung hat ein ungültiges Format.');
    const keys = Object.keys(o);
    if (keys.length > ACTIONS.length) throw new UserError('Zu viele Einträge in der Belegung.');
    const map = {}, used = new Map();
    for (const a of ACTIONS) {
        if (!(a[0] in o)) continue;
        const v = o[a[0]];
        if (v === null || v === false) continue;   // „nicht belegt“
        if (!Array.isArray(v) || v.length !== 3 || v.some(x => typeof x !== 'string')) throw new UserError('Eintrag „' + a[0] + '“ hat ein ungültiges Format.');
        const [hand, input, slot] = v, def = Object.prototype.hasOwnProperty.call(INPUTS[ctrl], input) ? INPUTS[ctrl][input] : null;
        if (!BOTH.includes(hand)) throw new UserError('Hand bei „' + a[0] + '“ ungültig.');
        if (!def) throw new UserError('Die Eingabe „' + input.slice(0, 30) + '“ gibt es bei diesem Controller nicht (oder sie ist nicht erlaubt).');
        if (!def.hands.includes(hand)) throw new UserError('Die Taste „' + def.name + '“ gibt es an der ' + (hand === 'left' ? 'linken' : 'rechten') + ' Hand nicht.');
        if (!SLOTS[def.mode].includes(slot)) throw new UserError('Auslöser „' + slot.slice(0, 20) + '“ ist bei „' + def.name + '“ nicht möglich.');
        const key = hand + '/' + input + '/' + slot;
        if (used.has(key)) throw new UserError('Doppelt belegt: „' + (actionOf(used.get(key))[1]) + '“ und „' + a[1] + '“ liegen auf derselben Taste und demselben Auslöser.');
        used.set(key, a[0]);
        map[a[0]] = [hand, input, slot];
    }
    for (const k of keys) if (!ACTION_IDS.has(k)) throw new UserError('Unbekannte Aktion „' + k.slice(0, 30) + '“.');
    return { map, json: JSON.stringify(map) };
}

/** Doppelt belegte Tasten (nur Hinweis für die Oberfläche): [[Aktion, Aktion, "left/a/click"], …] */
function conflicts(map) {
    const seen = new Map(), out = [];
    for (const a of ACTIONS) {
        const v = map && map[a[0]]; if (!v) continue;
        const k = v.join('/');
        if (seen.has(k)) out.push([seen.get(k), a[0], k]); else seen.set(k, a[0]);
    }
    return out;
}

/** SteamVR-Binding-Datei aus einer geprüften Belegung (Format wie die mitgelieferten Dateien: Quellen nach Pfad gruppiert) */
function buildBinding(ctrl, map) {
    const bySrc = new Map();
    for (const a of ACTIONS) {
        const v = map && map[a[0]]; if (!v) continue;
        const [hand, input, slot] = v, def = INPUTS[ctrl][input];
        const p = '/user/hand/' + hand + '/input/' + input;
        if (!bySrc.has(p)) bySrc.set(p, { path: p, mode: def.mode, inputs: {} });
        bySrc.get(p).inputs[slot] = { output: ACTION_PREFIX + a[0] };
    }
    return { controller_type: ctrl, description: 'VRC Nexus – eigene Belegung (in der App erzeugt)', name: 'VRC Nexus', bindings: { [SET]: { sources: [...bySrc.values()] } } };
}

/** Eine Binding-Datei lesen → { Aktion: [Hand, Eingabe, Auslöser] } (nur die erste Belegung je Aktion; Eingabe „thumbstick/joystick“ bleibt wie in der Datei) */
function parseBinding(json) {
    const out = {};
    const srcs = (((json || {}).bindings || {})[SET] || {}).sources || [];
    for (const s of srcs) {
        const m = /^\/user\/hand\/(left|right)\/input\/([a-z_]+)$/.exec(String((s && s.path) || ''));
        if (!m) continue;
        for (const [slot, v] of Object.entries((s && s.inputs) || {})) {
            const o = v && typeof v.output === 'string' && v.output.startsWith(ACTION_PREFIX) ? v.output.slice(ACTION_PREFIX.length) : '';
            if (ACTION_IDS.has(o) && !out[o]) out[o] = [m[1], m[2], slot];
        }
    }
    return out;
}

const readJson = f => JSON.parse(fs.readFileSync(f, 'utf8'));
function writeAtomic(file, text) {
    const tmp = file + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, file);
}

/** Mitgelieferte Standard-Belegung je Controllertyp aus den Dateien von srcDir (…/overlay/input) */
function defaults(srcDir) {
    const out = {};
    for (const c of CTRLS) { try { out[c] = parseBinding(readJson(path.join(srcDir, 'bindings_' + c + '.json'))); } catch (e) { out[c] = {}; } }
    return out;
}

/**
 * SteamVR-Eingabedateien im Datenordner erzeugen: <userData>/steamvr-input/actions.json (Kopie des Originals) + bindings_<ctrl>.json
 * (erzeugt, wenn der Nutzer eine eigene Belegung hat, sonst Kopie des Originals). Eigene Belegungen werden vor dem Schreiben nochmals geprüft;
 * ist eine ungültig, gilt für diesen Controller die Standard-Datei. Rückgabe: { path, custom: [Controllertypen], skipped: [Controllertypen] }
 */
function writeManifest(userData, srcDir, settings) {
    if (!userData || !srcDir) throw new UserError('Datenordner unbekannt.');
    const man = readJson(path.join(srcDir, 'actions.json'));
    if (!man || !Array.isArray(man.default_bindings) || !Array.isArray(man.actions)) throw new UserError('actions.json der App ist beschädigt.');
    const dir = path.join(userData, 'steamvr-input');
    fs.mkdirSync(dir, { recursive: true });
    const custom = [], skipped = [], entries = [];
    for (const e of man.default_bindings) {
        const ctrl = e && e.controller_type, url = e && e.binding_url;
        if (!CTRLS.includes(ctrl) || url !== 'bindings_' + ctrl + '.json') continue;   // nur die vier bekannten Dateien, nie fremde Pfade
        let text = null;
        const raw = settings && settings['vr.bind_' + ctrl];
        if (raw) {
            try { const r = clean(ctrl, raw); if (r.map) { text = JSON.stringify(buildBinding(ctrl, r.map), null, 2) + '\n'; custom.push(ctrl); } }
            catch (x) { skipped.push(ctrl); }
        }
        if (text === null) text = fs.readFileSync(path.join(srcDir, url), 'utf8');
        writeAtomic(path.join(dir, url), text);
        entries.push({ controller_type: ctrl, binding_url: url });
    }
    man.default_bindings = entries;
    const file = path.join(dir, 'actions.json');
    writeAtomic(file, JSON.stringify(man, null, 2) + '\n');
    return { path: file, custom, skipped };
}

/** Pfad, den der Helfer annehmen würde (Spiegel der Prüfung in Program.cs): absolute Datei „actions.json“ */
const manifestOk = p => typeof p === 'string' && p.length < 400 && path.isAbsolute(p) && path.basename(p) === 'actions.json' && !/[\0\r\n"]/.test(p);

/** Oberflächen-Daten: Aktionen, Positivliste je Controller (ohne Funktionen), mitgelieferte Standard-Belegung (defs, siehe defaults()) und eigene Belegung */
function describe(defs, settings) {
    const inputs = {};
    for (const c of CTRLS) inputs[c] = Object.entries(INPUTS[c]).map(([id, d]) => ({ id, name: d.name, mode: d.mode, hands: d.hands, slots: SLOTS[d.mode] }));
    const mine = {};
    for (const c of CTRLS) { try { mine[c] = clean(c, settings && settings['vr.bind_' + c]).map; } catch (e) { mine[c] = null; } }
    return { actions: ACTIONS.map(([id, label, group]) => ({ id, label, group })), inputs, slotLabel: SLOT_LABEL, defaults: defs || {}, mine };
}

module.exports = { ACTIONS, INPUTS, SLOTS, CTRLS, BIND_KEY, MAX_JSON, clean, conflicts, buildBinding, parseBinding, writeManifest, defaults, manifestOk, describe };
