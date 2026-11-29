#!/usr/bin/env node
/* 9.4 Design-System: renderer/design/tokens.json → renderer/css/tokens.css (CSS-Variablen --gn-*).
 * Die gleiche tokens.json (und components.css) liegt im Webseiten-Repo (ghostenode: assets/design/tokens.json, Generator tools/build-tokens.php);
 * beide Generatoren schreiben dasselbe Format, nur die Selektoren je Ziel unterscheiden sich („targets“ in tokens.json).
 * Aufruf: node scripts/build-tokens.js            (schreibt die Datei)
 *         node scripts/build-tokens.js --check    (prüft nur: aktuell, Bausteine unverändert, Kontrast ≥ 4,5:1 in jedem Thema)
 * Läuft auch als Modul (Tests): require('./build-tokens') → { css, expected, contrast, report, hex } */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'renderer', 'design', 'tokens.json');
const OUT = path.join(ROOT, 'renderer', 'css', 'tokens.css');
const COMP = path.join(ROOT, 'renderer', 'css', 'components.css');

/** #rgb / #rrggbb → [r, g, b] oder null */
function hex(c) {
    const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(c).trim()); if (!m) return null;
    let h = m[1]; if (h.length === 3) h = h.replace(/./g, x => x + x);
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
}
/** Kontrastverhältnis (WCAG 2.x, relative Leuchtdichte) zweier Hex-Farben */
function contrast(a, b) {
    const x = hex(a), y = hex(b); if (!x || !y) return 0;
    const l = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
    const la = l(x), lb = l(y);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
/** alle Kontrast-Paare je Thema: [[thema, schrift, hintergrund, verhältnis, ok], …] */
function report(t) {
    const min = (t.contrast && t.contrast.min) || 4.5, out = [];
    for (const [name, th] of Object.entries(t.themes)) for (const [fg, bg] of t.contrast.pairs) {
        const r = contrast(th.color[fg] || '', th.color[bg] || '');
        out.push([name, fg, bg, Math.round(r * 100) / 100, r >= min]);
    }
    return out;
}
/** CSS-Text der Tokens für ein Ziel – gleiches Format wie design_tokens_css() in ghostenode/inc/core/design.php */
function css(t, target, sha, src, tool) {
    const sel = (t.targets || {})[target]; if (!sel) throw new Error('Unbekanntes Ziel: ' + target);
    const L = [];
    L.push('/* GhostNode Design-Tokens ' + t.version + ' – ERZEUGT aus ' + src + ' mit ' + tool + ', nicht von Hand ändern.');
    L.push(' * Quelle sha256:' + sha + ' · Ziel: ' + target + ' */');
    L.push(':root {');
    L.push('    --gn-font-mono: ' + t.font.mono + ';');
    for (const [k, v] of Object.entries(t.text)) L.push('    --gn-text-' + k + ': ' + v + ';');
    for (const [k, v] of Object.entries(t.space)) L.push('    --gn-space-' + k + ': ' + v + ';');
    for (const [k, v] of Object.entries(t.radius)) L.push('    --gn-radius-' + k + ': ' + v + ';');
    L.push('    --gn-hit: ' + t.hit.desktop + ';');
    L.push('    --gn-hit-touch: ' + t.hit.touch + ';');
    L.push('    --gn-focus-width: ' + t.focus.width + ';');
    L.push('    --gn-focus-offset: ' + t.focus.offset + ';');
    for (const k of ['fast', 'base', 'slow']) L.push('    --gn-dur-' + k + ': ' + t.motion[k] + ';');
    L.push('    --gn-ease: ' + t.motion.ease + ';');
    L.push('}');
    for (const [name, th] of Object.entries(t.themes)) {
        if (!sel[name]) continue;
        L.push('/* Thema ' + name + ' – ' + th.label + ' */');
        L.push(sel[name] + ' {');
        L.push('    --gn-scheme: ' + th.scheme + ';');
        for (const [k, v] of Object.entries(th.color)) {
            L.push('    --gn-' + k + ': ' + v + ';');
            const c = hex(v); if (c) L.push('    --gn-' + k + '-rgb: ' + c.join(', ') + ';');
        }
        L.push('    --gn-font-heading: ' + th.font.heading + ';');
        L.push('    --gn-font-body: ' + th.font.body + ';');
        L.push('}');
    }
    L.push('@media (pointer: coarse) {');
    L.push('    :root { --gn-hit: ' + t.hit.touch + '; }');
    L.push('}');
    L.push('@media (prefers-reduced-motion: reduce) {');
    L.push('    :root { --gn-dur-fast: 0.01ms; --gn-dur-base: 0.01ms; --gn-dur-slow: 0.01ms; }');
    L.push('}');
    return L.join('\n') + '\n';
}
/** erwarteter Inhalt von renderer/css/tokens.css */
function expected() {
    const raw = fs.readFileSync(SRC);
    return css(JSON.parse(raw.toString('utf8')), 'app', crypto.createHash('sha256').update(raw).digest('hex'), 'renderer/design/tokens.json', 'node scripts/build-tokens.js');
}
function sha256File(f) { return crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'); }

module.exports = { css, expected, contrast, report, hex, sha256File, SRC, OUT, COMP };

if (require.main === module) {
    const t = JSON.parse(fs.readFileSync(SRC, 'utf8'));
    let bad = 0;
    for (const [th, fg, bg, r, ok] of report(t)) if (!ok) { console.error('✖ Kontrast ' + th + ': ' + fg + ' auf ' + bg + ' = ' + r + ':1'); bad++; }
    const cs = sha256File(COMP);
    if (t.components_sha256 !== cs) { console.error('✖ components.css passt nicht zu tokens.json (components_sha256 = ' + cs + ')'); bad++; }
    const out = expected();
    if (process.argv.includes('--check')) {
        let cur = ''; try { cur = fs.readFileSync(OUT, 'utf8'); } catch (e) { /* fehlt */ }
        if (cur !== out) { console.error('✖ renderer/css/tokens.css ist veraltet – node scripts/build-tokens.js'); bad++; }
        if (!bad) console.log('✔ tokens.css aktuell, Kontrast ok');
        process.exit(bad ? 1 : 0);
    }
    fs.writeFileSync(OUT, out);
    console.log('✔ renderer/css/tokens.css (' + out.length + ' Zeichen)' + (bad ? ', ' + bad + ' Befund(e)' : ''));
    process.exit(bad ? 1 : 0);
}
