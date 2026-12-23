'use strict';
/* Helfer für tests/zeichen.test.js: Quelltexte ohne Kommentare, Knöpfe ohne Namen. */
const fs = require('fs');
const path = require('path');
const APP = path.join(__dirname, '..');
const APPS = path.join(APP, '..');
const EMOJI = /(?![©®™‼⁉↔↕↖↗↘↙↩↪▪▫▶◀◻◼◽◾✓✕✗★☆])(?:\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}])/gu;
function files(dir, re) {
    const out = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) { if (!['node_modules', 'www', 'android', 'tests', 'dist'].includes(e.name)) out.push(...files(p, re)); } else if (re.test(e.name)) out.push(p);
    }
    return out;
}
// Der Windows-Build hat nur den App-Ordner (unter anderem Namen, ohne Android-Teil): Namen immer als „vrc-nexus/…“, Android nur im vollen Checkout (Test-Job)
const ANDROID = path.join(APPS, 'vrc-nexus-android'), VOLL = fs.existsSync(path.join(ANDROID, 'native'));
const rel = f => { const r = path.relative(APP, f); return (r.startsWith('..') ? path.relative(APPS, f) : path.join('vrc-nexus', r)).split(path.sep).join('/'); };
const datei = r => r.startsWith('vrc-nexus/') ? path.join(APP, r.slice(10)) : path.join(APPS, r);
/** Quelltext ohne Kommentare (Zeilennummern bleiben) */
function ohneKommentare(f) {
    const nl = m => '\n'.repeat(m.split('\n').length - 1);
    let s = fs.readFileSync(f, 'utf8');
    if (/\.(html|xml|md)$/.test(f)) return s.replace(/<!--[\s\S]*?-->/g, nl);
    s = s.replace(/(^|[\s;,{}()])\/\*[\s\S]*?\*\//g, (m, a) => a + nl(m.slice(a.length)));
    if (/\.css$/.test(f)) return s;
    return s.replace(/(^|[\s;,{}()])\/\/[^\n]*/gm, '$1');
}
/** Knöpfe/Links im Quelltext: ohne Inhalt, oder nur ein eigenes Zeichen ohne Namen */
function knoepfe(src) {
    const s = src.replace(/=>/g, '=›').replace(/ ([<>]=?) /g, (m, o) => ' ' + (o[0] === '<' ? '‹' : '›') + ' ');
    const out = [];
    for (const m of s.matchAll(/<(button|a)\b([^<>]*)>((?:(?!<(?:button|a)\b)[\s\S]){0,300}?)<\/\1>/g)) {
        const [, , attr, body] = m;
        const zeichen = /(?:\\u[Ee][01][0-9A-Fa-f]{2}|&#x[Ee][01][0-9A-Fa-f]{2};|[\uE000-\uE1FF])/g;
        const hat = zeichen.test(body);
        const rest = body.replace(zeichen, '').replace(/<(span|i|em|kbd)\b[^<>]*>\s*<\/\1>/g, '').replace(/<\/?(?:span|i|em|b)\b[^<>]*>/g, '').replace(/['"`+\s]|\\n/g, '');
        if (rest) continue;
        if (/\b(?:aria-label|aria-labelledby|title|data-label)\s*=/.test(attr)) continue;
        if (!hat && /\b(?:id|data-[a-z0-9-]+|class)\s*=/.test(attr)) continue;   // wird von Skript/Stil gefüllt
        out.push({ line: s.slice(0, m.index).split('\n').length, html: m[0].slice(0, 160), nurZeichen: hat });
    }
    return out;
}
module.exports = { APP, ANDROID, VOLL, EMOJI, files, rel, datei, ohneKommentare, knoepfe };
