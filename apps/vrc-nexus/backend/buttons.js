'use strict';
/*
 * 🎛 Nexus-Knöpfe – lokale Stream-Deck-Alternative für die Android-App (Idee von Natsu).
 *   Frei belegbare Knöpfe auf mehreren Seiten, eigene Anordnung, Symbol, Text und Farbe.
 *   Seit 3.2.4 nur Aktionen ohne PC: VRChat-Status, Avatar wechseln, Freund (Selbst-Einladung / Einladung anfragen / einladen),
 *   Instanz erstellen, Bereich in der App öffnen, Anzeige-Knöpfe (Freunde online, Benachrichtigungen) – alles über die VRChat-API des Handys.
 *   Gespeichert auf dem Gerät (Datenbank → auch in Sicherungen).
 */
const crypto = require('crypto');
const { str, int, cut, UserError } = require('./util');

/* 3.2.4: Am Handy nur noch Knöpfe, die ohne PC gehen – direkt über die VRChat-API des Handys (oder in der App).
 *   Alte PC-Knöpfe (Chatbox, Eingaben, Parameter, Kamera, Medien …) werden beim Laden entfernt. */
const KINDS = {
    status: ['\uE100', 'VRChat-Status', 'VRChat'], tab: ['\uE043', 'Bereich in der App öffnen', 'App'],
};
const ONOFF = [['', 'umschalten'], ['1', 'an'], ['0', 'aus']];
const INPUTS = ['Jump', 'Voice', 'QuickMenuToggleLeft', 'QuickMenuToggleRight', 'Run', 'PanicButton', 'MoveForward', 'MoveBackward', 'LookLeft', 'LookRight', 'GrabRight', 'UseRight'];
const FRIEND_OPS = [['invite_me', 'Selbst-Einladung zu ihm/ihr'], ['request', 'Einladung anfragen'], ['invite', 'in meine Instanz einladen']];
/** API-Aktionen: Art → [Symbol, Name, Ort, Felder] */
const NX = {
    avatar: ['\uE039', 'Avatar wechseln', 'VRChat', [['avatar', 'text', 'avtr_…']]],
    friend: ['\uE039', 'Freund', 'VRChat', [['user', 'friend', ''], ['op', 'sel', FRIEND_OPS]]],
    instance_create: ['\uE03D', 'Instanz erstellen + einladen', 'VRChat', [['world', 'text', 'wrld_… oder Welt-Link'], ['type', 'sel', [['friends+', 'Freunde+'], ['friends', 'Freunde'], ['invite+', 'Einladung+'], ['invite', 'Einladung'], ['public', 'Öffentlich'], ['group', 'Gruppe']]],
        ['region', 'sel', [['eu', 'Europa'], ['us', 'USA West'], ['use', 'USA Ost'], ['jp', 'Japan']]], ['group', 'text', 'grp_… (nur bei Gruppe)']]],
    // 3.2.5: OSC über die eigene Verbindung des Handys direkt zu VRChat (Seite „📡 OSC“)
    param: ['\uE03B', 'Avatar-Parameter', 'OSC', [['name', 'text', 'Parameter-Name'], ['mode', 'sel', [['toggle', 'umschalten (an/aus)'], ['set', 'Wert setzen']]], ['ptype', 'sel', [['bool', 'Bool'], ['int', 'Int'], ['float', 'Float']]], ['value', 'text', 'Wert (bei „Wert setzen“)']]],
    param_step: ['\uE009', 'Parameter-Schritt (+/−)', 'OSC', [['name', 'text', 'Parameter-Name'], ['ptype', 'sel', [['float', 'Float'], ['int', 'Int']]], ['step', 'num', 'Schritt, z. B. 0.1 oder -1']]],
    input: ['\uE05C', 'OSC-Eingabe', 'OSC', [['name', 'sel', INPUTS.map(x => [x, x])]]],
    chatbox: ['\uE03F', 'Chatbox-Text', 'OSC', [['text', 'text', 'Text für die Chatbox, auch mit {Variablen}']]],
    clear: ['\uE001', 'Chatbox leeren', 'OSC', []],
    typing: ['\uE05A', '„tippt …“ an/aus', 'OSC', [['on', 'sel', ONOFF]]],
    scene: ['\uE06E', 'Parameter-Szene', 'OSC', [['scene', 'text', 'Name der Szene']]],
    record: ['\uE037', 'Aufnahme', 'OSC', [['op', 'sel', [['rec', 'Aufnahme starten/stoppen'], ['play', 'Abspielen/stoppen']]], ['rec', 'text', 'Aufnahme-Name (leer = letzte)']]],
    chatmods: ['\uE05E', 'Chatbox-Module', 'OSC', [['on', 'sel', ONOFF]]],
    // Anzeige-Knöpfe: Live-Werte vom Handy, Antippen öffnet den passenden Bereich
    show_friends: ['\uE03A', 'Freunde online (Anzeige)', 'Anzeige', []],
    show_notifs: ['\uE030', 'Benachrichtigungen (Anzeige)', 'Anzeige', []],
};
for (const [k, v] of Object.entries(NX)) KINDS[k] = v.slice(0, 3);
const FIELDS = Object.fromEntries(Object.entries(NX).map(([k, v]) => [k, v[3]]));
const SHOW_TAB = { show_friends: 'friends', show_notifs: 'notifs' };
const STATUSES = ['join me', 'active', 'ask me', 'busy'];
const COLORS = ['', 'cyan', 'gold', 'pink', 'green', 'red', 'violet'];
const id = () => crypto.randomBytes(5).toString('hex');
const DEF = () => ({ v: 1, cols: 3, pages: [{ id: id(), name: 'Start', buttons: [
    { id: id(), icon: '🔵', label: 'Join Me', color: 'cyan', kind: 'status', status: 'join me' },
    { id: id(), icon: '🟢', label: 'Online', color: 'green', kind: 'status', status: 'active' },
    { id: id(), icon: '🔴', label: 'Beschäftigt', color: 'red', kind: 'status', status: 'busy' },
    { id: id(), icon: '👥', label: 'Freunde online', color: '', kind: 'show_friends' },
    { id: id(), icon: '🔔', label: 'Benachrichtigungen', color: '', kind: 'show_notifs' },
    { id: id(), icon: '🫂', label: 'Community', color: 'violet', kind: 'tab', tab: 'community' },
] }] });

/** Knopf prüfen und säubern (alles kommt aus der Oberfläche) */
function clean(b) {
    const k = KINDS[str(b.kind)] ? str(b.kind) : 'status';
    // bis 3.2.3 hieß das Ziel „id“ und überschrieb die Knopf-ID → in eigenes Feld übernehmen
    if (k === 'avatar' && !b.avatar && /^avtr_/.test(str(b.id))) b = Object.assign({}, b, { avatar: b.id, id: '' });
    if (k === 'friend' && !b.user && /^usr_/.test(str(b.id))) b = Object.assign({}, b, { user: b.id, id: '' });
    const o = { id: /^[0-9a-f]{10}$/.test(str(b.id)) ? str(b.id) : id(), icon: cut(str(b.icon).trim(), 4) || KINDS[k][0], label: cut(str(b.label).trim(), 30), color: COLORS.includes(str(b.color)) ? str(b.color) : '', kind: k };
    if (k === 'status') { o.status = STATUSES.includes(str(b.status)) ? str(b.status) : 'active'; o.desc = cut(str(b.desc), 32); }
    if ((k === 'param' || k === 'param_step') && b.name !== undefined) b = Object.assign({}, b, { name: str(b.name).replace(/[^\w/\-. ]/g, '').slice(0, 64) });
    if (k === 'tab') o.tab = str(b.tab).replace(/[^\w-]/g, '').slice(0, 20) || 'home';
    for (const [n, t, x] of FIELDS[k] || []) {
        if (t === 'sel') o[n] = x.some(e => e[0] === str(b[n])) ? str(b[n]) : x[0][0];
        else if (t === 'check') o[n] = b[n] === true || b[n] === '1' || b[n] === 1;
        else if (t === 'num') o[n] = str(b[n]).replace(/[^\d.\-]/g, '').slice(0, 10);
        else if (n === 'world') { const w = /wrld_[0-9a-f-]{36}/i.exec(str(b[n])); o[n] = w ? w[0] : ''; }   // Welt-Link → ID
        else o[n] = cut(str(b[n]).replace(/[\r\n]+/g, ' ').trim(), n === 'text' || n === 'tpl' ? 200 : 64);
    }
    return o;
}

class Buttons {
    constructor(app) { this.app = app; }
    cfg() {
        let c = null;
        try { c = JSON.parse(this.app.db.setting('nx_buttons', '')); } catch (e) { c = null; }
        if (!c || !Array.isArray(c.pages) || !c.pages.length) { c = DEF(); this.app.db.setSetting('nx_buttons', JSON.stringify(c)); }   // einmal speichern → feste IDs (sonst passen Live-Werte nicht)
        for (const p of c.pages) p.buttons = (Array.isArray(p.buttons) ? p.buttons : []).filter(b => b && KINDS[b.kind]);   // alte PC-Knöpfe ausblenden
        return c;
    }
    save(input) {
        let c;
        try { c = typeof input.cfg === 'string' ? JSON.parse(input.cfg) : input.cfg; } catch (e) { throw new UserError('Ungültige Daten.'); }
        if (!c || !Array.isArray(c.pages)) throw new UserError('Ungültige Daten.');
        const out = { v: 1, cols: Math.max(2, Math.min(6, int(c.cols) || 3)),
            pages: c.pages.slice(0, 12).map(p => ({ id: /^[0-9a-f]{10}$/.test(str(p.id)) ? str(p.id) : id(), name: cut(str(p.name).trim(), 20) || 'Seite', buttons: (Array.isArray(p.buttons) ? p.buttons : []).slice(0, 48).map(clean) })) };
        if (!out.pages.length) out.pages = DEF().pages;
        this.app.db.setSetting('nx_buttons', JSON.stringify(out));
        return out;
    }
    find(bid) { for (const p of this.cfg().pages) for (const b of p.buttons) if (b.id === str(bid)) return b; return null; }
    async run(bid) {
        const b = this.find(bid);
        if (!b) throw new UserError('Knopf nicht gefunden.');
        switch (b.kind) {
            case 'status': { const r = await this.app.post({ act: 'status', status: b.status, desc: b.desc || '' }, {}); return Object.assign({ msg: '\uE00C Status: ' + b.status }, r); }
            case 'tab': return { tab: b.tab, msg: '' };
            case 'avatar': {
                if (!/^avtr_[0-9a-f-]{36}$/i.test(str(b.avatar))) throw new UserError('Ungültige Avatar-ID.');
                const r = await this.app.tools.apiAction('avatar', { id: b.avatar });
                return { msg: '\uE00C ' + (r.msg || 'Avatar gewechselt.') };
            }
            case 'friend': {
                if (!/^usr_/.test(str(b.user))) throw new UserError('Kein Freund gewählt.');
                if (b.op === 'invite') { const r = await this.app.post({ act: 'invite', id: b.user }, {}); return { msg: '\uE00C ' + (r.msg || 'Einladung verschickt.') }; }
                const r = await this.app.tools.apiAction('friend', { id: b.user, op: b.op === 'request' ? 'request' : 'invite_me' });
                return { msg: '\uE00C ' + (r.msg || 'Erledigt.') };
            }
            case 'instance_create': {
                const d = this.nxData(b), w = /wrld_[0-9a-f-]{36}/i.exec(str(d.world));
                if (!w) throw new UserError('Auf dem Knopf ist keine Welt eingetragen (wrld_… oder Welt-Link).');
                const r = await this.app.post({ act: 'instance_create', world: w[0], type: d.type || 'friends+', region: d.region || 'eu', invite_me: '1', group: str(d.group) }, {});
                return { msg: '\uE00C ' + (r.msg || 'Instanz erstellt.'), location: r.location };
            }
        }
        if (KINDS[b.kind] && KINDS[b.kind][2] === 'OSC') return this.runOsc(b);
        if (SHOW_TAB[b.kind]) return { tab: SHOW_TAB[b.kind], msg: '' };
        throw new UserError('Unbekannte Aktion.');
    }
    /** OSC-Knöpfe: über die eigene OSC-Verbindung des Handys (Spiel & OSC → Ziel-IP) */
    async runOsc(b) {
        const g = this.app.game, t = this.app.osctools, ok = m => ({ msg: '\uE00C ' + (m || b.label || KINDS[b.kind][1]) });
        const onoff = (v, cur) => v === '1' ? true : v === '0' ? false : !cur;
        switch (b.kind) {
            case 'chatbox': if (!b.text) throw new UserError('Kein Text hinterlegt.'); await g.oscSend('chatbox', { text: b.text, split: '1', sound: '1' }); if (t) t.addHist(b.text); return ok();
            case 'clear': await g.oscSend('chatbox', { clear: '1' }); return ok();
            case 'typing': await g.oscSend('typing', { on: onoff(b.on, this.typing) ? '1' : '0' }); this.typing = onoff(b.on, this.typing); return ok();
            case 'input': await g.oscSend('input', { name: b.name, value: '1', pulse: '1' }); return ok();
            case 'param': {
                if (!b.name) throw new UserError('Kein Parameter hinterlegt.');
                if (b.mode === 'toggle') { const cur = !!(g.osc.params || {})[b.name]; await g.oscSend('param', { name: b.name, type: 'bool', value: cur ? '0' : '1' }); return ok(b.name + (cur ? ' aus' : ' an')); }
                await g.oscSend('param', { name: b.name, type: b.ptype, value: b.value || (b.ptype === 'bool' ? '1' : '0') });
                return ok(b.name + ' = ' + (b.value || '0'));
            }
            case 'param_step': {
                if (!b.name) throw new UserError('Kein Parameter hinterlegt.');
                const cur = Number((g.osc.params || {})[b.name]) || 0, step = Number(b.step) || 0;
                let v = cur + step;
                v = b.ptype === 'int' ? Math.max(0, Math.min(255, Math.round(v))) : Math.max(-1, Math.min(1, Math.round(v * 1000) / 1000));
                await g.oscSend('param', { name: b.name, type: b.ptype || 'float', value: String(v) });
                g.osc.params[b.name] = v;   // nächster Schritt baut darauf auf, auch ohne Rückmeldung von VRChat
                return ok(b.name + ' = ' + v);
            }
            case 'scene': {
                const s = t.scenes().find(x => x.name.toLowerCase() === str(b.scene).toLowerCase() || x.id === b.scene);
                if (!s) throw new UserError('Szene „' + b.scene + '“ nicht gefunden.');
                const r = await t.sceneApply(s.id); return ok(s.name + ' · ' + r.n + ' Parameter');
            }
            case 'record': {
                if (b.op === 'play') {
                    const l = t.recs(), r = b.rec ? l.find(x => x.name.toLowerCase() === b.rec.toLowerCase()) : l[l.length - 1];
                    if (!r) throw new UserError('Keine Aufnahme gefunden.');
                    if (t.playing && t.playing.id === r.id) { t.stopPlay(); return ok('Wiedergabe gestoppt'); }
                    t.recPlay(r.id, 1); return ok('▶ ' + r.name);
                }
                if (t.rec) { const r = await t.recStop(); return ok('Aufnahme gespeichert (' + r.dur + ' s)'); }
                t.recStart(b.rec, 60); return ok('\uE037 Aufnahme läuft');
            }
            case 'chatmods': { const on = onoff(b.on, this.app.chatmods.cfg().on); this.app.chatmods.save({ on: on ? '1' : '0' }); return ok('Chatbox-Module ' + (on ? 'an' : 'aus')); }
        }
        throw new UserError('Unbekannte Aktion.');
    }
    /** Knopf → Daten für die API-Aktion */
    nxData(b) {
        const d = {};
        for (const [n, t] of FIELDS[b.kind] || []) {
            const v = b[n];
            if (t === 'check') d[n] = !!v;
            else if (v !== '' && v !== undefined) d[n] = v;
        }
        return d;
    }
    /** Live-Werte für Anzeige-Knöpfe der Seite (alles vom Handy, kein PC nötig) */
    async live(pid) {
        const p = this.cfg().pages.find(x => x.id === str(pid)) || this.cfg().pages[0];
        const vals = {};
        for (const b of p.buttons) {
            if (b.kind === 'show_friends') { try { vals[b.id] = String((this.app.vrc.friendList() || []).filter(f => f.state === 'online').length); } catch (e) { vals[b.id] = '–'; } }
            if (b.kind === 'show_notifs') { try { vals[b.id] = String(int(this.app.db.prepare('SELECT COUNT(*) FROM notif_log WHERE active = 1 AND seen = 0').value())); } catch (e) { vals[b.id] = '–'; } }
        }
        return { values: vals };
    }
    friends() { try { return (this.app.vrc.friendList() || []).map(f => [f.id, f.name]).slice(0, 2000); } catch (e) { return []; } }
    async action(act, input) {
        switch (act) {
            case 'btn_get': return { cfg: this.cfg(), kinds: KINDS, fields: FIELDS, statuses: STATUSES, colors: COLORS, friends: this.friends() };
            case 'btn_live': return await this.live(input.page);
            case 'btn_save': return { cfg: this.save(input), msg: input.quiet ? '' : 'Gespeichert.' };
            case 'btn_run': return await this.run(input.id);
            case 'btn_reset': this.app.db.setSetting('nx_buttons', ''); return { cfg: this.cfg(), msg: 'Auf Beispiel-Knöpfe zurückgesetzt.' };
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { Buttons, KINDS, FIELDS, clean };
