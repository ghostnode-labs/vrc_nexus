'use strict';
/*
 * 👑 Admin (nur Besitzer): API-Konsole (nur lesen), Ereignisse simulieren (Automatik/Warnungen testen),
 * Systeminfo & Log, ein paar Spielereien für die Chatbox.
 */
const fs = require('fs');
const path = require('path');
const { str, int, cut, now, UserError } = require('./util');

class Admin {
    constructor(app) { this.app = app; this.started = Date.now(); }
    need() { if (!this.app.nsfw || !this.app.nsfw.isOwner()) throw new UserError('Nur für den Besitzer.'); }
    sys() {
        const t = this.app.tools, m = process.memoryUsage();
        let log = '';
        try { const f = path.join(t.userData || '', 'nexus.log'); if (fs.existsSync(f)) { const b = fs.readFileSync(f, 'utf8'); log = b.slice(-6000); } } catch (e) { /* egal */ }
        let db = null; try { db = t.dbInfo(); } catch (e) { /* egal */ }
        return { version: require('./vrchat').VERSION, uptime: Math.round((Date.now() - this.started) / 1000), node: process.versions.node, electron: process.versions.electron || '', platform: process.platform,
            mem: Math.round(m.rss / 1048576), heap: Math.round(m.heapUsed / 1048576), db: db ? { size: db.size, rows: db.tables.reduce((n, x) => n + x.rows, 0) } : null,
            game: { running: !!this.app.game.state.running, world: this.app.game.state.worldName || '', players: this.app.game.state.players.size }, debug: !!this.app.settings.get('adv.debug'), log };
    }
    async api(p) {
        p = str(p).trim();
        if (!/^\/[\w\/\-.~%]+(\?[\w\-.~%=&,:]*)?$/.test(p) || /\.\./.test(p)) throw new UserError('Pfad ungültig – z. B. /auth/user oder /worlds/wrld_…');
        const [pathname, qs] = p.split('?');
        const q = Object.fromEntries(new URLSearchParams(qs || ''));
        const t0 = Date.now();
        const data = await this.app.tools.call('GET', pathname, q);
        return { ms: Date.now() - t0, data };
    }
    /** künstliches Spiel-Ereignis – läuft durch Benachrichtigungen, Automatik, Warnliste … */
    sim(kind, input) {
        const st = this.app.game.state, ts = now();
        const name = cut(str(input.name).trim() || 'Testspieler', 40), id = /^usr_[0-9a-f-]{36}$/i.test(str(input.id)) ? str(input.id) : 'usr_00000000-0000-0000-0000-00000000test';
        let e;
        if (kind === 'player_join' || kind === 'player_leave') {
            e = { ts, kind, world_id: st.worldId, instance: st.instance, world_name: st.worldName, player_id: id, player_name: name, detail: 'simuliert' };
            if (kind === 'player_join') st.players.set(id, { id, name, since: ts }); else st.players.delete(id);
        } else if (kind === 'video') e = { ts, kind, world_id: st.worldId, world_name: st.worldName, detail: str(input.url) || 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', player_id: '', player_name: '' };
        else throw new UserError('Unbekanntes Ereignis.');
        if (kind === 'video') st.video = { url: e.detail, at: ts };
        const cb = this.app.game.onEvent;
        if (cb) cb(e);
        return { ok: true, msg: '\uE06B Simuliert: ' + kind + (e.player_name ? ' – ' + e.player_name : '') };
    }
    async fun(kind, input) {
        const osc = this.app.game.osc;
        const TEXTS = {
            crown: '👑 Admin ist anwesend 👑',
            hearts: ['💖', '💗💖💗', '💞💗💖💗💞', '💗💖💗', '💖'],
            countdown: ['3️⃣', '2️⃣', '1️⃣', '🎉 LOS! 🎉'],
            wave: ['🌊', '🌊🌊', '🌊🌊🌊', '🌊🌊🌊🌊', '🏄'],
            dice: () => '🎲 ' + (1 + Math.floor(Math.random() * 6)),
            coin: () => Math.random() < 0.5 ? '🪙 Kopf' : '🪙 Zahl',
        };
        const t = TEXTS[kind];
        if (!t) throw new UserError('Unbekannt.');
        if (typeof t === 'function') { const s = t(); await osc.chatbox(s, true); return { msg: s }; }
        if (typeof t === 'string') { await osc.chatbox(t, true); return { msg: t }; }
        // kleine Animation: Bild für Bild (VRChat nimmt höchstens etwa 1 Nachricht pro 1,5 s an)
        (async () => { for (const f of t) { await osc.chatbox(f, false).catch(() => {}); await new Promise(r => setTimeout(r, int(input.ms) || 1600)); } })();
        return { msg: '\uE071 ' + kind + ' läuft in der Chatbox' };
    }
    /** 9.0: 🌐 Webseite – Adresse des Admin-Bereichs der GhostNode-Webseite (eingebettet nur in der Desktop-App) */
    siteInfo() {
        const S = require('./servers'), AW = require('./adminweb');
        const base = S.nexus(), allow = AW.origins(S.LISTS.nexus, base);
        return { url: AW.adminUrl(base), origin: AW.originOf(base), origins: allow, partition: AW.PARTITION, embed: !!(this.app.tools && this.app.tools.host && this.app.tools.host.adminWeb) };
    }
    async site(check) {
        const out = this.siteInfo();
        out.reachable = null;
        // nur in der Desktop-App prüfen (Test-Server/Android: keine eingebettete Ansicht, keine Netzanfrage)
        if (check && out.embed && out.url && !process.env.NEXUS_NO_SERVER_CHECK) {
            try { const r = await globalThis.fetch(out.url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(6000) }); out.reachable = !!r && r.status > 0 && r.status < 500; }
            catch (e) { out.reachable = false; }
        }
        return out;
    }
    /** Adresse im externen Browser öffnen – nur Adressen der GhostNode-Webseite */
    siteOpen(u) {
        const AW = require('./adminweb'), info = this.siteInfo();
        const url = str(u) || info.url;
        if (!AW.allowed(url, info.origins)) throw new UserError('Adresse gehört nicht zur GhostNode-Webseite.');
        const h = this.app.tools && this.app.tools.host; if (h && h.openExternal) h.openExternal(url);
        return { ok: true };
    }
    async action(act, input) {
        this.need();
        switch (act) {
            case 'admin_sys': return this.sys();
            case 'admin_api': return await this.api(input.path);
            case 'admin_sim': return this.sim(str(input.kind), input);
            case 'admin_fun': return await this.fun(str(input.kind), input);
            case 'admin_site': return await this.site(input.check === '1');
            case 'admin_site_open': return this.siteOpen(input.url);
            case 'admin_debug': this.app.settings.save({ 'adv.debug': input.on === '1' }); return this.sys();
            case 'admin_log_clear': { try { fs.writeFileSync(path.join(this.app.tools.userData, 'nexus.log'), ''); } catch (e) { /* egal */ } return this.sys(); }
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { Admin };
