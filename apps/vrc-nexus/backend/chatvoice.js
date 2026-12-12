'use strict';
/*
 * 9.9 Sprach-Nachrichten im Nexus-Privat-Chat – Ende-zu-Ende-verschlüsselt, eigene Umsetzung.
 *   - Aufnahme in der Oberfläche (MediaRecorder, WebM/Opus – Chromium bringt den Opus-Encoder mit; das Projekt hat keinen eigenen
 *     Opus-Encoder für Dateien, Mumble/Voice 2.0 kodiert nur Live-Pakete). Höchstens 2 Minuten.
 *   - Datei → AES-256-GCM mit Zufallsschlüssel je Nachricht (wie die Chat-Bilder aus 3.4), zusätzlich gebunden an die Formatversion
 *     (AAD „NexusVoice-v1“). Schlüssel, IV und SHA-256 des Chiffretexts stehen NUR in der E2E-Chat-Nachricht (X3DH/Double Ratchet bzw.
 *     signal-v1 bzw. Gruppen-Sender-Schlüssel – nichts Neues an Krypto). Der Server bekommt nur Chiffretext (nexuschat.php blob_put),
 *     der nach 30 Tagen oder beim Löschen der Nachricht (blob_del) verschwindet.
 *   - Beim Abspielen: Chiffretext laden → SHA-256 vergleichen (getauschte/manipulierte Datei fällt auf, bevor entschlüsselt wird) → GCM prüft.
 *   - Wellenform: in der Oberfläche aus der eigenen Aufnahme berechnet (64 Werte), reist verschlüsselt in der Nachricht mit – kein Server.
 *   - Transkript: optional, nur lokal über die vorhandene Spracherkennung (whisper.cpp, backend/speech.js) – erzwungen „local“, nie Cloud.
 *   - Panik / Privat-Modus (nsfw.panicActive): keine Aufnahme, keine Wiedergabe, kein Transkript; entschlüsselte Audio-Daten im Speicher werden verworfen.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { str, int, cut, UserError } = require('./util');

const VER = 1;
const AAD = Buffer.from('NexusVoice-v' + VER);
const MAX_BYTES = 3 * 1048576;     // 2 min Opus ≈ 0,5–1 MB; Spielraum für höhere Bitraten
const MAX_MS = 120000;
const WAVE_N = 64;
const MIMES = ['audio/webm', 'audio/ogg'];
/** Dateityp an den ersten Bytes erkennen (WebM/Matroska bzw. Ogg) – sonst '' */
const sniff = b => (b.length > 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) ? 'audio/webm' : b.subarray(0, 4).toString('latin1') === 'OggS' ? 'audio/ogg' : '';
const sha = b => crypto.createHash('sha256').update(b).digest('hex');

/** Datei verschlüsseln → { ct, meta } (meta ohne Blob-ID) */
function seal(buf) {
    const key = crypto.randomBytes(32), iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
    c.setAAD(AAD);
    const ct = Buffer.concat([c.update(buf), c.final(), c.getAuthTag()]);
    return { ct, meta: { v: VER, k: key.toString('base64'), n: iv.toString('base64'), h: sha(ct) } };
}
/** Chiffretext prüfen und entschlüsseln – wirft bei falschem Hash, falscher Version oder manipuliertem Inhalt */
function open(ct, meta) {
    if (!meta || int(meta.v) !== VER) throw new Error('Unbekanntes Format.');
    if (!Buffer.isBuffer(ct) || ct.length < 17 || sha(ct) !== str(meta.h)) throw new Error('Prüfsumme passt nicht.');
    const key = Buffer.from(str(meta.k), 'base64'), iv = Buffer.from(str(meta.n), 'base64');
    if (key.length !== 32 || iv.length !== 12) throw new Error('Schlüssel ungültig.');
    const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
    d.setAAD(AAD);
    d.setAuthTag(ct.subarray(ct.length - 16));
    return Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
}
/** Wellenform: Liste 0…255 oder Base64 → Base64 mit höchstens 64 Werten */
function wave(w) {
    let a = [];
    if (Array.isArray(w)) a = w.slice(0, WAVE_N).map(x => Math.max(0, Math.min(255, Math.round(Number(x) || 0))));
    else if (typeof w === 'string' && /^[A-Za-z0-9+/=]{0,100}$/.test(w)) a = [...Buffer.from(w, 'base64')].slice(0, WAVE_N);
    return Buffer.from(a).toString('base64');
}
/** Sprach-Metadaten aus einer (empfangenen) Nachricht säubern – null, wenn unbrauchbar */
function clean(p) {
    if (!p || typeof p !== 'object' || int(p.v) !== VER || !/^[0-9a-f]{32}$/.test(str(p.b)) || !/^[0-9a-f]{64}$/.test(str(p.h))) return null;
    if (Buffer.from(str(p.k), 'base64').length !== 32 || Buffer.from(str(p.n), 'base64').length !== 12) return null;
    return { v: VER, b: str(p.b), k: str(p.k), n: str(p.n), h: str(p.h), m: MIMES.includes(str(p.m)) ? str(p.m) : 'audio/webm',
        d: Math.max(0, Math.min(MAX_MS, int(p.d))), s: Math.max(0, int(p.s)), w: wave(p.w) };
}

class ChatVoice {
    constructor(chat) { this.chat = chat; this.cache = new Map(); this.gen = 0; this.cleanTmp(); }
    /** Ordner für die Transkript-WAV (im App-Datenordner statt im System-Temp; whisper.cpp liest nur Dateien) */
    tmpDir() { const u = this.app.tools && this.app.tools.userData; return u ? path.join(u, 'chat-voice-tmp') : ''; }
    /** übrig gebliebene Transkript-WAVs löschen (beim Start und nach Panik/Privat-Modus) */
    cleanTmp() { try { const d = this.tmpDir(); if (d && fs.existsSync(d)) for (const f of fs.readdirSync(d)) if (/^nexus-speech-.*\.wav$/.test(f)) fs.rmSync(path.join(d, f), { force: true }); } catch (e) { /* egal */ } }
    get app() { return this.chat.app; }
    /** Panik oder Privat-Modus → nichts aufnehmen, nichts abspielen */
    blocked() { try { return !!(this.app.nsfw && this.app.nsfw.panicActive()); } catch (e) { return false; } }
    why() { return 'Gesperrt: Panik oder Privat-Modus – Sprach-Nachrichten sind aus, bis du Entwarnung gibst.'; }
    /** app.captureBlock (Panik/Privat-Modus): entschlüsselte Aufnahmen sofort aus dem Speicher */
    onBlock() { this.cache.clear(); this.gen++; this.cleanTmp(); }
    /** gen zählt Panik/Privat-Ereignisse – die Oberfläche fragt das während Aufnahme/Wiedergabe ab und stoppt sofort (chat_voice_state) */
    state() { return { blocked: this.blocked(), gen: this.gen, max_ms: MAX_MS, stt: !!(this.app.speech && !this.app.mobile) }; }

    /** Aufnahme verschlüsseln, Chiffretext hochladen, Schlüssel + Hash per E2E-Nachricht schicken */
    async send(uid, file, input) {
        if (this.blocked()) throw new UserError(this.why());
        const buf = file && file.buffer ? Buffer.from(file.buffer) : null;
        if (!buf || buf.length < 64) throw new UserError('Keine Aufnahme.');
        if (buf.length > MAX_BYTES) throw new UserError('Aufnahme zu groß.');
        const mime = sniff(buf);
        if (!mime) throw new UserError('Nur WebM- oder Ogg-Aufnahmen (Opus).');
        const d = int(input && input.dur);
        if (d <= 0) throw new UserError('Aufnahme zu kurz.');
        if (d > MAX_MS + 1500) throw new UserError('Höchstens 2 Minuten.');
        const { ct, meta } = seal(buf);
        const members = this.chat.membersOf(uid);
        const up = await this.chat.call('blob_put', { data: ct.toString('base64'), allow: members });
        const voice = Object.assign({ b: str(up.id) }, meta, { m: mime, d: Math.min(MAX_MS, d), s: buf.length, w: wave(input && input.wave) });
        try { return await this.chat.send(uid, '', { voice }); }
        catch (e) { await this.chat.call('blob_del', { id: voice.b }).catch(() => {}); throw e; }   // nicht zugestellt → Chiffretext nicht liegen lassen
    }
    /** Wiedergabe: nexus.php?chvoice=<uid>:<msgid> – laden, Hash prüfen, entschlüsseln, kurz im Speicher halten */
    async play(ref) {
        if (this.blocked()) return { status: 423, headers: {}, body: '' };
        const m = this.chat.msgByRef(ref);
        if (!m || !m.voice || m.deleted) return { status: 404, headers: {}, body: '' };
        let body = this.cache.get(m.voice.b);
        if (!body) {
            const ct = await this.chat.blob(m.voice.b);
            if (!ct) return { status: 404, headers: {}, body: '' };
            try { body = open(ct, m.voice); } catch (e) { return { status: 422, headers: {}, body: '' }; }
            if (sniff(body) !== m.voice.m) return { status: 422, headers: {}, body: '' };   // entschlüsselt, aber kein WebM/Ogg wie angegeben → nicht ausliefern
            if (this.blocked()) return { status: 423, headers: {}, body: '' };
            this.cache.set(m.voice.b, body);
            if (this.cache.size > 20) this.cache.delete(this.cache.keys().next().value);
        }
        return { status: 200, headers: { 'Content-Type': m.voice.m, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }, body };
    }
    /** Transkript lokal (whisper.cpp): die Oberfläche schickt die entschlüsselte Aufnahme als WAV 16 kHz mono; Ergebnis bleibt auf dem Gerät */
    async transcribe(uid, ref, file) {
        if (this.blocked()) throw new UserError(this.why());
        if (!this.app.speech || this.app.mobile) throw new UserError('Das Transkript gibt es nur in der Windows-App (lokale Spracherkennung).');
        const m = this.chat.msgOf(uid, ref);
        if (!m.voice || m.deleted) throw new UserError('Keine Sprach-Nachricht.');
        const wav = file && file.buffer ? Buffer.from(file.buffer) : null;
        if (!wav || wav.length < 1000 || wav.subarray(0, 4).toString('latin1') !== 'RIFF' || wav.subarray(8, 12).toString('latin1') !== 'WAVE') throw new UserError('Aufnahme für das Transkript fehlt.');
        if (wav.length > 8 * 1048576) throw new UserError('Aufnahme zu lang.');
        const dir = this.tmpDir();
        if (dir) { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); }
        // nie Cloud – auch wenn in der Sprach-Erkennung OpenAI eingestellt ist. Die eigene WAV löscht speech.local nach dem Lauf selbst;
        // hier wird NICHT der ganze Ordner geleert (sonst träfe es parallel laufende Transkripte) – das passiert nur beim Start und nach Panik.
        const r = await this.app.speech.recognize(wav, Object.assign({ engine: 'local' }, dir ? { tmpdir: dir } : {}));
        if (this.blocked()) throw new UserError(this.why());   // Panik während der Erkennung → Ergebnis verwerfen
        const tx = cut(this.app.speech.clean ? this.app.speech.clean(r.text) : str(r.text), 4000);
        this.chat.patchMsg(uid, m.id, x => { if (x.voice) x.voice.tx = tx; });
        return { text: tx };
    }
}

module.exports = { ChatVoice, seal, open, clean, wave, sniff, MAX_MS, MAX_BYTES, VER };
