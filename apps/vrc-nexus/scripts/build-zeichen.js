#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Erzeugt die eigenen Bedien-Zeichen der App aus scripts/zeichen/motive.js:
 *   renderer/css/gn-zeichen.ttf   Schrift mit den Zeichen in der „Private Use Area“ (U+E000…), Zustände farbig (COLR/CPAL)
 *   renderer/css/gn-zeichen.css   @font-face
 *   renderer/js/gn-zeichen.js     Laufzeit der Oberfläche (Klartext für Titel/Benachrichtigungen, Namen für Screenreader)
 *   backend/zeichen.js            dasselbe für den Hauptprozess (alles, was die App verlässt, bleibt reiner Text)
 *   node scripts/build-zeichen.js          schreiben
 *   node scripts/build-zeichen.js --check  prüfen, ob die Dateien zum Generator passen
 * Die Schrift wird selbst geschrieben (TrueType-Tabellen nach der OpenType-Beschreibung, keine fremde Bibliothek).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { UI, DOTS, MAP, HAUPT } = require('./zeichen/motive');
const { pathData, contours } = require('./zeichen/pfad');

const root = path.join(__dirname, '..');
const UNIT = 1050, BASE = -160, ADV = 1070, PAD = 10;   // wie .gn-ui im Web: 1,05em, 0,16em unter der Grundlinie
const code = {};
UI.forEach(([n], i) => { code[n] = 0xE000 + i; });
const dots = Object.entries(DOTS).map(([emoji, [name, form, farbe, wort]], i) => ({ emoji, name, form, farbe, wort, cp: 0xE100 + i }));

// ---------- Glyphen ----------
/** eine Motiv-Zeichenkette → Konturen in Schrift-Einheiten, richtig orientiert (außen im Uhrzeigersinn, Löcher dagegen) */
function glyphContours(motiv) {
    const out = [];
    for (const face of motiv.split(';')) {
        const cs = contours(pathData(face), 24).map(c => c.map(p => ({ x: Math.round(p.x / 24 * UNIT) + PAD, y: Math.round((24 - p.y) / 24 * UNIT) + BASE, on: p.on })));
        cs.forEach((c, i) => {
            const probe = c.find(p => p.on) || c[0];
            const depth = cs.reduce((d, other, j) => d + (j !== i && inside(probe, other) ? 1 : 0), 0);
            const cw = area(c) < 0;                       // y nach oben: negative Fläche = Uhrzeigersinn
            if ((depth % 2 === 0) !== cw) c.reverse();
            out.push(c);
        });
    }
    return out;
}
function area(c) { let a = 0; for (let i = 0; i < c.length; i++) { const p = c[i], q = c[(i + 1) % c.length]; a += p.x * q.y - q.x * p.y; } return a / 2; }
function inside(p, c) {
    let hit = false;
    for (let i = 0, j = c.length - 1; i < c.length; j = i++) {
        const a = c[i], b = c[j];
        if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) hit = !hit;
    }
    return hit;
}

class W {
    constructor() { this.b = []; }
    u8(v) { this.b.push(v & 255); return this; }
    u16(v) { return this.u8(v >> 8).u8(v); }
    i16(v) { return this.u16(v < 0 ? v + 0x10000 : v); }
    u32(v) { return this.u16(Math.floor(v / 0x10000)).u16(v % 0x10000); }
    tag(s) { for (const c of s) this.u8(c.charCodeAt(0)); return this; }
    pad() { while (this.b.length % 4) this.u8(0); return this; }
    buf() { return Buffer.from(this.b); }
}

function simpleGlyph(cs) {
    const pts = cs.flat();
    if (!pts.length) return Buffer.alloc(0);
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    const w = new W().i16(cs.length).i16(Math.min(...xs)).i16(Math.min(...ys)).i16(Math.max(...xs)).i16(Math.max(...ys));
    let end = -1;
    for (const c of cs) { end += c.length; w.u16(end); }
    w.u16(0);
    for (const p of pts) w.u8(p.on ? 1 : 0);
    let last = 0;
    for (const p of pts) { w.i16(p.x - last); last = p.x; }
    last = 0;
    for (const p of pts) { w.i16(p.y - last); last = p.y; }
    return w.pad().buf();
}

function font() {
    const glyphs = [{ cs: [] }];                                   // 0 = .notdef (leer)
    const cmap = [];
    UI.forEach(([, motiv]) => { cmap.push([0xE000 + glyphs.length - 1, glyphs.length]); glyphs.push({ cs: glyphContours(motiv) }); });
    const colr = [];
    const farben = [...new Set(dots.map(d => d.farbe))];
    for (const d of dots) {
        const layer = 1 + UI.findIndex(([n]) => n === d.form);
        if (!layer) throw new Error('Unbekannte Form ' + d.form);
        cmap.push([d.cp, glyphs.length]);
        colr.push({ base: glyphs.length, layer, color: farben.indexOf(d.farbe) });
        glyphs.push({ cs: glyphs[layer].cs });
    }

    const glyf = [], loca = [0];
    let maxPts = 0, maxCs = 0, box = [0, 0, 0, 0];
    for (const g of glyphs) {
        const b = simpleGlyph(g.cs);
        glyf.push(b); loca.push(loca[loca.length - 1] + b.length);
        const pts = g.cs.flat();
        g.lsb = pts.length ? Math.min(...pts.map(p => p.x)) : 0;
        maxPts = Math.max(maxPts, pts.length); maxCs = Math.max(maxCs, g.cs.length);
        for (const p of pts) box = [Math.min(box[0], p.x), Math.min(box[1], p.y), Math.max(box[2], p.x), Math.max(box[3], p.y)];
    }
    const n = glyphs.length, asc = 900, desc = -BASE + 0;
    const t = {};
    t.head = new W().u32(0x00010000).u32(0x00010000).u32(0).u32(0x5F0F3CF5).u16(0x000B).u16(1000)
        .u32(0).u32(0).u32(0).u32(0).i16(box[0]).i16(box[1]).i16(box[2]).i16(box[3]).u16(0).u16(8).i16(2).i16(1).i16(0).buf();
    t.hhea = new W().u32(0x00010000).i16(asc).i16(-desc).i16(0).u16(ADV).i16(0).i16(0).i16(box[2]).i16(1).i16(0).i16(0).i16(0).i16(0).i16(0).i16(0).i16(0).u16(n).buf();
    t.maxp = new W().u32(0x00010000).u16(n).u16(maxPts).u16(maxCs).u16(0).u16(0).u16(1).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).buf();
    const os2 = new W().u16(4).i16(ADV).u16(400).u16(5).u16(0);
    for (const v of [650, 600, 0, 75, 650, 600, 0, 350, 50, 250, 0]) os2.i16(v);
    for (let i = 0; i < 10; i++) os2.u8(0);
    os2.u32(0).u32(0x10000000).u32(0).u32(0).tag('GNOD').u16(0x40).u16(0xE000).u16(0xE1FF).i16(asc).i16(-desc).i16(0).u16(asc).u16(desc).u32(1).u32(0).i16(500).i16(700).u16(0).u16(32).u16(0);
    t['OS/2'] = os2.buf();
    const hm = new W();
    for (const g of glyphs) hm.u16(ADV).i16(g.lsb);
    t.hmtx = hm.buf();
    // cmap Format 4 (nur Basic Multilingual Plane)
    const segs = [];
    for (const [cp, gid] of cmap) {
        const s = segs[segs.length - 1];
        if (s && cp === s.end + 1 && gid === s.gid + (cp - s.start)) s.end = cp; else segs.push({ start: cp, end: cp, gid });
    }
    segs.push({ start: 0xFFFF, end: 0xFFFF, gid: 0, last: true });
    const sc = segs.length, es = Math.floor(Math.log2(sc));
    const sub = new W().u16(4).u16(16 + sc * 8).u16(0).u16(sc * 2).u16(2 * 2 ** es).u16(es).u16(sc * 2 - 2 * 2 ** es);
    for (const s of segs) sub.u16(s.end);
    sub.u16(0);
    for (const s of segs) sub.u16(s.start);
    for (const s of segs) sub.u16(s.last ? 1 : (s.gid - s.start + 0x10000) % 0x10000);
    for (const s of segs) sub.u16(0);
    t.cmap = Buffer.concat([new W().u16(0).u16(1).u16(3).u16(1).u32(12).buf(), sub.buf()]);
    t.glyf = Buffer.concat(glyf);
    const lo = new W(); for (const v of loca) lo.u32(v);
    t.loca = lo.buf();
    const names = [[1, 'GN Zeichen'], [2, 'Regular'], [3, 'GN Zeichen 1'], [4, 'GN Zeichen'], [5, 'Version 1.0'], [6, 'GNZeichen']];
    const nm = new W().u16(0).u16(names.length).u16(6 + names.length * 12);
    const str = [];
    for (const [id, s] of names) {
        const b = Buffer.from(s, 'utf16le').swap16();
        nm.u16(3).u16(1).u16(0x409).u16(id).u16(b.length).u16(str.reduce((a, x) => a + x.length, 0));
        str.push(b);
    }
    t.name = Buffer.concat([nm.buf(), ...str]);
    t.post = new W().u32(0x00030000).u32(0).i16(-100).i16(50).u32(0).u32(0).u32(0).u32(0).u32(0).buf();
    const c = new W().u16(0).u16(colr.length).u32(14).u32(14 + colr.length * 6).u16(colr.length);
    colr.forEach((x, i) => c.u16(x.base).u16(i).u16(1));
    for (const x of colr) c.u16(x.layer).u16(x.color);
    t.COLR = c.buf();
    const cp = new W().u16(0).u16(farben.length).u16(1).u16(farben.length).u32(14).u16(0);
    for (const f of farben) { const v = parseInt(f.slice(1), 16); cp.u8(v & 255).u8((v >> 8) & 255).u8(v >> 16).u8(255); }
    t.CPAL = cp.buf();

    const tags = Object.keys(t).sort();
    const sum = b => { let s = 0; for (let i = 0; i < b.length; i += 4) s = (s + ((b[i] << 24 | (b[i + 1] || 0) << 16 | (b[i + 2] || 0) << 8 | (b[i + 3] || 0)) >>> 0)) >>> 0; return s; };
    const nt = tags.length, e2 = Math.floor(Math.log2(nt));
    const dir = new W().u32(0x00010000).u16(nt).u16(16 * 2 ** e2).u16(e2).u16(nt * 16 - 16 * 2 ** e2);
    let off = 12 + nt * 16;
    const body = [];
    let headAt = 0;
    for (const tag of tags) {
        const b = t[tag];
        dir.tag(tag).u32(sum(b)).u32(off).u32(b.length);
        const padded = Buffer.concat([b, Buffer.alloc((4 - b.length % 4) % 4)]);
        if (tag === 'head') headAt = off;
        body.push(padded); off += padded.length;
    }
    const all = Buffer.concat([dir.buf(), ...body]);
    all.writeUInt32BE((0xB1B0AFBA - sum(all) + 0x100000000) % 0x100000000, headAt + 8);
    return all;
}

// ---------- Laufzeit ----------
function laufzeit() {
    const tpl = fs.readFileSync(path.join(__dirname, 'zeichen', 'laufzeit.js'), 'utf8');
    const data = {
        code, map: MAP, haupt: HAUPT,
        dots: Object.fromEntries(dots.map(d => [d.emoji, [String.fromCodePoint(d.cp), d.wort]])),
    };
    return tpl.replace('/*DATEN*/null', () => JSON.stringify(data));
}
const js = () => '/* automatisch erzeugt von scripts/build-zeichen.js – nicht von Hand ändern (Vorlage: scripts/zeichen/laufzeit.js) */\n' + laufzeit();
const css = () => '/* automatisch erzeugt von scripts/build-zeichen.js – eigene Bedien-Zeichen (Private Use Area), sonst greift die Schrift nie */\n'
    + '@font-face { font-family: "GN Zeichen"; src: url("gn-zeichen.ttf") format("truetype"); unicode-range: U+E000-E1FF; font-display: block; }\n'
    + ':where(button, input, select, textarea, optgroup, option) { font-family: "GN Zeichen", system-ui, sans-serif; }\n';

const files = {
    'renderer/css/gn-zeichen.ttf': font(),
    'renderer/css/gn-zeichen.css': Buffer.from(css()),
    'renderer/js/gn-zeichen.js': Buffer.from(js()),
    'backend/zeichen.js': Buffer.from(js()),
};
// Android: dieselben Motive als Vektorbilder für die Homescreen-Widgets (dort gibt es unsere Schrift nicht)
const ANDROID = { personen: '#8B9AAE', kalender: '#8B9AAE', haus: '#8B9AAE', zahnrad: '#8B9AAE', glocke: '#8B9AAE', monitor: '#8B9AAE', herz: '#FF5C7A', stopp: '#FF5C7A' };
for (const [name, farbe] of Object.entries(ANDROID)) {
    const pfade = UI.find(([n]) => n === name)[1].split(';').map(f => '    <path android:fillColor="' + farbe + '" android:fillType="evenOdd" android:pathData="' + pathData(f) + '" />\n').join('');
    files['../vrc-nexus-android/native/res/drawable/gn_' + name + '.xml'] = Buffer.from('<?xml version="1.0" encoding="utf-8"?>\n<!-- erzeugt von apps/vrc-nexus/scripts/build-zeichen.js -->\n<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="18dp" android:height="18dp" android:viewportWidth="24" android:viewportHeight="24">\n' + pfade + '</vector>\n');
}
module.exports = { files, code, dots };
if (require.main === module) {
    const check = process.argv.includes('--check');
    let bad = 0;
    for (const [rel, data] of Object.entries(files)) {
        const f = path.join(root, rel);
        if (!check) fs.writeFileSync(f, data);
        else if (!fs.existsSync(f) || !fs.readFileSync(f).equals(data)) { console.error('veraltet: ' + rel); bad++; }
    }
    console.log(bad ? '✖ ' + bad + ' Datei(en) neu erzeugen: node scripts/build-zeichen.js' : '✔ ' + UI.length + ' Zeichen und ' + dots.length + ' Zustände');
    process.exit(bad ? 1 : 0);
}
