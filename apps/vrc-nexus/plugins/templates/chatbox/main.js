/* Vorlage „Chatbox“ – braucht das Recht "chatbox" (in plugin.json). Die App erlaubt höchstens eine Nachricht je 1,5 s
 * und sperrt die Chatbox im Privatmodus; Fehler kommen als Ausnahme zurück. */
async function draw(note) {
    await nexus.ui.set([
        { type: 'heading', text: '💬 Chatbox' },
        { type: 'input', id: 'text', label: 'Text', placeholder: 'Hallo VRChat! 👋', multiline: true },
        { type: 'button', id: 'send', label: 'In die Chatbox senden', style: 'gold' },
        ...(note ? [{ type: 'text', text: note }] : []),
    ]);
}

nexus.on('start', () => draw());

nexus.on('ui', async ev => {
    if (ev.id !== 'send') return;
    const text = String((ev.values && ev.values.text) || '').trim();
    if (!text) return draw('⚠ Bitte einen Text eingeben.');
    try {
        await nexus.chatbox.send(text);          // zweiter Parameter: { sound: false } schaltet den Ton aus
        await draw('✔ Gesendet: ' + text.slice(0, 80));
    } catch (e) {
        await draw('⚠ ' + e.message);             // z. B. Privatmodus, Recht ausgeschaltet, zu schnell
    }
});
