'use strict';
/*
 * 9.4 Lokaler Assistent – die Aktionen hinter dem Befehlsfeld (Strg+K) und der Assistent-Seite. Erkennung im Fenster
 * (renderer/js/nexus-intent.js, dieselbe Datei prüft hier noch einmal). Kein Modell, keine Cloud, keine neuen Netzwerk-Aufrufe.
 * Schranken (werden HIER durchgesetzt, nicht nur in der Oberfläche):
 *   - Einstellungen nur aus der Liste SAFE und nur mit erlaubten Werten (nie 18+, nie Konten/Verbindungen/Schlüssel).
 *   - Automatik-Regeln nur mit harmlosen Auslösern und Schritten (Chatbox, Status, Hinweis, Rotator, Tippen, Warten).
 *   - Nichts freischalten, nichts am Besitzer-Schloss oder an der Altersprüfung; keine 18+-Aktionen.
 *   - Panik und Stopp gehen IMMER und sofort (ohne Freischaltung, ohne Rückfrage) – sie schalten nur aus.
 */
const { str, cut, UserError } = require('./util');
const I = require('../renderer/js/nexus-intent');

class Assist {
    constructor(app) { this.app = app; }
    /** Panik wie der rote Knopf: Panik-Aktionen + NSFW aus. Ohne Freischaltung erlaubt – sie schaltet nur ab. */
    async panic() {
        const n = this.app.nsfw;
        if (!n) return { ok: true, msg: '\uE01E Panik' };
        try { return await n.panicFull(); } catch (e) { try { return await n.panic(); } catch (x) { return { ok: false, msg: '\uE01E Panik: ' + x.message }; } }
    }
    /** Stopp: alle Spielzeuge sofort aus (ohne Freischaltung – Stoppen ist immer erlaubt) */
    async stop() {
        const done = [];
        // Empfang zuerst aus: während die Geräte noch antworten, darf kein neuer Befehl durchkommen
        try { if (this.app.toyremote && this.app.toyremote.cfg().recv_on) { this.app.toyremote.panic(); done.push('Fernsteuerung aus'); } } catch (e) { /* darf den Stopp nie aufhalten */ }
        try { if (this.app.g18remote && this.app.g18remote.cfg().recv_on) { this.app.g18remote.userStop(); done.push('Ghost18-Fernsteuerung aus'); } } catch (e) { /* Ghost18 E6 – darf den Stopp nie aufhalten */ }
        try { if (this.app.toys) { await this.app.toys.stopAll(); done.push('Spielzeug gestoppt'); } } catch (e) { done.push('\uE01E ' + e.message); }
        return { ok: true, msg: '\uE036 ' + (done.length ? done.join(' · ') : 'Gestoppt.') };
    }
    set(key, value) {
        key = str(key);
        if (value === 'true' || value === '1') value = true; else if (value === 'false' || value === '0') value = false;
        if (key === 'ui.theme') {
            if (!Object.keys(I.THEMES).includes(str(value))) throw new UserError('Unbekanntes Theme.');
        } else if (!I.safeValue(key, value)) throw new UserError('Diese Einstellung kann der Assistent nicht ändern – bitte in den Einstellungen selbst.');
        const r = this.app.settings.save({ [key]: value });
        return { settings: r.settings, changed: r.changed, msg: 'Gespeichert.' };
    }
    rule(input) {
        const trigger = str(input.trigger), script = str(input.script).replace(/\r/g, '').trim(), arg = cut(str(input.arg).trim(), 80);
        if (!I.ruleAllowed(trigger, script)) throw new UserError('Diese Regel kann der Assistent nicht anlegen – bitte unter Spiel & OSC → Automatik.');
        if (/^status\s/im.test(script) && !script.split('\n').filter(l => /^status\s/i.test(l.trim())).every(l => /^status\s+(join_me|active|ask_me|busy)\b/i.test(l.trim()))) throw new UserError('Unbekannter Status.');
        const rules = this.app.auto.save({ trigger, arg, script, name: cut(str(input.name), 50), cooldown: trigger === 'player_join' ? 60 : 0, on: '1' });
        return { rules: rules.length, msg: 'Regel angelegt – zu finden unter Spiel & OSC → Automatik.' };
    }
    async action(act, input) {
        switch (act) {
            case 'asst_panic': return await this.panic();
            case 'asst_stop': return await this.stop();
            case 'asst_set': return this.set(input.key, input.value);
            case 'asst_rule': return this.rule(input);
            case 'asst_safe': return { safe: Object.fromEntries(Object.entries(I.SAFE).map(([k, v]) => [k, v.label])), themes: Object.keys(I.THEMES), triggers: I.RULE_TRIGGERS, steps: I.RULE_STEPS };
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { Assist };
