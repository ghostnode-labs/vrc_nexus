'use strict';
/* 9.9 Nexus-Chat: Sprach-Nachrichten (E2E, Hash, Ablauf/Löschen, Panik, lokales Transkript) und Nachrichten an Personen ohne Nexus
 * (Inhalt bleibt auf dem Gerät, Zustellung erst nach Annahme). Nur Mocks: Schein-Briefkasten wie nexuschat.php, keine Konten. */
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

module.exports = test => {
    test('9.9 Chat-Oberfläche: Sprach-Knopf (Push-to-Talk + Alt+V), Wiedergabe/Geschwindigkeit, Anfragen, Blockliste – übersetzt, keine Inline-Handler, Panik', () => {
        const R = path.join(__dirname, '..', 'renderer'), rd = f => fs.readFileSync(path.join(R, f), 'utf8');
        const v = rd('js/nexus-chatvoice.js'), c = rd('js/nexus-chat2.js'), page = rd('page.html'), css = rd('css/chat99.css');
        const src = rd('js/i18n-dict.js'), d = JSON.parse(src.slice(src.indexOf('{'), src.lastIndexOf('}') + 1));
        for (const js of [v, c]) for (const m of js.matchAll(/\bT\('((?:[^'\\]|\\.)*)'\)/g)) { const k = m[1].replace(/\\'/g, "'"); for (const l of ['en', 'fr', 'ja']) assert.ok(d[l][k], l + ': ' + k); }
        assert.ok(page.indexOf('js/nexus-chatvoice.js') > 0 && page.indexOf('js/nexus-chatvoice.js') < page.indexOf('js/nexus-chat2.js'), 'Sprach-Modul vor dem Chat geladen');
        assert.ok(page.includes('css/chat99.css'));
        assert.ok(/MediaRecorder/.test(v) && /codecs=opus/.test(v) && /MAX_MS = 120000/.test(v), 'WebM/Opus, höchstens 2 min');
        assert.ok(/pointerdown/.test(v) && /pointerup/.test(v) && /e\.altKey/.test(v) && /KeyV/.test(v) && /Escape/.test(v), 'Push-to-Talk: Knopf halten, Alt+V, Esc');
        assert.ok(/nexus-nsfw-off/.test(v) && /blockedOf/.test(v), 'Panik/Privat-Modus: Aufnahme + Wiedergabe aus');
        assert.ok(/chat_voice_state/.test(v) && /revokeObjectURL/.test(v) && /getTracks\(\)\.forEach\(t => t\.stop\(\)\)/.test(v) && /voice_blocked/.test(c), 'Panik von außen: Wächter, Blob-URL widerrufen, Mikrofon-Spur stoppen');
        assert.ok(/NexusAudio\.openMic/.test(v) && /applySink/.test(v), 'Mikrofon/Ausgabe aus den Audio-Einstellungen');
        assert.ok(/playbackRate/.test(v) && /SPEEDS = \[1, 1\.5, 2\]/.test(v), 'Geschwindigkeit');
        assert.ok(/OfflineAudioContext\(1, .*16000\)/.test(v) && /chat_voice_tx/.test(v), 'Transkript: 16 kHz lokal');
        assert.ok(/data-chreq/.test(c) && /'accept'/.test(c) && /'report'/.test(c) && /data-chunblock/.test(c) && /data-chwaitx/.test(c), 'Anfragen, Blockliste, Zurückziehen');
        for (const js of [v, c]) assert.ok(!/\son[a-z]+\s*=\s*["']/.test(js.replace(/'[^']*'/g, '')), 'keine Inline-Handler');
        assert.ok(/prefers-reduced-motion: no-preference/.test(css) && /pointer: coarse/.test(css) && !/font-size:\s*0\.(?:[0-6]\d*|7[0-4])rem/.test(css), 'HIG: Bewegung, Touch, Text ≥ 12 px');
    });
    /** Schein-Briefkasten wie nexuschat.php (inkl. 9.9 blob_del, wait_*, block) – sieht nur Chiffretext; link[uid] = false → Verknüpfung verfallen */
    function mailbox() {
        const E = require('../backend/e2ee');
        const st = { devs: {}, opks: {}, inbox: [], blobs: {}, seen: [], wait: [], blocks: [], link: {}, nid: 1 };
        st.srv = http.createServer((req, res) => {
            let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
                const a = new URL(req.url, 'http://x').searchParams.get('a'), in_ = JSON.parse(body), me = in_.token.slice(4);
                st.seen.push(body);
                const out = o => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
                const devsOf = u => Object.entries(st.devs).filter(([, d]) => d.uid === u);
                const blocked = (owner, who) => st.blocks.some(b => b.owner === owner && b.blocked === who);
                // gn = GhostNode-Konto des Tokens beim (letzten) Veröffentlichen (wie chat_devices.gn_uid); link[uid] === true = über GhostNode verbunden
                const waitDevs = u => { const w = st.wait.find(x => x.from === me && x.to === u && x.state === 'ok' && st.link[u] !== false); return w ? devsOf(u).filter(([, d]) => d.gn === 'gn:' + u) : []; };
                const devsFor = u => (in_.wait ? waitDevs(u) : devsOf(u));
                if (a === 'publish') { const id = E.deviceId(in_.ik_sig); st.devs[id] = st.devs[id] || { uid: me, created: 1700000000 }; Object.assign(st.devs[id], { ik_dh: in_.ik_dh, ik_sig: in_.ik_sig, spk: in_.spk, gn: st.link[me] === true ? 'gn:' + me : 0 }); st.opks[id] = (st.opks[id] || []).concat(in_.opks || []); return out({ device: id, opks: st.opks[id].length }); }
                if (a === 'devices') return out({ devices: devsFor(in_.uid).map(([id, d]) => ({ device: id, ik_dh: d.ik_dh, ik_sig: d.ik_sig, created: d.created })) });
                if (a === 'bundles') return out({ bundles: devsFor(in_.uid).filter(([id]) => !(in_.skip || []).includes(id)).map(([id, d]) => ({ device: id, ik_dh: d.ik_dh, ik_sig: d.ik_sig, spk: d.spk, opk: (st.opks[id] || []).shift() || null })) });
                if (a === 'send') { for (const m of in_.msgs) if (!blocked(m.to, me)) st.inbox.push({ id: st.nid++, to: m.dev, from: me, from_dev: in_.device, body: m.body, at: Math.floor(Date.now() / 1000) }); return out({ ok: in_.msgs.length }); }
                if (a === 'fetch') return out({ msgs: st.inbox.filter(m => m.to === in_.device).map(m => ({ id: m.id, from: m.from, from_dev: m.from_dev, body: m.body, at: m.at })), opks: (st.opks[in_.device] || []).length });
                if (a === 'ack') { for (const id of in_.ids) { const k = st.inbox.findIndex(m => m.id === id && m.to === in_.device); if (k >= 0) st.inbox.splice(k, 1); } return out({ ok: true }); }
                if (a === 'blob_put') { const id = crypto.randomBytes(16).toString('hex'); st.blobs[id] = { data: Buffer.from(in_.data, 'base64'), allow: in_.allow.concat([me]), owner: me }; return out({ id }); }
                if (a === 'blob_get') { const b = st.blobs[in_.id]; if (!b || !b.allow.includes(me)) return out({ error: 'nicht gefunden' }); res.setHeader('Content-Type', 'application/octet-stream'); return res.end(b.data); }
                if (a === 'blob_del') { const b = st.blobs[in_.id]; if (!b || b.owner !== me) return out({ error: 'Datei nicht gefunden.' }); delete st.blobs[in_.id]; return out({ ok: true }); }
                if (a === 'wait_put') {
                    if (devsOf(in_.to).length) return out({ ready: true });
                    if (!st.wait.some(w => w.from === me && w.to === in_.to)) st.wait.push({ from: me, to: in_.to, state: blocked(in_.to, me) ? 'no' : 'wait', expires: Math.floor(Date.now() / 1000) + 30 * 86400 });
                    return out({ ok: true, expires: Math.floor(Date.now() / 1000) + 30 * 86400 });
                }
                if (a === 'wait_status') {
                    st.wait = st.wait.filter(w => !(w.state === 'ok' && st.link[w.to] === false));   // übernommene Verknüpfung → verfällt
                    return out({ items: st.wait.filter(w => w.from === me).map(w => ({ to: w.to, state: w.state === 'ok' && devsOf(w.to).some(([, d]) => d.gn === 'gn:' + w.to) ? 'ready' : 'wait', expires: w.expires })) });
                }
                if (a === 'wait_inbox') { if (st.link[me] !== true) return out({ error: 'Nachrichten-Anfragen siehst du erst, wenn dein Nexus-Konto über GhostNode verbunden ist.' }); return out({ items: st.wait.filter(w => w.to === me && w.state === 'wait').map(w => ({ from: w.from, name: '', created: 1, expires: w.expires })) }); }
                if (a === 'wait_answer') {
                    if (st.link[me] !== true) return out({ error: 'GhostNode' });
                    const w = st.wait.find(x => x.from === in_.from && x.to === me);
                    if (in_.answer === 'accept') { if (!w || w.state !== 'wait') return out({ error: 'Anfrage nicht gefunden oder abgelaufen.' }); w.state = 'ok'; return out({ ok: true, msg: 'Angenommen' }); }
                    if (w) w.state = 'no';
                    if (in_.answer !== 'decline') st.blocks.push({ owner: me, blocked: in_.from, reported: in_.answer === 'report' });
                    return out({ ok: true, msg: in_.answer });
                }
                if (a === 'wait_cancel' || a === 'wait_done') { st.wait = st.wait.filter(w => !(w.from === me && w.to === in_.to)); return out({ ok: true }); }
                if (a === 'blocks') return out({ items: st.blocks.filter(b => b.owner === me).map(b => ({ uid: b.blocked, reported: b.reported })) });
                if (a === 'block') { st.blocks = st.blocks.filter(b => !(b.owner === me && b.blocked === in_.uid)); if (in_.on) st.blocks.push({ owner: me, blocked: in_.uid }); return out({ items: st.blocks.filter(b => b.owner === me).map(b => ({ uid: b.blocked })) }); }
                out({ error: 'unbekannt' });
            });
        });
        return st;
    }
    const uidOf = c => 'usr_' + c.repeat(8) + '-1111-2222-3333-444444444444';
    async function mkApp(uid) {
        const { NexusApp } = require('../backend/app');
        const { openDatabase } = require('../backend/db');
        const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-chat99-')) } });
        app.game.osc.stopListen();
        app.account.current = () => ({ token: 'tok:' + uid, account: { vrc_id: uid } });
        return app;
    }
    const webm = n => Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from('OpusHead-Testaufnahme'), crypto.randomBytes(n)]);
    const wav = () => { const b = Buffer.alloc(4000); b.write('RIFF', 0, 'latin1'); b.write('WAVE', 8, 'latin1'); return b; };

    test('9.9 Sprach-Nachricht: Krypto-Bausteine – Rundreise, Hash, manipuliert abgelehnt, falscher Schlüssel, Wellenform', () => {
        const CV = require('../backend/chatvoice');
        const audio = webm(5000);
        const { ct, meta } = CV.seal(audio);
        assert.ok(!ct.includes(audio.subarray(4, 30)), 'Chiffretext enthält keinen Klartext');
        assert.ok(CV.open(ct, meta).equals(audio), 'Rundreise');
        const bad = Buffer.from(ct); bad[10] ^= 1;
        assert.throws(() => CV.open(bad, meta), /Prüfsumme/, 'getauschter Chiffretext fällt am Hash auf');
        assert.throws(() => CV.open(bad, Object.assign({}, meta, { h: crypto.createHash('sha256').update(bad).digest('hex') })), /auth|Unsupported/i, 'auch mit passendem Hash: GCM lehnt ab');
        assert.throws(() => CV.open(ct, Object.assign({}, meta, { k: crypto.randomBytes(32).toString('base64') })), /auth|Unsupported/i, 'Dritte ohne Schlüssel lesen nichts');
        assert.throws(() => CV.open(ct, Object.assign({}, meta, { v: 2 })), /Format/, 'Formatversion gebunden');
        // AAD: dieselben Bytes als Chat-Bild (ohne AAD) entschlüsseln geht nicht
        const d = crypto.createDecipheriv('aes-256-gcm', Buffer.from(meta.k, 'base64'), Buffer.from(meta.n, 'base64')); d.setAuthTag(ct.subarray(ct.length - 16));
        assert.throws(() => Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]), /auth|Unsupported/i, 'an „NexusVoice-v1“ gebunden');
        assert.strictEqual(Buffer.from(CV.wave(Array.from({ length: 100 }, (_, i) => i * 3)), 'base64').length, 64, 'Wellenform höchstens 64 Werte');
        assert.strictEqual(CV.clean({ v: 1, b: 'x' }), null, 'kaputte Metadaten verworfen');
        assert.strictEqual(CV.sniff(Buffer.from('OggS....')), 'audio/ogg');
    });

    test('9.9 Sprach-Nachricht: E2E über den Briefkasten – Empfänger hört, Server/Dritte nicht, manipuliert → 422, Löschen, Ablauf, Panik, Transkript lokal', async () => {
        const st = mailbox();
        await new Promise(r => st.srv.listen(0, '127.0.0.1', r));
        process.env.NEXUS_CHAT_BASE = 'http://127.0.0.1:' + st.srv.address().port;
        const A = uidOf('a'), B = uidOf('b'), C = uidOf('c');
        const a = await mkApp(A), b = await mkApp(B), c = await mkApp(C);
        try {
            for (const x of [a, b, c]) await x.post({ act: 'chat_list' }, {});
            const audio = webm(3000);
            await assert.rejects(a.post({ act: 'chat_voice', uid: B, dur: '4000' }, { file: { buffer: Buffer.from('kein audio'.repeat(20)) } }), /WebM|Ogg/);
            await assert.rejects(a.post({ act: 'chat_voice', uid: B, dur: '130000' }, { file: { buffer: audio } }), /2 Minuten/);
            let ra = await a.post({ act: 'chat_voice', uid: B, dur: '4200', wave: [1, 50, 200, 255, 9] }, { file: { buffer: audio } });
            const mine = ra.messages.find(m => m.voice);
            assert.ok(mine && mine.voice.d === 4200 && mine.voice.m === 'audio/webm' && Buffer.from(mine.voice.w, 'base64').length === 5, 'eigene Nachricht mit Dauer + Wellenform');
            assert.ok(ra.voice && ra.voice.max_ms === 120000 && ra.voice.blocked === false);
            const id = mine.voice.b, blob = st.blobs[id];
            assert.ok(blob && !blob.data.includes(audio.subarray(4, 40)), 'Server hat nur Chiffretext');
            assert.ok(!st.seen.some(x => x.includes(mine.voice.k)), 'Schlüssel nie beim Server (nur in der E2E-Nachricht)');
            const rb = await b.post({ act: 'chat_open', uid: A }, {});
            const got = rb.messages.find(m => m.voice);
            assert.ok(got && got.voice.h === mine.voice.h, 'Empfänger hat Schlüssel + Hash');
            let p = await b.chat.voice.play(A + ':' + got.id);
            assert.strictEqual(p.status, 200); assert.ok(Buffer.from(p.body).equals(audio), 'Empfänger hört das Original'); assert.strictEqual(p.headers['Content-Type'], 'audio/webm');
            assert.strictEqual(p.headers['X-Content-Type-Options'], 'nosniff');
            b.chat.voice.cache.clear(); b.chat.patchMsg(A, got.id, x => { x.voice.m = 'audio/ogg'; });
            assert.strictEqual((await b.chat.voice.play(A + ':' + got.id)).status, 422, 'entschlüsselt, aber Format passt nicht zur Angabe → 422');
            b.chat.patchMsg(A, got.id, x => { x.voice.m = 'audio/webm'; });
            assert.strictEqual((await c.chat.voice.play(A + ':' + got.id)).status, 404, 'Dritte: keine Nachricht, kein Zugriff');
            // manipulierter Chiffretext beim Server → abgelehnt
            b.chat.voice.cache.clear();
            const orig = Buffer.from(blob.data); blob.data[20] ^= 0xff;
            assert.strictEqual((await b.chat.voice.play(A + ':' + got.id)).status, 422, 'manipuliert → 422');
            blob.data = orig;
            // Transkript nur lokal (whisper.cpp erzwungen), Ergebnis bleibt auf dem Gerät
            let over = null;
            const other = () => path.join(b.chat.voice.tmpDir(), 'nexus-speech-anderes-transkript.wav');   // läuft gerade parallel – darf nicht gelöscht werden
            b.speech.recognize = async (w, o) => { over = o; fs.writeFileSync(other(), w); const f = path.join(o.tmpdir, 'nexus-speech-test.wav'); fs.writeFileSync(f, w); fs.rmSync(f); return { text: ' Hallo [BLANK_AUDIO] Welt ' }; };
            b.mobile = false;
            const tx = await b.post({ act: 'chat_voice_tx', uid: A, ref: got.id }, { file: { buffer: wav() } });
            assert.strictEqual(tx.text, 'Hallo Welt'); assert.strictEqual(over.engine, 'local', 'nie Cloud');
            assert.ok(over.tmpdir.startsWith(b.tools.userData), 'Transkript-WAV im App-Datenordner');
            assert.ok(fs.existsSync(other()), 'fremde (parallele) Transkript-Datei bleibt liegen');
            assert.strictEqual((await b.post({ act: 'chat_open', uid: A }, {})).messages.find(m => m.voice).voice.tx, 'Hallo Welt');
            assert.ok(!st.seen.some(x => x.includes('Hallo Welt')), 'Transkript nie beim Server');
            await assert.rejects(b.post({ act: 'chat_voice_tx', uid: A, ref: got.id }, { file: { buffer: Buffer.alloc(2000) } }), /fehlt/);
            // Panik / Privat-Modus: keine Aufnahme, keine Wiedergabe, kein Transkript; Speicher geleert
            await b.chat.voice.play(A + ':' + got.id); assert.ok(b.chat.voice.cache.size > 0);
            const g0 = (await b.post({ act: 'chat_voice_state' }, {})).gen;
            b.nsfw.panicActive = () => true;
            b.captureBlock(true);
            const vs = await b.post({ act: 'chat_voice_state' }, {});
            assert.ok(vs.blocked && vs.gen === g0 + 1, 'Oberfläche erkennt Panik von außen (blocked + Zähler)');
            assert.ok(!fs.existsSync(other()), 'nach Panik: alle Transkript-Dateien weg');
            assert.strictEqual((await b.post({ act: 'chat_state' }, {})).voice_blocked, true);
            assert.strictEqual(b.chat.voice.cache.size, 0, 'Panik leert entschlüsselte Aufnahmen');
            assert.strictEqual((await b.chat.voice.play(A + ':' + got.id)).status, 423, 'Panik: Wiedergabe aus');
            await assert.rejects(b.post({ act: 'chat_voice', uid: A, dur: '1000' }, { file: { buffer: webm(100) } }), /Panik/, 'Panik: keine Aufnahme');
            await assert.rejects(b.post({ act: 'chat_voice_tx', uid: A, ref: got.id }, { file: { buffer: wav() } }), /Panik/);
            assert.strictEqual((await b.post({ act: 'chat_open', uid: A }, {})).voice.blocked, true);
            b.nsfw.panicActive = () => false;
            assert.strictEqual((await b.chat.voice.play(A + ':' + got.id)).status, 200, 'nach Entwarnung wieder');
            // Ablauf beim Server (30 Tage) → nicht mehr abspielbar
            ra = await a.post({ act: 'chat_voice', uid: B, dur: '1000' }, { file: { buffer: webm(200) } });
            const v2 = ra.messages.filter(m => m.voice).pop();
            delete st.blobs[v2.voice.b];
            await b.post({ act: 'chat_open', uid: A }, {});
            assert.strictEqual((await b.chat.voice.play(A + ':' + v2.id)).status, 404, 'abgelaufen → 404');
            // Löschen: Nachricht weg bei beiden, Chiffretext sofort weg beim Server, entschlüsselte Daten beim Empfänger aus dem Speicher
            await b.chat.voice.play(A + ':' + got.id); assert.ok(b.chat.voice.cache.has(id));
            await a.post({ act: 'chat_delete', uid: B, ref: mine.id }, {});
            assert.ok(!st.blobs[id], 'blob_del beim Löschen');
            const del = (await b.post({ act: 'chat_open', uid: A }, {})).messages.find(m => m.id === mine.id);
            assert.ok(del.deleted && !del.voice, 'Empfänger: gelöscht, Schlüssel weg');
            assert.ok(!b.chat.voice.cache.has(id), 'Empfänger: entschlüsselte Aufnahme aus dem Speicher');
            assert.strictEqual((await b.chat.voice.play(A + ':' + mine.id)).status, 404);
            // Antwort auf Sprach-Nachricht zitiert „🎙“
            const v3 = (await a.post({ act: 'chat_voice', uid: B, dur: '900' }, { file: { buffer: webm(100) } })).messages.filter(m => m.voice).pop();
            const rr = await a.post({ act: 'chat_reply', uid: B, ref: v3.id, text: 'ok' }, {});
            assert.ok(/🎙/.test(rr.messages.pop().reply.text));
        } finally { for (const x of [a, b, c]) x.tools.stop(); delete process.env.NEXUS_CHAT_BASE; st.srv.close(); }
    });

    test('9.9 Personen ohne Nexus: Inhalt bleibt auf dem Gerät, Zustellung nur nach Annahme mit Nachweis, Ablehnen/Blockieren, Ablauf, Limits', async () => {
        const st = mailbox();
        await new Promise(r => st.srv.listen(0, '127.0.0.1', r));
        process.env.NEXUS_CHAT_BASE = 'http://127.0.0.1:' + st.srv.address().port;
        const A = uidOf('a'), C = uidOf('c'), D = uidOf('d'), M = uidOf('e');
        const a = await mkApp(A), m = await mkApp(M);
        let c = null, d = null;
        try {
            await a.post({ act: 'chat_list' }, {}); await m.post({ act: 'chat_list' }, {});
            // C hat noch kein Nexus/kein Gerät
            let o = await a.post({ act: 'chat_open', uid: C }, {});
            assert.strictEqual(o.ready, false); assert.strictEqual(o.can_wait, true, 'Text darf warten');
            let r = await a.post({ act: 'chat_send', uid: C, text: 'Hallo C, GEHEIM-1' }, {});
            const q1 = r.messages.find(x => x.text === 'Hallo C, GEHEIM-1');
            assert.ok(q1 && q1.wait === 1, 'lokal als „wartet“ markiert');
            assert.deepStrictEqual(st.wait.map(w => [w.from, w.to, w.state]), [[A, C, 'wait']], 'Server: nur „A wartet auf C“');
            assert.ok(!st.seen.some(x => x.includes('GEHEIM')), 'Inhalt nie beim Server');
            await a.post({ act: 'chat_send', uid: C, text: 'zweite GEHEIM-2' }, {});
            r = await a.post({ act: 'chat_send', uid: C, text: 'dritte' }, {});
            const q3 = r.messages.find(x => x.text === 'dritte');
            await a.post({ act: 'chat_edit', uid: C, ref: q3.id, text: 'dritte (bearbeitet)' }, {});
            r = await a.post({ act: 'chat_delete', uid: C, ref: (r.messages.find(x => x.text === 'zweite GEHEIM-2')).id }, {});
            assert.strictEqual(r.waiting.count, 2, 'Bearbeiten/Löschen wartender Nachrichten nur lokal');
            await assert.rejects(a.post({ act: 'chat_img', uid: C, text: '' }, { file: { buffer: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), crypto.randomBytes(50)]) } }), /nur Textnachrichten/);
            await assert.rejects(a.post({ act: 'chat_voice', uid: C, dur: '1000' }, { file: { buffer: webm(100) } }), /nur Textnachrichten/);
            assert.ok(!Object.keys(st.blobs).length, 'kein Chiffretext für Wartende liegen gelassen');
            // Abruf: wartet → nichts passiert
            assert.strictEqual((await a.post({ act: 'chat_wait_tick' }, {})).sent, 0);
            // C richtet Nexus ein, aber ohne GhostNode-Nachweis: sieht keine Anfrage, kann nicht annehmen, bekommt nichts
            c = await mkApp(C);
            st.link[C] = 'alt';
            let lc = await c.post({ act: 'chat_list', poll: '1' }, {});
            const c2 = await mkApp(C); await c2.post({ act: 'chat_list' }, {});   // zweites Gerät von C, nur über altes Token (ohne GhostNode) angemeldet
            const c2dev = Object.keys(st.devs).find(k => st.devs[k].uid === C && k !== Object.keys(st.devs).find(x => st.devs[x].uid === C));
            assert.deepStrictEqual(lc.requests, []); assert.ok(/GhostNode/.test(lc.requests_error), 'Hinweis: über GhostNode verbinden');
            await assert.rejects(c.post({ act: 'chat_request_answer', from: A, answer: 'accept' }, {}), /GhostNode/);
            assert.strictEqual((await a.post({ act: 'chat_wait_tick' }, {})).sent, 0, 'Gerät allein reicht nicht – erst Annahme');
            assert.strictEqual(st.inbox.length, 0);
            // jetzt über GhostNode verbunden → Anfrage sichtbar, annehmen → A stellt E2E zu
            st.link[C] = true;
            const req = await c.post({ act: 'chat_requests' }, {});
            assert.deepStrictEqual(req.items.map(x => x.from), [A]);
            assert.ok(!JSON.stringify(req).includes('Hallo'), 'Anfrage zeigt keinen Inhalt');
            await c.post({ act: 'chat_request_answer', from: A, answer: 'accept' }, {});
            const t = await a.post({ act: 'chat_wait_tick' }, {});
            assert.strictEqual(t.sent, 2, 'nach Annahme: zugestellt');
            assert.ok(!st.seen.some(x => x.includes('GEHEIM')), 'auch beim Zustellen nur Chiffretext');
            assert.ok(c2dev && !st.inbox.some(m => m.to === c2dev), 'Gerät ohne GhostNode-Nachweis bekommt keine Warte-Nachrichten');
            c2.tools.stop();
            const oc = await c.post({ act: 'chat_open', uid: A }, {});
            assert.deepStrictEqual(oc.messages.filter(x => !x.sys).map(x => x.text), ['Hallo C, GEHEIM-1', 'dritte (bearbeitet)'], 'Empfänger liest in Reihenfolge (E2E)');
            o = await a.post({ act: 'chat_open', uid: C }, {});
            assert.ok(o.messages.every(x => !x.wait) && o.waiting === null && !st.wait.length, 'Absender: zugestellt, Eintrag erledigt');
            // übernommene Verknüpfung: angenommen, aber die VRChat-ID hängt jetzt woanders → Server lässt den Eintrag verfallen → nichts zugestellt
            await a.post({ act: 'chat_send', uid: D, text: 'an D' }, {});
            d = await mkApp(D); st.link[D] = true; await d.post({ act: 'chat_list' }, {});
            // (D hat inzwischen ein Gerät → neuer Text an D ginge normal; der alte wartet auf Annahme)
            await d.post({ act: 'chat_request_answer', from: A, answer: 'accept' }, {});
            st.link[D] = false;
            const inboxBefore = st.inbox.length;
            assert.strictEqual((await a.post({ act: 'chat_wait_tick' }, {})).sent, 0);
            assert.strictEqual(st.inbox.length, inboxBefore, 'übernommene Verknüpfung erhält nichts');
            const od = await a.post({ act: 'chat_open', uid: D }, {});
            assert.strictEqual(od.messages.find(x => x.text === 'an D').waitFail, 'expired', 'Absender: nicht zugestellt');
            // ablehnen / blockieren / melden (Empfänger E über GhostNode)
            const E_ = uidOf('f');
            await m.post({ act: 'chat_send', uid: E_, text: 'Spam' }, {});
            const e = await mkApp(E_); st.link[E_] = true; await e.post({ act: 'chat_list' }, {});
            await e.post({ act: 'chat_request_answer', from: M, answer: 'report', note: 'nervt' }, {});
            assert.ok(st.blocks.some(b => b.owner === E_ && b.blocked === M && b.reported), 'gemeldet + blockiert');
            assert.strictEqual((await m.post({ act: 'chat_wait_tick' }, {})).sent, 0, 'blockiert → nie zugestellt');
            assert.ok((await m.post({ act: 'chat_open', uid: E_ }, {})).messages[0].wait === 1, 'Absender erfährt nichts (wartet bis Ablauf)');
            assert.deepStrictEqual((await e.post({ act: 'chat_blocks' }, {})).items.map(x => x.uid), [M]);
            assert.deepStrictEqual((await e.post({ act: 'chat_block', uid: M, on: '0' }, {})).items, [], 'aufheben');
            e.tools.stop();
            // Ablauf nach 30 Tagen (lokal)
            const F = uidOf('9');
            await a.post({ act: 'chat_send', uid: F, text: 'alt' }, {});
            const q = a.chat.wait.q(); q[F].expires = Date.now() - 1; a.chat.wait.saveQ(q);
            await a.post({ act: 'chat_wait_tick' }, {});
            assert.strictEqual((await a.post({ act: 'chat_open', uid: F }, {})).messages[0].waitFail, 'expired', 'nach 30 Tagen: nicht zugestellt');
            // zurückziehen
            const G = uidOf('8');
            await a.post({ act: 'chat_send', uid: G, text: 'weg' }, {});
            const og = await a.post({ act: 'chat_wait_cancel', uid: G }, {});
            assert.strictEqual(og.messages[0].waitFail, 'cancel'); assert.ok(!st.wait.some(w => w.to === G));
            // Limit: höchstens 20 wartende je Person
            const H = uidOf('7');
            for (let i = 0; i < 20; i++) await a.post({ act: 'chat_send', uid: H, text: 'n' + i }, {});
            await assert.rejects(a.post({ act: 'chat_send', uid: H, text: 'zu viel' }, {}), /Höchstens 20/);
            // Normale Nachrichten bleiben unverändert: Empfänger mit Gerät → sofort E2E, kein Warte-Eintrag
            const n0 = st.wait.length;
            await m.post({ act: 'chat_send', uid: A, text: 'normal' }, {});
            assert.strictEqual(st.wait.length, n0);
            assert.ok((await a.post({ act: 'chat_open', uid: M }, {})).messages.some(x => x.text === 'normal'));
        } finally { for (const x of [a, m, c, d]) if (x) x.tools.stop(); delete process.env.NEXUS_CHAT_BASE; st.srv.close(); }
    });

    test('Wartende Nachrichten: Löschen und Bearbeiten, nachdem die Person inzwischen ein Gerät hat – es geht nie der alte Inhalt hinaus', async () => {
        const st = mailbox();
        await new Promise(r => st.srv.listen(0, '127.0.0.1', r));
        process.env.NEXUS_CHAT_BASE = 'http://127.0.0.1:' + st.srv.address().port;
        const A = uidOf('a'), C = uidOf('c');
        const a = await mkApp(A);
        let c = null;
        try {
            await a.post({ act: 'chat_list' }, {});
            await a.post({ act: 'chat_send', uid: C, text: 'GEHEIM-weg' }, {});
            const r = await a.post({ act: 'chat_send', uid: C, text: 'GEHEIM-alt' }, {});
            const id = t => r.messages.find(x => x.text === t).id;
            c = await mkApp(C); st.link[C] = true; await c.post({ act: 'chat_list' }, {});
            await c.post({ act: 'chat_request_answer', from: A, answer: 'accept' }, {});
            // noch nichts zugestellt (kein Abruf) → die Steuernachrichten gehen normal hinaus, die Warteschlange zieht mit
            await a.post({ act: 'chat_delete', uid: C, ref: id('GEHEIM-weg') }, {});
            await a.post({ act: 'chat_edit', uid: C, ref: id('GEHEIM-alt'), text: 'KORRIGIERT' }, {});
            assert.strictEqual((await a.post({ act: 'chat_wait_tick' }, {})).sent, 1);
            const oc = await c.post({ act: 'chat_open', uid: A }, {});
            assert.deepStrictEqual(oc.messages.filter(x => !x.sys && !x.deleted).map(x => x.text), ['KORRIGIERT']);
            assert.ok(!JSON.stringify(oc.messages).includes('GEHEIM'));
        } finally { for (const x of [a, c]) if (x) x.tools.stop(); delete process.env.NEXUS_CHAT_BASE; st.srv.close(); }
    });

    test('Wartende Nachrichten: während der Zustellung gelöscht – die Löschung geht erst danach hinaus, hängt die Zustellung, wird nicht gewartet', async () => {
        const st = mailbox();
        await new Promise(r => st.srv.listen(0, '127.0.0.1', r));
        process.env.NEXUS_CHAT_BASE = 'http://127.0.0.1:' + st.srv.address().port;
        const A = uidOf('a'), C = uidOf('c'), D = uidOf('d');
        const a = await mkApp(A), others = [];
        try {
            await a.post({ act: 'chat_list' }, {});
            const real = a.chat.call.bind(a.chat);
            let hold = null, held = 0;
            a.chat.call = async (x, ...rest) => { const h = hold; if (x === 'send' && h) { hold = null; held++; await h; } return real(x, ...rest); };
            const pause = ms => new Promise(r => setTimeout(r, ms));
            for (const [who, hangs] of [[C, false], [D, true]]) {
                const r = await a.post({ act: 'chat_send', uid: who, text: 'GEHEIM' }, {});
                const ref = r.messages.find(x => x.text === 'GEHEIM').id;
                const p = await mkApp(who); others.push(p); st.link[who] = true; await p.post({ act: 'chat_list' }, {});
                await p.post({ act: 'chat_request_answer', from: A, answer: 'accept' }, {});
                let release;
                hold = new Promise(f => { release = f; });
                const n = held, tick = a.post({ act: 'chat_wait_tick' }, {});
                for (let i = 0; i < 200 && held === n; i++) await pause(10);
                assert.strictEqual(held, n + 1, 'Zustellung läuft');
                a.chat.wait.settleMs = hangs ? 50 : 5000;
                const del = a.post({ act: 'chat_delete', uid: who, ref }, {});
                if (hangs) { await del; release(); await tick; await pause(300); }   // hängt nicht; die Löschung folgt nach der Zustellung noch einmal
                else { await pause(100); release(); await tick; await del; }
                const o = await p.post({ act: 'chat_open', uid: A }, {});
                assert.ok(o.messages.some(x => x.deleted), 'angekommen und gelöscht');
                assert.ok(!JSON.stringify(o.messages).includes('GEHEIM'), hangs ? 'hängende Zustellung' : 'laufende Zustellung');
            }
        } finally { for (const x of [a, ...others]) x.tools.stop(); delete process.env.NEXUS_CHAT_BASE; st.srv.close(); }
    });

    test('Löschen leert die Zitate der Nachricht im Verlauf, auch beim Empfänger', async () => {
        const st = mailbox();
        await new Promise(r => st.srv.listen(0, '127.0.0.1', r));
        process.env.NEXUS_CHAT_BASE = 'http://127.0.0.1:' + st.srv.address().port;
        const A = uidOf('a'), C = uidOf('c');
        const a = await mkApp(A), c = await mkApp(C);
        try {
            await a.post({ act: 'chat_list' }, {}); await c.post({ act: 'chat_list' }, {});
            const id = (await a.post({ act: 'chat_send', uid: C, text: 'GEHEIM' }, {})).messages[0].id;
            await c.post({ act: 'chat_open', uid: A }, {}); await c.post({ act: 'chat_list', poll: '1' }, {});
            await c.post({ act: 'chat_send', uid: A, text: 'dazu', reply: JSON.stringify({ id }) }, {});
            const reply = app => app.chat.apply(app === a ? C : A, { t: 'msg', id: 'q' + id.slice(1), text: 'Zitat', at: Date.now(), reply: { id, text: 'GEHEIM' } }, false);
            reply(a); reply(c);
            const all = app => JSON.stringify(app.chat.convs()[app === a ? C : A]);
            assert.ok(all(c).includes('"text":"GEHEIM","me"'), 'vorher zitiert');
            await a.post({ act: 'chat_delete', uid: C, ref: id }, {});
            await c.post({ act: 'chat_list', poll: '1' }, {});
            assert.ok(!all(a).includes('GEHEIM'), 'eigener Verlauf');
            assert.ok(!all(c).includes('GEHEIM'), 'beim Empfang');
            c.chat.apply(A, { t: 'msg', id: 'z' + id.slice(1), text: 'spät', at: Date.now(), reply: { id, text: 'GEHEIM' } }, false);
            assert.ok(!all(c).includes('GEHEIM'), 'später eintreffendes Zitat bleibt leer');
        } finally { for (const x of [a, c]) x.tools.stop(); delete process.env.NEXUS_CHAT_BASE; st.srv.close(); }
    });

    test('Wartende Nachrichten: Antwort verloren, dann offline gelöscht oder bearbeitet → Fehler, Nachricht bleibt stehen (auch nach Neustart)', async () => {
        const st = mailbox();
        await new Promise(r => st.srv.listen(0, '127.0.0.1', r));
        process.env.NEXUS_CHAT_BASE = 'http://127.0.0.1:' + st.srv.address().port;
        const A = uidOf('a'), apps = [];
        try {
            const a = await mkApp(A); apps.push(a);
            await a.post({ act: 'chat_list' }, {});
            const { ChatWait } = require('../backend/chatwait'), real = a.chat.call.bind(a.chat);
            let mode = '';
            a.chat.call = async (x, ...rest) => {
                if (mode === 'offline') throw new Error('offline');
                const res = await real(x, ...rest);
                if (mode === 'lost' && x === 'send') throw new Error('Antwort verloren');
                return res;
            };
            let i = 0;
            for (const act of ['chat_delete', 'chat_edit']) for (const restart of [false, true]) {
                const who = uidOf(String(++i)), label = act + (restart ? ' nach Neustart' : '');
                const ref = (await a.post({ act: 'chat_send', uid: who, text: 'ALT' }, {})).messages[0].id;
                const p = await mkApp(who); apps.push(p); st.link[who] = true; await p.post({ act: 'chat_list' }, {});
                await p.post({ act: 'chat_request_answer', from: A, answer: 'accept' }, {});
                mode = 'lost';
                await a.post({ act: 'chat_wait_tick' }, {}).catch(() => {});
                if (restart) a.chat.wait = new ChatWait(a.chat);
                mode = 'offline';
                await assert.rejects(a.post({ act, uid: who, ref, text: 'NEU' }, {}), /offline/, label);
                mode = '';
                const m = a.chat.convs()[who].find(x => x.id === ref);
                assert.deepStrictEqual([m.text, !!m.deleted], ['ALT', false], label + ': bleibt stehen');
                if (act === 'chat_delete') assert.ok(!m.wait, label);
                await a.post({ act: 'chat_wait_tick' }, {});
                const o = await p.post({ act: 'chat_open', uid: A }, {});
                assert.deepStrictEqual(o.messages.filter(x => !x.sys).map(x => x.text), ['ALT'], label + ': Empfänger');
            }
            // nie versucht: die Änderung geht auch offline, ohne Fehler
            const who = uidOf('9');
            const ref = (await a.post({ act: 'chat_send', uid: who, text: 'ALT' }, {})).messages[0].id;
            mode = 'offline';
            await a.chat.control(who, { t: 'del', ref });
            assert.ok(a.chat.convs()[who][0].deleted);
        } finally { for (const x of apps) x.tools.stop(); delete process.env.NEXUS_CHAT_BASE; st.srv.close(); }
    });

    test('Wartende Nachrichten: Bearbeiten bei hängender Zustellung – der Empfänger zeigt den neuen Text', async () => {
        const st = mailbox();
        await new Promise(r => st.srv.listen(0, '127.0.0.1', r));
        process.env.NEXUS_CHAT_BASE = 'http://127.0.0.1:' + st.srv.address().port;
        const A = uidOf('a'), C = uidOf('c');
        const a = await mkApp(A), c = await mkApp(C);
        try {
            await a.post({ act: 'chat_list' }, {});
            const ref = (await a.post({ act: 'chat_send', uid: C, text: 'ALT' }, {})).messages[0].id;
            st.link[C] = true; await c.post({ act: 'chat_list' }, {});
            await c.post({ act: 'chat_request_answer', from: A, answer: 'accept' }, {});
            const real = a.chat.call.bind(a.chat), pause = ms => new Promise(r => setTimeout(r, ms));
            let release, held = false;
            const hold = new Promise(f => { release = f; });
            a.chat.call = async (x, ...rest) => { if (x === 'send' && !held) { held = true; await hold; } return real(x, ...rest); };
            const tick = a.post({ act: 'chat_wait_tick' }, {});
            for (let i = 0; i < 200 && !held; i++) await pause(10);
            a.chat.wait.settleMs = 50;
            await a.post({ act: 'chat_edit', uid: C, ref, text: 'NEU' }, {});
            release(); await tick; await pause(300);
            const o = await c.post({ act: 'chat_open', uid: A }, {});
            assert.deepStrictEqual(o.messages.filter(x => !x.sys).map(x => x.text), ['NEU']);
        } finally { for (const x of [a, c]) x.tools.stop(); delete process.env.NEXUS_CHAT_BASE; st.srv.close(); }
    });

    test('Alt-Eintrag ohne Merker, Person ohne Gerät: Löschen und Bearbeiten gehen lokal ohne Fehler (auch mit neu dazugekommener Nachricht)', async () => {
        const st = mailbox();
        await new Promise(r => st.srv.listen(0, '127.0.0.1', r));
        process.env.NEXUS_CHAT_BASE = 'http://127.0.0.1:' + st.srv.address().port;
        const a = await mkApp(uidOf('a'));
        try {
            await a.post({ act: 'chat_list' }, {});
            let i = 0;
            for (const added of [false, true]) {
                const who = uidOf(String(++i)), label = added ? 'mit neuer Nachricht' : 'nur alte';
                const send = async text => (await a.post({ act: 'chat_send', uid: who, text }, {})).messages.find(x => x.text === text).id;
                const one = await send('eins'), two = await send('zwei');
                const q = a.chat.wait.q(); delete q[who].tried; a.chat.wait.saveQ(q);   // so hat es eine ältere Version gespeichert
                const three = added ? await send('drei') : '';
                await a.post({ act: 'chat_delete', uid: who, ref: one }, {});
                await a.post({ act: 'chat_edit', uid: who, ref: two, text: 'zwei NEU' }, {});
                if (added) await a.post({ act: 'chat_delete', uid: who, ref: three }, {});
                assert.deepStrictEqual(a.chat.convs()[who].filter(x => !x.sys && !x.deleted).map(x => x.text), ['zwei NEU'], label);
                assert.deepStrictEqual(a.chat.wait.q()[who].msgs.map(x => x.text), ['zwei NEU'], label + ': Warteschlange');
            }
        } finally { a.tools.stop(); delete process.env.NEXUS_CHAT_BASE; st.srv.close(); }
    });

    test('Wartende Nachrichten: zwei Bearbeitungen bei hängender Zustellung – der letzte Text gewinnt', async () => {
        const st = mailbox();
        await new Promise(r => st.srv.listen(0, '127.0.0.1', r));
        process.env.NEXUS_CHAT_BASE = 'http://127.0.0.1:' + st.srv.address().port;
        const A = uidOf('a'), C = uidOf('c');
        const a = await mkApp(A), c = await mkApp(C);
        try {
            await a.post({ act: 'chat_list' }, {});
            const ref = (await a.post({ act: 'chat_send', uid: C, text: 'ALT' }, {})).messages[0].id;
            st.link[C] = true; await c.post({ act: 'chat_list' }, {});
            await c.post({ act: 'chat_request_answer', from: A, answer: 'accept' }, {});
            const real = a.chat.call.bind(a.chat), pause = ms => new Promise(r => setTimeout(r, ms));
            let release, held = false, slow = false;
            const hold = new Promise(f => { release = f; });
            a.chat.call = async (x, ...rest) => {
                if (x === 'send' && !held) { held = true; await hold; }
                else if (x === 'send' && slow) { slow = false; await pause(300); }   // die erste Sendung nach der Zustellung kommt verspätet an
                return real(x, ...rest);
            };
            const tick = a.post({ act: 'chat_wait_tick' }, {});
            for (let i = 0; i < 200 && !held; i++) await pause(10);
            a.chat.wait.settleMs = 50;
            await a.post({ act: 'chat_edit', uid: C, ref, text: 'NEU 1' }, {});
            await a.post({ act: 'chat_edit', uid: C, ref, text: 'NEU 2' }, {});
            slow = true;
            release(); await tick; await pause(800);
            const o = await c.post({ act: 'chat_open', uid: A }, {});
            assert.deepStrictEqual(o.messages.filter(x => !x.sys).map(x => x.text), ['NEU 2']);
        } finally { for (const x of [a, c]) x.tools.stop(); delete process.env.NEXUS_CHAT_BASE; st.srv.close(); }
    });
};
