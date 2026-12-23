'use strict';
/* 9.5.2 – Chat-System neu: Oberfläche (renderer/js/nexus-chat2.js, nexus-side.js, Profil-Reiter in nexus-app.js). Nur Mocks, keine Konten.
 * Der Browser-Test mit Attrappen-Antworten liegt in tests/ui/chat2.js (Server nötig, wie der Layout-Durchlauf). */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { Chat } = require('../backend/chat');
const R = path.join(__dirname, '..', 'renderer');
const rd = f => fs.readFileSync(path.join(R, f), 'utf8');

module.exports = test => {
    test('9.5.2 Chat: chat_state – lokal, richtet nichts ein, zählt Ungelesenes', async () => {
        const store = new Map();
        const app = { db: { setting: (k, d) => (store.has(k) ? store.get(k) : d), setSetting: (k, v) => store.set(k, v) }, account: { current: () => null } };
        const crypt = { encrypt: s => s, decrypt: s => s };
        const c = new Chat(app, crypt);
        assert.deepStrictEqual(await c.action('chat_state', {}), { setup: false, unread: 0, error: '', voice_blocked: false }, 'ohne Konto: nicht eingerichtet, kein Fehler (9.9: + Sperre Sprach-Nachrichten)');
        app.account = { current: () => ({ account: { vrc_id: 'usr_00000000-0000-4000-8000-000000000001' } }) };
        let r = await c.action('chat_state', {});
        assert.strictEqual(r.setup, false); assert.strictEqual(r.unread, 0);
        assert.ok(![...store.keys()].some(k => /^chat_dev/.test(k)), 'chat_state legt keinen Geräte-Schlüssel an');
        c.put(c.key('chat_unread'), { a: 2, b: 3 }); c.put(c.key('chat_dev'), { id: 'x' });
        r = await c.action('chat_state', {});
        assert.strictEqual(r.setup, true); assert.strictEqual(r.unread, 5);
    });
    test('9.5.2 Chat: Oberfläche – Reiter in Leiste und Profilfenster, openWith, Texte übersetzt, keine Inline-Handler', () => {
        const chat = rd('js/nexus-chat2.js'), side = rd('js/nexus-side.js'), app = rd('js/nexus-app.js'), com = rd('js/nexus-community.js'), page = rd('page.html');
        const src = rd('js/i18n-dict.js'), d = JSON.parse(src.slice(src.indexOf('{'), src.lastIndexOf('}') + 1));
        for (const js of [chat, side]) for (const m of js.matchAll(/\bT\('((?:[^'\\]|\\.)*)'\)/g)) { const k = m[1].replace(/\\'/g, "'"); for (const l of ['en', 'fr', 'ja']) assert.ok(d[l][k], l + ': ' + k); }
        assert.ok(/data-fstab="chat"/.test(side) && /Zuletzt im Chat/.test(side), 'rechte Leiste: Reiter „Zuletzt im Chat“');
        assert.ok(/\['chat', '\\uE03F Chat'\]/.test(app) && /mountPane/.test(app), 'Profilfenster: Reiter „💬 Chat“');
        assert.ok(/openWith/.test(chat) && /window\.NexusChat = \{[^}]*openWith/.test(chat), 'NexusChat.openWith vorhanden');
        assert.ok(/openUser\(id, 'chat'\)/.test(chat), 'Person → Profilfenster auf Chat');
        assert.ok(!/chatHtml|chatOpen|chat\.open/.test(com), 'alte Chat-Oberfläche aus der Community-Seite entfernt');
        assert.ok(/NexusChat\.openWith\(arg\)/.test(com), 'alte Links (openTo chat) führen in den Profil-Chat');
        assert.ok(page.includes('js/nexus-chat2.js') && page.includes('css/chat2.css'), 'eingebunden');
        assert.ok(!/\son[a-z]+\s*=|<script>(?!<)/.test(chat.replace(/'[^']*'/g, '')), 'keine Inline-Handler');
        // 🔞 nie in Vorschauen
        assert.ok(/🔞/.test(chat) && /nx-priv-hide/.test(chat), 'Vorschau: nie 🔞, nicht im Privat-Modus');
    });
};
