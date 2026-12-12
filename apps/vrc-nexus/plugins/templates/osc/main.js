/* Vorlage „OSC“ – braucht das Recht "osc". Höchstens 30 OSC-Nachrichten pro Sekunde; Parameter-Namen nur a–z, 0–9, Leerzeichen . _ / - */
let last = {};          // zuletzt gesehene Parameter-Werte

async function draw(note) {
    const names = Object.keys(last).slice(0, 8);
    await nexus.ui.set([
        { type: 'heading', text: '🎛 OSC' },
        { type: 'input', id: 'name', label: 'Parameter', value: 'VRCEmote' },
        { type: 'input', id: 'value', label: 'Wert (0–255 oder 0–1)', value: '1' },
        { type: 'button', id: 'set', label: 'Setzen', style: 'gold' },
        { type: 'divider' },
        { type: 'heading', text: 'Zuletzt gesehen' },
        { type: 'list', items: names.length ? names.map(n => n + ' = ' + last[n]) : ['(noch nichts – Avatar in VRChat bewegen)'] },
        ...(note ? [{ type: 'text', text: note }] : []),
    ]);
}

nexus.on('start', () => draw());
nexus.on('param', ev => { last[ev.name] = ev.value; });                 // Ereignis „param“: { name, value }

nexus.on('ui', async ev => {
    if (ev.id !== 'set') return;
    try {
        await nexus.osc.set(String(ev.values.name), Number(ev.values.value) || 0, 'float');   // Typ: 'bool' | 'int' | 'float'
        await draw('✔ Gesetzt');
    } catch (e) { await draw('⚠ ' + e.message); }
});
