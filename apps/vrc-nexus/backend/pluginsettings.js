'use strict';
/*
 * 9.4 Plugins 2.0: Einstellungs-Seite eines Plugins – nur als Beschreibung (Schema) in plugin.json.
 * Die App zeichnet die Seite selbst (kein Plugin-HTML), prüft jede Eingabe gegen das Schema und speichert die Werte
 * je Plugin (Datenordner, settings.json). Beim Lesen wird erneut geprüft: ungültige oder fremde Werte fallen auf den
 * Standard zurück, sodass auch eine veränderte Datei nie etwas Unerwartetes ans Plugin gibt.
 *
 * Feldtypen: toggle, number, text, select, color, list. Eigenes Format für GhostNode Labs.
 */
const { str, cut, UserError } = require('./util');

const TYPES = new Set(['toggle', 'number', 'text', 'select', 'color', 'list']);
const FIELD_ID = /^[a-z][a-z0-9_]{0,31}$/;
const COLOR = /^#[0-9a-f]{6}$/;
const MAX_FIELDS = 40;

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const bad = (f, why) => new UserError('plugin.json "settings"' + (f ? ' „' + f + '“' : '') + ': ' + why);

/** Schema aus plugin.json prüfen → bereinigtes Schema (wirft bei Fehlern, damit Autor:innen es sofort merken) */
function cleanSchema(raw) {
    if (raw === undefined || raw === null) return [];
    if (!Array.isArray(raw)) throw bad('', 'muss eine Liste sein.');
    if (raw.length > MAX_FIELDS) throw bad('', 'höchstens ' + MAX_FIELDS + ' Felder.');
    const seen = new Set();
    return raw.map((x, i) => {
        if (!x || typeof x !== 'object' || Array.isArray(x)) throw bad('#' + (i + 1), 'Feld muss ein Objekt sein.');
        const id = str(x.id);
        if (!FIELD_ID.test(id)) throw bad(id || '#' + (i + 1), 'ungültige "id" (a–z, 0–9, _; beginnt mit Buchstabe, höchstens 32 Zeichen).');
        if (seen.has(id)) throw bad(id, 'doppelte "id".');
        seen.add(id);
        const type = str(x.type);
        if (!TYPES.has(type)) throw bad(id, 'unbekannter Typ „' + cut(type, 20) + '“ (erlaubt: ' + [...TYPES].join(', ') + ').');
        const f = { id, type, label: cut(str(x.label).trim(), 80) || id };
        if (x.help !== undefined) f.help = cut(str(x.help).trim(), 300);
        switch (type) {
            case 'toggle':
                f.default = x.default === true;
                break;
            case 'number': {
                const min = x.min === undefined ? null : num(x.min), max = x.max === undefined ? null : num(x.max), step = x.step === undefined ? null : num(x.step);
                if ((x.min !== undefined && min === null) || (x.max !== undefined && max === null)) throw bad(id, '"min"/"max" müssen Zahlen sein.');
                if (min !== null && max !== null && min > max) throw bad(id, '"min" ist größer als "max".');
                if (x.step !== undefined && !(step > 0)) throw bad(id, '"step" muss größer als 0 sein.');
                if (min !== null) f.min = min;
                if (max !== null) f.max = max;
                if (step !== null) f.step = step;
                const d = x.default === undefined ? (min !== null ? min : 0) : num(x.default);
                if (d === null) throw bad(id, '"default" muss eine Zahl sein.');
                f.default = d;
                checkValue(f, d);   // Standard muss selbst gültig sein
                break;
            }
            case 'text': {
                const ml = x.maxLength === undefined ? 200 : num(x.maxLength);
                if (!(Number.isInteger(ml) && ml >= 1 && ml <= 2000)) throw bad(id, '"maxLength" 1–2000.');
                f.maxLength = ml;
                if (x.multiline) f.multiline = true;
                if (x.placeholder !== undefined) f.placeholder = cut(str(x.placeholder), 100);
                f.default = x.default === undefined ? '' : str(x.default);
                checkValue(f, f.default);
                break;
            }
            case 'select': {
                if (!Array.isArray(x.options) || !x.options.length || x.options.length > 50) throw bad(id, '"options" braucht 1–50 Einträge.');
                f.options = x.options.map(o => {
                    const pair = Array.isArray(o) ? [str(o[0]), str(o[1] === undefined ? o[0] : o[1])] : o && typeof o === 'object' ? [str(o.value), str(o.label === undefined ? o.value : o.label)] : [str(o), str(o)];
                    if (!pair[0] || pair[0].length > 100) throw bad(id, 'jede Option braucht einen Wert (höchstens 100 Zeichen).');
                    return [pair[0], cut(pair[1], 100)];
                });
                if (new Set(f.options.map(o => o[0])).size !== f.options.length) throw bad(id, 'doppelte Optionen.');
                f.default = x.default === undefined ? f.options[0][0] : str(x.default);
                checkValue(f, f.default);
                break;
            }
            case 'color':
                f.default = x.default === undefined ? '#00e5ff' : str(x.default).toLowerCase();
                checkValue(f, f.default);
                break;
            case 'list': {
                const mi = x.maxItems === undefined ? 20 : num(x.maxItems), ml = x.maxLength === undefined ? 100 : num(x.maxLength);
                if (!(Number.isInteger(mi) && mi >= 1 && mi <= 100)) throw bad(id, '"maxItems" 1–100.');
                if (!(Number.isInteger(ml) && ml >= 1 && ml <= 200)) throw bad(id, '"maxLength" 1–200.');
                f.maxItems = mi; f.maxLength = ml;
                f.default = x.default === undefined ? [] : x.default;
                checkValue(f, f.default);
                break;
            }
        }
        return f;
    });
}

/** Einen Wert gegen ein Feld prüfen → bereinigter Wert; wirft UserError mit verständlichem Text */
function checkValue(f, v) {
    const no = why => new UserError('„' + f.label + '“: ' + why);
    switch (f.type) {
        case 'toggle':
            if (v === true || v === '1' || v === 'true' || v === 'on') return true;
            if (v === false || v === '' || v === '0' || v === 'false' || v === 'off' || v === undefined || v === null) return false;
            throw no('an oder aus erwartet.');
        case 'number': {
            const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
            if (!Number.isFinite(n)) throw no('Zahl erwartet.');
            if (f.min !== undefined && n < f.min) throw no('mindestens ' + f.min + '.');
            if (f.max !== undefined && n > f.max) throw no('höchstens ' + f.max + '.');
            if (f.step !== undefined) {
                const base = f.min !== undefined ? f.min : 0, k = (n - base) / f.step;
                if (Math.abs(k - Math.round(k)) > 1e-9) throw no('in Schritten von ' + f.step + '.');
            }
            return n;
        }
        case 'text': {
            if (typeof v !== 'string' && typeof v !== 'number') throw no('Text erwartet.');
            let s = String(v).replace(/\r\n?/g, '\n');
            if (!f.multiline) s = s.replace(/\n/g, ' ');
            if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s)) throw no('enthält Steuerzeichen.');
            if (s.length > f.maxLength) throw no('höchstens ' + f.maxLength + ' Zeichen.');
            return s;
        }
        case 'select': {
            const s = str(v);
            if (!f.options.some(o => o[0] === s)) throw no('keine erlaubte Auswahl.');
            return s;
        }
        case 'color': {
            const s = str(v).toLowerCase();
            if (!COLOR.test(s)) throw no('Farbe im Format #rrggbb erwartet.');
            return s;
        }
        case 'list': {
            let a = v;
            if (typeof a === 'string') a = a.split('\n');
            if (!Array.isArray(a)) throw no('Liste erwartet.');
            a = a.map(x => (typeof x === 'string' || typeof x === 'number' ? String(x).trim() : null));
            if (a.some(x => x === null)) throw no('nur Text-Einträge.');
            a = a.filter(Boolean);
            if (a.length > f.maxItems) throw no('höchstens ' + f.maxItems + ' Einträge.');
            if (a.some(x => x.length > f.maxLength || /[\u0000-\u001f\u007f]/.test(x))) throw no('Eintrag zu lang (höchstens ' + f.maxLength + ' Zeichen) oder mit Steuerzeichen.');
            return a;
        }
        default: throw no('unbekannter Typ.');
    }
}

function defaults(schema) { const o = {}; for (const f of schema || []) o[f.id] = Array.isArray(f.default) ? f.default.slice() : f.default; return o; }

/** Eingaben aus der Oberfläche prüfen. Fehlende Felder behalten den bisherigen Wert. → { values, errors } */
function validate(schema, input, prev) {
    const out = Object.assign(defaults(schema), sanitize(schema, prev)), errors = {};
    const src = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
    for (const f of schema || []) {
        if (!Object.prototype.hasOwnProperty.call(src, f.id)) continue;
        try { out[f.id] = checkValue(f, src[f.id]); } catch (e) { errors[f.id] = e.message; }
    }
    return { values: out, errors };
}

/** gespeicherte Werte gegen das (evtl. neue) Schema: nur bekannte Felder, ungültig → Standard */
function sanitize(schema, stored) {
    const out = defaults(schema), src = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
    for (const f of schema || []) {
        if (!Object.prototype.hasOwnProperty.call(src, f.id)) continue;
        try { out[f.id] = checkValue(f, src[f.id]); } catch (e) { /* Standard bleibt */ }
    }
    return out;
}

module.exports = { cleanSchema, checkValue, validate, sanitize, defaults, TYPES };
