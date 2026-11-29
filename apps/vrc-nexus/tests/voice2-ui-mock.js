'use strict';
/* Attrappe für nexus.voice2 (nur Test-Server, NEXUS_VOICE2_MOCK=1|adult|guest): gleiche Antwortform wie backend/voice2.js status(),
 * aber ohne Mumble-Server. „adult“ = NSFW-Modus an (18+-Kanal sichtbar), „guest“ = kein GhostNode-Konto. Keine echten Konten, keine Netzwerkzugriffe. */
const MSG_GUEST = 'Sprachräume gibt es nur mit einem GhostNode-Konto. Bitte zuerst in den Einstellungen bei GhostNode anmelden.';

class Voice2UiMock {
    constructor(kind) {
        this.guest = kind === 'guest';
        this.adult = kind === 'adult';
        this.cfg = { panic_voice: 'mute', mode: 'ptt', ptt_key: 'KeyV', vad_threshold: 0.02, udp: true };
        this.connected = !(kind === 'guest' || kind === 'idle'); this.channel = 2; this.micBlocked = false; this.deaf = false; this.vols = {};
    }
    status() {
        const c = this.cfg, on = this.connected;
        const out = { available: true, account: !this.guest, state: on ? 'ready' : 'idle', connected: on, error: '', adult_allowed: this.adult, panic_voice: c.panic_voice, panic_closed: false,
            mode: c.mode, ptt_key: c.ptt_key, vad_threshold: c.vad_threshold, udp: c.udp, mic_blocked: this.micBlocked, deaf: this.deaf, e2e: false,
            host: 'voice.example.test', port: 64738, session: null, channel: null, self_mute: this.micBlocked, self_deaf: this.deaf, welcome: '', channels: [], users: [], transport: null };
        if (!on) return out;
        out.session = 11; out.channel = this.channel;
        const ch = [
            { id: 1, parent: 0, name: 'GhostNode', kind: 'public', adult: false, position: 0, can_enter: true, max_users: 0 },
            { id: 2, parent: 1, name: 'Club Nachteulen', kind: 'club', adult: false, position: 1, can_enter: true, max_users: 0 },
            { id: 3, parent: 1, name: 'Freitagsrunde (Gruppe)', kind: 'group', adult: false, position: 2, can_enter: true, max_users: 8 },
            { id: 4, parent: 1, name: 'Nur für Mitglieder', kind: 'group', adult: false, position: 3, can_enter: false, max_users: 0 },
        ];
        if (this.adult) ch.push({ id: 9, parent: 1, name: 'Nachtschicht', kind: 'adult', adult: true, position: 9, can_enter: true, max_users: 0 });
        out.channels = ch;
        const u = [
            { session: 11, name: 'Ich (Test)', user_id: 5, channel_id: this.channel, self: true },
            { session: 12, name: 'Mira', user_id: 6, channel_id: 2 },
            { session: 13, name: 'Kenji', user_id: 7, channel_id: 2, self_mute: true },
            { session: 14, name: 'Sehr-langer-Anzeigename-ohne-Leerzeichen-zum-Umbruch-Test', user_id: 8, channel_id: 3 },
        ];
        if (this.adult) u.push({ session: 15, name: 'Nacht-Gast', user_id: 9, channel_id: 9 });
        out.users = u.map(x => { const v = this.vols[x.user_id] || {}; return { self: false, mute: false, deaf: false, suppress: false, self_mute: false, self_deaf: false, volume: v.volume === undefined ? 100 : v.volume, muted_local: !!v.muted, ...x }; });
        return out;
    }
    async action(act, input = {}) {
        const yes = v => v === true || ['1', 'true', 'on'].includes(String(v));
        switch (act) {
            case 'v2_status': return this.status();
            case 'v2_connect': if (this.guest) throw new Error(MSG_GUEST); this.connected = true; return this.status();
            case 'v2_disconnect': this.connected = false; return this.status();
            case 'v2_join': this.channel = Number(input.channel); return this.status();
            case 'v2_mute': this.micBlocked = input.on === undefined ? !this.micBlocked : yes(input.on); return this.status();
            case 'v2_deaf': this.deaf = input.on === undefined ? !this.deaf : yes(input.on); if (this.deaf) this.micBlocked = true; return this.status();
            case 'v2_ptt': return { ok: true };
            case 'v2_volume': this.vols[input.user_id] = { volume: Number(input.volume), muted: yes(input.muted) }; return { ok: true };
            case 'v2_cfg': return { ...this.cfg };
            case 'v2_settings': Object.assign(this.cfg, input, input.vad_threshold !== undefined ? { vad_threshold: Number(input.vad_threshold) } : {}, input.udp !== undefined ? { udp: yes(input.udp) } : {}); return { ...this.cfg, ok: true };
            default: throw new Error('Unbekannte Aktion.');
        }
    }
}
module.exports = { Voice2UiMock, MSG_GUEST };
