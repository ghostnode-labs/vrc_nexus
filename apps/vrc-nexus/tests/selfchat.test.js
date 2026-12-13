'use strict';
/* Fehler „An dich selbst geht nicht.“ – Selbst-Chat: Ursache war, dass jede Person (auch man selbst) per Klick einen Chat öffnet
 * (eigener Name in Chaträumen/Leiste → Profilfenster auf dem Reiter „💬 Chat“, eigene ID im Feld „Neuer Chat“). Danach scheiterte
 * das Senden am Client (gleiche Schreibweise) bzw. erst am Server (chatwait.php cw_put, andere Groß-/Kleinschreibung).
 * Jetzt: die Oberfläche bietet keinen Selbst-Chat an, das Backend legt nie eine Unterhaltung mit sich selbst an. Nur Attrappen. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { Chat } = require('../backend/chat');
const R = path.join(__dirname, '..', 'renderer');
const rd = f => fs.readFileSync(path.join(R, f), 'utf8');

module.exports = test => {
    const OLD = 'AbCdE12345';   // ältere VRChat-ID (10 Zeichen, Groß-/Kleinschreibung gemischt)
    function mk(vrcId) {
        const store = new Map(), calls = [];
        const app = { db: { setting: (k, d) => (store.has(k) ? store.get(k) : d), setSetting: (k, v) => store.set(k, v) }, account: { current: () => ({ token: 't', account: { vrc_id: vrcId } }) } };
        const c = new Chat(app, { encrypt: s => s, decrypt: s => s });
        c.call = async a => { calls.push(a); throw new Error('Netz darf nicht gefragt werden: ' + a); };
        c.device = async () => ({ id: 'dev-a' });
        return { c, calls };
    }
    test('Selbst-Chat: Senden an die eigene ID wird vor jedem Netzaufruf abgelehnt – auch bei anderer Schreibweise', async () => {
        for (const [id, to] of [['usr_aaaaaaaa-1111-2222-3333-444444444444', 'usr_aaaaaaaa-1111-2222-3333-444444444444'], [OLD, OLD.toLowerCase()], [OLD, OLD]]) {
            const { c, calls } = mk(id);
            await assert.rejects(c.send(to, 'hi'), /dir selbst/, 'send an ' + to);
            assert.deepStrictEqual(calls, [], 'kein devices/wait_put an den Server (' + id + ')');
            await assert.rejects(c.open(to), /dir selbst/, 'open(' + to + ') lehnt ab');
        }
    });
    test('Selbst-Chat: Abgleich von eigenen Geräten legt nie eine Unterhaltung mit mir selbst an (auch bei anderer Schreibweise)', () => {
        const { c } = mk(OLD);
        // Abgleich (sync) eines anderen eigenen Geräts – Server liefert die ID evtl. klein
        assert.strictEqual(c.handle({ from: OLD.toLowerCase(), at: 1 }, { t: 'msg', id: 'm1', text: 'hi', at: 1000, conv: 'usr_bbbbbbbb-1111-2222-3333-444444444444', sync: 1 }, OLD), false);
        let l = c.list();
        assert.deepStrictEqual(l.map(x => x.uid), ['usr_bbbbbbbb-1111-2222-3333-444444444444'], 'landet in der Unterhaltung mit B, nicht bei mir');
        assert.strictEqual(l[0].last.me, true, 'als eigene Nachricht');
        // Abgleich mit conv = eigene ID (alter Client/Fehler) wird verworfen
        assert.strictEqual(c.handle({ from: OLD, at: 2 }, { t: 'msg', id: 'm2', text: 'x', at: 2000, conv: OLD.toLowerCase(), sync: 1 }, OLD), false);
        assert.ok(!c.convs()[OLD.toLowerCase()], 'keine Unterhaltung mit mir selbst gespeichert');
        // eine schon vorhandene Selbst-Unterhaltung (aus älteren Versionen) erscheint nicht mehr in der Liste
        const cv = c.convs(); cv[OLD.toLowerCase()] = [{ id: 'z', me: true, text: 'alt', at: 5 }]; c.put(c.key('chat_msgs'), cv);
        assert.ok(!c.list().some(x => x.uid === OLD.toLowerCase()), 'Liste ohne Selbst-Unterhaltung');
        // Nachricht einer anderen Person mit Großbuchstaben-ID kommt an (klein geschlüsselt)
        const { c: c2 } = mk('usr_cccccccc-1111-2222-3333-444444444444');
        assert.strictEqual(c2.handle({ from: OLD, at: 3 }, { t: 'msg', id: 'm3', text: 'hallo', at: 3000 }, 'usr_cccccccc-1111-2222-3333-444444444444'), true);
        assert.ok(c2.convs()[OLD.toLowerCase()], 'Unterhaltung mit der älteren ID angelegt');
    });
    test('Selbst-Chat: Oberfläche bietet keinen Chat mit mir selbst an (Profil, openWith, Neuer Chat)', () => {
        const app = rd('js/nexus-app.js'), chat = rd('js/nexus-chat2.js');
        assert.ok(/const isSelf = id =>/.test(app) && /x\[0\] !== 'chat' \|\| \(window\.NexusChat && !self\)/.test(app), 'eigenes Profil: kein Reiter „💬 Chat“');
        assert.ok(/if \(t === 'chat' && isSelf\(u\.id\)\) t = 'info'/.test(app), 'uTab: Chat im eigenen Profil → Info');
        assert.ok(/self \? '' : '<button type="button" class="btn btn-sm" data-uc="chat">/.test(app) && /window\.NexusVoice && !self/.test(app), 'Community-Knöpfe Nachricht/Anrufen nicht im eigenen Profil');
        assert.ok(/if \(isSelf\(id\)\) return UI\.openUser \? UI\.openUser\(id\)/.test(chat), 'openWith(eigene ID) → nur Profil');
        assert.ok(/if \(isSelf\(id\)\) return toast\(T\('Das bist du selbst/.test(chat), 'Neuer Chat mit eigener ID → Hinweis');
        assert.ok(/function mountPane\(pane, u\) \{\n\s+if \(isSelf\(u\.id\)\)/.test(chat), 'mountPane: kein Selbst-Chat');
        // Verhalten von openWith in einer Attrappe
        const calls = [];
        const win = { NexusUI: { esc: s => s, api: () => Promise.resolve({}), toast: () => {}, state: () => ({ me: { id: OLD }, friends: [] }), openUser: (id, tab) => calls.push([id, tab || '']) } };
        const doc = { getElementById: () => null, addEventListener: () => {}, body: { classList: { contains: () => false } }, querySelector: () => null };
        new Function('window', 'document', 'localStorage', 'setTimeout', 'setInterval', chat)(win, doc, { getItem: () => null, setItem: () => {} }, () => 0, () => 0);
        win.NexusChat.openWith(OLD.toLowerCase());
        win.NexusChat.openWith('usr_dddddddd-1111-2222-3333-444444444444');
        assert.deepStrictEqual(calls, [[OLD.toLowerCase(), ''], ['usr_dddddddd-1111-2222-3333-444444444444', 'chat']], 'eigene ID ohne Chat-Reiter, andere mit');
    });
};
