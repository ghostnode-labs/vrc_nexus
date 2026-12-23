'use strict';
/*
 * 9.4 – Nexus-Begleiter in VR: das Handmenü (eigene Umsetzung).
 * Eine Seite (renderer/hand.html, im SteamVR-Overlay an der Hand oder am Desktop als Vorschau unter Werkzeuge) mit großen Knöpfen.
 * Sie darf NUR die Aktionen aus der festen Liste ACTIONS auslösen (hm_run) – alles andere wird abgelehnt.
 *   - 🚨 Panik steht immer zuerst: Spielzeug sofort stoppen, Fernsteuerung aus, dann die volle Panik (NSFW am Konto aus, Privat-Modus …).
 *     Panik und Stopp sind nie gesperrt (auch nicht im gesperrten oder Kinder-/Jugendprofil – siehe profiles.js NEVER_BLOCK).
 *   - 18+-Einträge erscheinen nur hinter den bestehenden Sperren (Verified 18+ + Freischaltung, kein Privat-Modus, kein Kinderprofil).
 */
const { str, int, cut, UserError } = require('./util');

const STATUS = ['join me', 'active', 'ask me', 'busy'];
/** feste Liste: Kennung → [Beschreibung, braucht 18+-Freigabe] */
const ACTIONS = {
    panic: ['Panik', false], stop: ['Spielzeug stopp', false], allclear: ['Entwarnung', false], private: ['Privat-Modus', false],
    status: ['Status', false], join: ['Beitreten', false], invite: ['Einladen', false], rejoin: ['Neu beitreten', false],
    chatbox: ['Chatbox senden', false], chat_clear: ['Chatbox leeren', false], typing: ['Tippt …', false],
    osc_toggle: ['OSC-Schalter', false], preset: ['Avatar-Preset', false], macro: ['Makro', false],
    mic: ['Mikro (VRChat)', false], speech: ['Sprechen (Spracheingabe)', false], photo: ['Foto', false],
    adult_avatar: ['18+ Avatar-Paar', true],
};

class HandMenu {
    constructor(app) { this.app = app; }
    /** 18+-Bereich im Handmenü sichtbar? Nur mit Verified 18+ + Freischaltung, ohne Privat-Modus, nie im Kinder-/Jugendprofil */
    adultOk() {
        const a = this.app;
        try { return !!(a.nsfw && a.nsfw.access().unlocked && !a.nsfw.private && !(a.profiles && a.profiles.restricted())); } catch (e) { return false; }
    }
    safe(fn, d) { try { return fn(); } catch (e) { return d; } }
    state() {
        const a = this.app, g = a.game, acc = this.safe(() => a.vrc.account(), null);
        const me = acc ? acc.me || {} : {};
        const fr = acc ? this.safe(() => a.vrc.friendList(), []) : [];
        const st = g ? g.state : {};
        const out = {
            ok: true, mobile: !!a.mobile,
            me: acc ? { name: str(acc.display_name), status: str(me.status), desc: str(me.statusDescription) } : null,
            world: st && st.worldName ? str(st.worldName) : '', players: st && st.players ? st.players.size || 0 : 0, in_instance: !!(st && st.worldId),
            friends: fr.filter(f => f.state === 'online').sort((x, y) => (y.favorite - x.favorite) || String(x.name).localeCompare(String(y.name))).slice(0, 12)
                .map(f => ({ id: f.id, name: f.name, status: f.status, world: f.loc && f.loc.kind === 'world' ? f.loc.world_name || '' : (f.loc && f.loc.label) || '', fav: !!f.favorite })),
            online: fr.filter(f => f.state === 'online').length,
            params: this.safe(() => a.params.list('').params.filter(p => p.fav && p.input && p.type === 'bool').slice(0, 12).map(p => ({ name: p.name, value: p.value === true || p.value === 1 })), []),
            presets: this.safe(() => a.presets.list().presets.slice(0, 12).map(p => ({ id: p.id, name: p.name })), []),
            macros: this.safe(() => a.macros.list().slice(0, 8).map(m => ({ id: m.id, name: m.name })), []),
            speech: a.speech ? this.safe(() => ({ recording: !!a.speech.status().recording }), null) : null,
            rotator: this.safe(() => !!g.cfg().rotator_enabled, false),
            priv: !!(a.nsfw && a.nsfw.private), panic_active: this.safe(() => a.nsfw.panicActive(), false),
            toys: !!a.toys, kids: !!(a.profiles && a.profiles.restricted()), phrases: this.safe(() => str(a.settings.get('vr.overlay_phrases')).split('\n').map(x => x.trim()).filter(Boolean).slice(0, 12), []),
            actions: Object.keys(ACTIONS).filter(k => !ACTIONS[k][1]),
        };
        if (this.adultOk()) {
            const c = this.safe(() => a.nsfw.cfg(), { pairs: [] });
            out.adult = { pairs: (c.pairs || []).slice(0, 6).map((p, i) => ({ i, label: cut(str(p.label || p.name || ('Paar ' + (i + 1))), 30) })) };
            out.actions.push('adult_avatar');
        }
        return out;
    }
    /** Panik aus dem Handmenü: erst Spielzeug + Fernsteuerung sofort, dann volle Panik (NSFW aus) – darf nie an einem Fehler hängen bleiben */
    async panic() {
        const a = this.app, done = [];
        try { if (a.dance && a.dance.stop('panic')) done.push('Tanz gestoppt'); } catch (e) { /* weiter */ }   // 9.5.1: zuerst und synchron
        const stops = [];
        if (a.toys) stops.push(Promise.resolve().then(() => a.toys.stopAll()).then(() => done.push('Spielzeug gestoppt')).catch(() => {}));
        try { if (a.toyremote && a.toyremote.panic) a.toyremote.panic(); } catch (e) { /* weiter */ }
        try { if (a.g18remote && a.g18remote.panic) a.g18remote.panic(); } catch (e) { /* weiter (Ghost18 E6) */ }
        await Promise.all(stops);
        let r = {};
        try { r = await a.nsfw.panicFull(); } catch (e) { r = { msg: '\uE01E Panik (\uE01E ' + e.message + ')' }; }
        return Object.assign({ ok: true, nsfw_off: true }, r, { msg: r.msg || ('\uE01E Panik: ' + done.join(' · ')) });
    }
    async run(id, input) {
        const a = this.app;
        if (!Object.prototype.hasOwnProperty.call(ACTIONS, id)) throw new UserError('Diese Aktion gibt es im Handmenü nicht.');
        const tools = (act, d) => a.tools.apiAction(act, d || {});
        switch (id) {
            case 'panic': return this.panic();
            case 'stop': { let danced = false; try { danced = !!(a.dance && a.dance.stop('handmenu')); } catch (e) { /* weiter */ }   // 9.5.1
                if (!a.toys) return { ok: true, msg: danced ? '\uE036 Tanz gestoppt.' : 'Kein Spielzeug verbunden.' }; await a.toys.stopAll().catch(() => {}); return { ok: true, msg: '\uE036 Spielzeug gestoppt.' }; }
            case 'allclear': return a.nsfw.allClear();
            case 'private': return a.post({ act: 'nsfw_private', on: a.nsfw.private ? '0' : '1' }, {});
            case 'status': { const s = str(input.v); if (!STATUS.includes(s)) throw new UserError('Ungültiger Status.'); return tools('status', { status: s, desc: str(input.desc) }); }
            case 'join': case 'invite': return tools('friend', { id: str(input.uid), op: id === 'invite' ? 'invite' : 'join' });
            case 'rejoin': return tools('rejoin');
            case 'chatbox': { const t = cut(str(input.text).replace(/[\r\n]+/g, ' ').trim(), 144); if (!t) throw new UserError('Kein Text.'); return Object.assign(await tools('chatbox', { text: t, sound: '1' }), { msg: '\uE03F ' + t }); }
            case 'chat_clear': await a.game.osc.chatbox('', false); return { ok: true, msg: '\uE001 Chatbox leer.' };
            case 'typing': return tools('typing', { on: '1' });
            case 'osc_toggle': {   // nur Lieblings-Schalter (bool) des getragenen Avatars, keine 18+-Parameter
                const name = str(input.name);
                const fav = this.safe(() => a.params.list('').params.filter(p => p.fav && p.input && p.type === 'bool').map(p => p.name), []);
                if (!fav.includes(name)) throw new UserError('Nur deine Lieblings-Schalter des Avatars.');
                return tools('toggle', { name });
            }
            case 'preset': return tools('avpreset', { id: str(input.pid) });
            case 'macro': return tools('macro', { id: str(input.mid) });
            case 'mic': return tools('input', { name: 'Voice' });
            case 'speech': return tools('speech', { op: 'toggle' });
            case 'photo': return tools('camera', { cmd: 'Capture' });
            case 'adult_avatar': {
                if (!this.adultOk()) throw new UserError('18+ *** ist gerade nicht freigeschaltet.');
                return a.post({ act: 'nsfw_avatar', i: String(int(input.i)) }, {});
            }
        }
        throw new UserError('Diese Aktion gibt es im Handmenü nicht.');
    }
    async action(act, input) {
        if (act === 'hm_state') return this.state();
        if (act === 'hm_run') return this.run(str(input.id), input);
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { HandMenu, ACTIONS };
