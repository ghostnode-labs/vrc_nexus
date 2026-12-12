/* Vorlage „Panel“ (Plugins 2.0): Einstellungen kommen aus der Einstellungs-Seite (nexus.settings), das Panel (panel.html) läuft
 * abgeschottet und spricht nur über nexus.panel mit diesem Plugin. */
let settings = {};

const show = () => nexus.panel.send({ type: 'hello', text: (settings.greeting || 'Hallo') + '!', big: !!settings.big });

nexus.on('start', async () => { settings = await nexus.settings.all(); await show(); });
nexus.on('settings', async values => { settings = values; await show(); });   // nach „Speichern“ in der Einstellungs-Seite
nexus.on('panel', async msg => {                                              // Nachricht aus panel.html
    if (msg && msg.type === 'ready') await show();
    if (msg && msg.type === 'ping') await nexus.panel.send({ type: 'pong', at: Date.now() });
});
