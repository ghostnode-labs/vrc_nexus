'use strict';
/* Plugin SDK helper (docs/PLUGIN-SDK.md):
 *   node scripts/plugin-pack.js <folder> [out.nxp]       pack a plugin folder into a .nxp file (checked like an installed one)
 *   node scripts/plugin-pack.js --check <folder>         only check the folder (manifest, paths, limits), write nothing
 *   node scripts/plugin-pack.js --new <template> <folder> [plugin-id]   create a plugin from a template
 *                                                         (templates: hello-world, chatbox, osc, panel)
 *   node scripts/plugin-pack.js --templates              list the templates
 * Without arguments it builds the bundled example (plugins/src/text-plugin → plugins/text-plugin.nxp). */
const fs = require('fs');
const path = require('path');
const sdk = require('../backend/pluginsdk');

const args = process.argv.slice(2);
const fail = e => { console.error('✖ ' + (e && e.message ? e.message : e)); process.exit(1); };
try {
    if (args[0] === '--templates') {
        for (const [k, v] of Object.entries(sdk.TEMPLATES)) console.log(k.padEnd(12) + v);
    } else if (args[0] === '--new') {
        if (!args[1] || !args[2]) fail('Usage: plugin-pack.js --new <template> <folder> [plugin-id]');
        const r = sdk.scaffold(args[1], args[2], args[3]);
        console.log('✔ ' + r.files.length + ' files → ' + path.relative(process.cwd(), r.dir) + '  (next: node scripts/plugin-pack.js ' + path.relative(process.cwd(), r.dir) + ')');
    } else if (args[0] === '--check') {
        if (!args[1]) fail('Usage: plugin-pack.js --check <folder>');
        const r = sdk.pack(args[1]);
        console.log('✔ ' + r.manifest.name + ' ' + r.manifest.version + ' is valid (' + Object.keys(r.files).length + ' files, ' + r.zip.length + ' bytes packed, permissions: ' + (r.manifest.permissions.join(', ') || 'none') + ')');
    } else {
        const src = path.resolve(args[0] || path.join(__dirname, '..', 'plugins', 'src', 'text-plugin'));
        const r = sdk.pack(src), m = r.manifest;
        const out = path.resolve(args[1] || path.join(__dirname, '..', 'plugins', m.id + '.nxp'));
        fs.writeFileSync(out, r.zip);
        console.log('✔ ' + m.name + ' ' + m.version + ' → ' + path.relative(process.cwd(), out) + ' (' + r.zip.length + ' bytes, ' + Object.keys(r.files).length + ' files)');
    }
} catch (e) { fail(e); }
