/* Vorlage „Hallo Welt“ – das kleinste sinnvolle Plugin (siehe docs/PLUGIN-SDK.md).
 * Zeigt: Oberfläche aus Bausteinen (nexus.ui), Speicher (nexus.storage), Protokoll (nexus.log). Keine Rechte nötig. */
let clicks = 0;

async function draw() {
    await nexus.ui.set([
        { type: 'heading', text: '👋 Hallo Welt' },
        { type: 'text', text: 'Das ist die Oberfläche deines Plugins. VRC Nexus zeichnet sie – du beschreibst sie nur.' },
        { type: 'stat', label: 'Klicks (bleiben nach einem Neustart erhalten)', value: String(clicks) },
        { type: 'button', id: 'click', label: 'Klick mich', style: 'gold' },
        { type: 'button', id: 'reset', label: 'Zurücksetzen', style: 'danger' },
    ]);
}

nexus.on('start', async () => {
    clicks = await nexus.storage.get('clicks', 0);
    nexus.log('Hallo Welt gestartet, bisherige Klicks:', clicks);
    await draw();
});

nexus.on('ui', async ev => {
    if (ev.id === 'click') clicks++;
    else if (ev.id === 'reset') clicks = 0;
    else return;
    await nexus.storage.set('clicks', clicks);
    await draw();
});
