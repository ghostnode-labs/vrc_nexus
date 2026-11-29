#!/usr/bin/env node
/* 9.2: Community-Übersetzungen ohne App – arbeitet mit renderer/i18n/*.tsv (nur lesend) und einer eigenen Ersatz-Datei.
 *
 *   node scripts/i18n-community.js stats                          Abdeckung je Sprache
 *   node scripts/i18n-community.js export <lang> [--all] [--tsv] [--out datei] [--over i18n-override.json]
 *                                                                 fehlende/veraltete Texte (oder alle) als Datei
 *   node scripts/i18n-community.js check <datei> [--lang xx]      Datei prüfen (Platzhalter #, HTML, Doppelte) – Exit-Code 1 bei Fehlern
 *   node scripts/i18n-community.js apply <datei> --over <i18n-override.json> [--lang xx] [--name Name]
 *                                                                 geprüfte Texte in die eigene Ersatz-Datei übernehmen (nie in die tsv)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const T = require('../renderer/js/nexus-i18n-tools');

const DIR = path.join(__dirname, '..', 'renderer', 'i18n');
const VERSION = (() => { try { return require('../package.json').version; } catch (e) { return ''; } })();

function source(dir = DIR) {
    const rows = [];
    for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.tsv')).sort()) rows.push(...T.parseTsv(fs.readFileSync(path.join(dir, f), 'utf8'), f));
    return T.sourceFromRows(rows);
}
function readOver(f) { if (!f || !fs.existsSync(f)) return T.clean(null); try { return T.clean(JSON.parse(fs.readFileSync(f, 'utf8'))); } catch (e) { throw new Error('Ersatz-Datei ist kein gültiges JSON: ' + f); } }
function args(argv) {
    const o = { _: [] };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--all' || a === '--tsv') o[a.slice(2)] = true;
        else if (a.startsWith('--')) o[a.slice(2)] = argv[++i];
        else o._.push(a);
    }
    return o;
}

function run(argv, out = s => process.stdout.write(s + '\n'), dir = DIR) {
    const a = args(argv), cmd = a._[0];
    const src = source(dir);
    if (cmd === 'stats') {
        const over = readOver(a.over);
        const langs = [...new Set(T.BUILTIN.concat(Object.keys(over.langs)))];
        for (const l of langs) {
            const p = T.exportPack({ src, over, lang: l, mode: 'all' });
            out(l.padEnd(6) + ' ok ' + p.counts.ok + '/' + p.total + ' · fehlt ' + p.counts.missing + ' · wie Deutsch ' + p.counts.same + ' · fehlerhaft ' + p.counts.broken + (p.stale ? ' · veraltet (eigene) ' + p.stale : ''));
        }
        return 0;
    }
    if (cmd === 'export') {
        const pack = T.exportPack({ src, over: readOver(a.over), lang: a._[1], name: a.name, mode: a.all ? 'all' : 'missing', app: VERSION });
        const text = a.tsv ? T.packToTsv(pack) : JSON.stringify(pack, null, 1) + '\n';
        if (a.out) { fs.writeFileSync(a.out, text); out('✔ ' + pack.strings.length + ' Texte → ' + a.out); } else out(text.trimEnd());
        return 0;
    }
    if (cmd === 'check' || cmd === 'apply') {
        if (!a._[1]) throw new Error('Datei fehlt.');
        const pack = T.parsePack(fs.readFileSync(a._[1], 'utf8'), a.lang);
        const over = readOver(a.over), v = T.validate(pack, src, over);
        out('Sprache ' + v.lang + (v.name ? ' (' + v.name + ')' : '') + ': ' + v.changes.filter(c => c.kind === 'new').length + ' neu, ' + v.changes.filter(c => c.kind === 'changed').length + ' geändert, ' + v.same + ' unverändert, ' + v.skipped + ' leer, ' + v.errors.length + ' Fehler');
        for (const e of v.errors.slice(0, 200)) out('  ✖ Zeile ' + e.line + ': ' + e.reason + ' – „' + e.de.slice(0, 70) + '“');
        if (cmd === 'check') return v.errors.length ? 1 : 0;
        if (!a.over) throw new Error('--over <i18n-override.json> fehlt (die tsv der App werden nie verändert).');
        if (v.errors.length) { out('Nichts übernommen – erst die Fehler beheben.'); return 1; }
        if (!v.changes.length) { out('Keine Änderungen.'); return 0; }
        const n = T.merge(over, v.lang, a.name || v.name, v.changes);
        if (fs.existsSync(a.over)) fs.copyFileSync(a.over, a.over + '.bak');
        fs.writeFileSync(a.over + '.tmp', JSON.stringify(n)); fs.renameSync(a.over + '.tmp', a.over);
        out('✔ ' + v.changes.length + ' Texte in ' + a.over + ' übernommen.');
        return 0;
    }
    out('Aufruf: node scripts/i18n-community.js stats | export <lang> [--all] [--tsv] [--out datei] | check <datei> [--lang xx] | apply <datei> --over <datei>');
    return 2;
}

if (require.main === module) {
    try { process.exitCode = run(process.argv.slice(2)); } catch (e) { console.error('✖ ' + e.message); process.exitCode = 2; }
}
module.exports = { run, source };
