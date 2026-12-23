#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Erzeugt die Seitenbilder renderer/img/pages/<name>.svg aus scripts/zeichen/seiten.js – gleicher Aufbau wie auf der Webseite.
 *   node scripts/build-page-icons.js          schreiben
 *   node scripts/build-page-icons.js --check  prüfen, ob die Dateien zum Generator passen
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { MOTIVE, ROT } = require('./zeichen/seiten');
const { pathData } = require('./zeichen/pfad');

function svg(name, motiv) {
    const red = ROT.includes(name);
    const [b0, b1, a1, a2, p0, p1] = red ? ['#5a0f1c', '#1d0509', '#ffd9de', '#ff8a98', '#ff6b7d', '#e5283f'] : ['#2b1650', '#0b0716', '#cfc4ff', '#8f6bff', '#ff9df6', '#d63bff'];
    let body = '';
    for (const seg of motiv.split(';')) {
        const fill = seg[0] === 'k' ? '#12091f' : 'url(#' + seg[0] + ')';
        body += '<path fill="' + fill + '" fill-rule="evenodd" d="' + pathData(seg.slice(1)) + '"/>';
    }
    let defs = '<linearGradient id="b" x2="1" y2="1"><stop stop-color="' + b0 + '"/><stop offset="1" stop-color="' + b1 + '"/></linearGradient>';
    if (body.includes('#a)')) defs += '<linearGradient id="a" x2=".7" y2="1"><stop stop-color="#fff"/><stop offset=".5" stop-color="' + a1 + '"/><stop offset="1" stop-color="' + a2 + '"/></linearGradient>';
    if (body.includes('#p)')) defs += '<linearGradient id="p" x2="1" y2="1"><stop stop-color="' + p0 + '"/><stop offset="1" stop-color="' + p1 + '"/></linearGradient>';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs>' + defs + '</defs><rect x="1.75" y="1.75" width="60.5" height="60.5" rx="14.25" fill="url(#b)" stroke="' + (red ? '#ff6b7d' : '#8a4fd0') + '" stroke-width="1.5"/>' + body + '</svg>\n';
}

const dir = path.join(__dirname, '..', 'renderer', 'img', 'pages');
const files = Object.fromEntries(Object.entries(MOTIVE).map(([n, m]) => [n + '.svg', svg(n, m)]));
module.exports = { files, dir };
if (require.main === module) {
    const check = process.argv.includes('--check');
    let bad = 0;
    fs.mkdirSync(dir, { recursive: true });
    for (const [f, data] of Object.entries(files)) {
        const p = path.join(dir, f);
        if (!check) fs.writeFileSync(p, data);
        else if (!fs.existsSync(p) || fs.readFileSync(p, 'utf8') !== data) { console.error('veraltet: ' + f); bad++; }
    }
    for (const f of fs.readdirSync(dir)) if (!files[f]) { if (check) { console.error('überzählig: ' + f); bad++; } else fs.unlinkSync(path.join(dir, f)); }
    console.log(bad ? '✖ neu erzeugen: node scripts/build-page-icons.js' : '✔ ' + Object.keys(files).length + ' Seitenbilder');
    process.exit(bad ? 1 : 0);
}
