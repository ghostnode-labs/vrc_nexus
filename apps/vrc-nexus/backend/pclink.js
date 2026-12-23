'use strict';
/*
 * 5.2.3: Handy ↔ PC – die Android-App koppelt sich wie die Nexus Watch mit der Windows-App (gleicher Code, Werkzeuge → Nexus Watch)
 * und spricht danach direkt im Heimnetz mit ihr (http://PC:17874, Schlüssel je Gerät, nur erlaubte Aktionen – siehe watch.js PHONE_ACTS).
 * Der Schlüssel wird verschlüsselt gespeichert.
 * 9.4: Schlüssel per ECDH ausgehandelt, Anfragen signiert und verschlüsselt (lanlink.js „NXL1“) – ältere Kopplungen müssen neu gekoppelt werden.
 */
const { str, int, cut, UserError } = require('./util');
const LL = require('./lanlink');

const DEF_PORT = 17874;

class PcLink {
    constructor(app, crypt) { this.app = app; this.crypt = crypt; this.last = null; this.error = ''; }
    cfg() { try { return JSON.parse(this.app.db.setting('pclink', '{}')) || {}; } catch (e) { return {}; } }
    key() { const c = this.cfg(); try { const b = c.key ? Buffer.from(this.crypt.decrypt(c.key), 'base64') : null; return b && b.length === 32 ? b : null; } catch (e) { return null; } }
    paired() { const c = this.cfg(); return !!(c.host && c.id && this.key()); }
    status() { const c = this.cfg(); return { paired: this.paired(), legacy: !!(c.token && !c.key), host: c.host || '', port: c.port || DEF_PORT, pc: c.pc || '', error: this.paired() || !c.token ? this.error : 'Sicherheits-Update: bitte neu mit dem PC koppeln.', state: this.last }; }

    static parseAddr(s) {
        const m = /^\s*(?:https?:\/\/)?([\w.-]{1,100})(?::(\d{2,5}))?\s*$/.exec(str(s));
        if (!m) throw new UserError('Bitte die PC-Adresse eingeben (z. B. 192.168.2.10 – steht am PC unter Werkzeuge → Geräte).');
        return { host: m[1], port: Math.max(1, Math.min(65535, int(m[2]) || DEF_PORT)) };
    }
    /** ungesicherte Anfragen nur für hello/pair */
    async http(method, host, port, path, body) {
        let r;
        try {
            r = await fetch('http://' + host + ':' + port + path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(8000) });
        } catch (e) { throw new UserError('PC nicht erreichbar – gleiches WLAN? Läuft VRC Nexus mit eingeschalteter Uhr/Handy-Verbindung?'); }
        let j = {}; try { j = await r.json(); } catch (e) { j = {}; }
        if (!r.ok) throw new UserError(str(j.error) || 'Fehler ' + r.status);
        return j;
    }
    /** 9.4: signierte, verschlüsselte Anfrage an den gekoppelten PC */
    async secure(method, path, body) {
        const c = this.cfg(), key = this.key();
        if (!c.host || !c.id || !key) throw new UserError('Noch nicht mit dem PC gekoppelt.');
        try { return await LL.request('http://' + c.host + ':' + (c.port || DEF_PORT), key, c.id, method, path, body, 8000); }
        catch (e) {
            if (e.net) throw new UserError('PC nicht erreichbar – gleiches WLAN? Läuft VRC Nexus mit eingeschalteter Uhr/Handy-Verbindung?');
            if (e.status === 401 || e.status === 426) { this.error = 'Nicht mehr gekoppelt – bitte neu koppeln.'; throw new UserError(this.error); }
            throw new UserError(e.message);
        }
    }
    async pair(addr, pin) {
        const { host, port } = PcLink.parseAddr(addr);
        pin = str(pin).replace(/\s/g, '');
        if (!/^\d{6}$/.test(pin)) throw new UserError('Bitte den 6-stelligen Code vom PC eingeben.');
        const hello = await this.http('GET', host, port, '/watch/hello');
        if (hello.nexus !== 'watch') throw new UserError('Unter dieser Adresse läuft kein VRC Nexus.');
        if (int(hello.v) < 2) throw new UserError('Am PC erst VRC Nexus aktualisieren (sichere Kopplung ab 9.4).');
        const p = LL.pairStart(pin, { name: 'Handy', kind: 'phone' });
        const r = await this.http('POST', host, port, '/watch/pair', p.body);
        let done;
        try { done = p.finish(r); } catch (e) { throw new UserError(e.message); }
        this.app.db.setSetting('pclink', JSON.stringify({ host, port, id: done.id, pc: cut(str(done.info.name || r.name || hello.name), 40), key: this.crypt.encrypt(done.key.toString('base64')) }));
        this.error = '';
        await this.state().catch(() => {});
        return Object.assign(this.status(), { msg: '\uE05A Mit „' + (done.info.name || hello.name || 'PC') + '“ verbunden.' });
    }
    async state() {
        if (!this.paired()) throw new UserError('Noch nicht mit dem PC gekoppelt.');
        this.last = await this.secure('GET', '/watch/state', null);
        this.error = '';
        return this.status();
    }
    async act(act, data) {
        if (!this.paired()) throw new UserError('Noch nicht mit dem PC gekoppelt.');
        const r = await this.secure('POST', '/watch/act', { act: str(act), data: data && typeof data === 'object' ? data : {} });
        if (r.state) this.last = r.state;
        return Object.assign(this.status(), { result: r.result || {}, msg: str(r.result && r.result.msg) });
    }
    async action(act, input) {
        switch (act) {
            case 'pclink_get': return input.refresh === '1' && this.paired() ? this.state().catch(e => Object.assign(this.status(), { error: e.message })) : this.status();
            case 'pclink_pair': return this.pair(input.addr, input.pin);
            case 'pclink_unpair': this.app.db.setSetting('pclink', '{}'); this.last = null; return Object.assign(this.status(), { msg: 'Verbindung zum PC gelöst.' });
            case 'pclink_act': { let d = input.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { d = {}; } } return this.act(input.pc_act, d); }
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { PcLink, DEF_PORT };
