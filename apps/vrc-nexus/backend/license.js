'use strict';
/*
 * 5.6: Lizenzen 2.0 – Freischalt-Schlüssel (NXK1) mit der GhostNode-Webseite abgleichen.
 *  - Sperrliste online: gesperrte Schlüssel gelten in JEDER App als gesperrt (nicht nur beim Besitzer), alle 6 h aktualisiert.
 *  - Eigene Lizenz: Rollen, Ablauf, Resttage, Status (gültig / läuft bald ab / abgelaufen / gesperrt), Online-Prüfung.
 *  - Erinnerung 14, 7 und 1 Tag vor Ablauf (je einmal).
 *  - Besitzer: ausgestellte Schlüssel an die Webseite melden (Verwaltung im Admin-Bereich der Webseite), Sperren dort wirkt überall.
 *  - 8.4 Tags: die Besitzer-App schickt beim Abgleich die signierten Schlüssel mit (außer Moderator-Schlüsseln), die Empfänger-App holt
 *    ihre eigenen über das Nexus-Konto (a=mine) und übernimmt sie automatisch – die Unterschrift wird hier genauso geprüft wie beim Eintippen.
 * Gesendet wird nur, was zum Prüfen nötig ist: der Schlüssel selbst (enthält nur ID, VRChat-ID, Rollen, Ablauf, Notiz) und die App-Version.
 * 9.9 Lizenzen 2.0: dazu eine zufällige Geräte-ID dieser Installation (die Webseite speichert nur ihren SHA-256) und ein neutraler
 *    Gerätename („PC“/„Android“, in der App umbenennbar – nie der Rechnername) – nur sichtbar für die Person selbst. Die Prüfung läuft mit dem 6-h-Abgleich.
 *    Wurde dieses Gerät in der Lizenz-Verwaltung entfernt, legt die App den Schlüssel hier weg (und bekommt ihn über a=mine nicht wieder).
 *    Übersicht aller eigenen Schlüssel + Geräte entfernen/wieder zulassen über das Nexus-Konto (a=my / a=device); Übertragen nur auf der
 *    Webseite (angemeldet mit dem GhostNode-Konto, Empfänger bestätigt).
 */
const { str, int, UserError } = require('./util');

const BASE = () => (process.env.NEXUS_LIC_BASE || process.env.NEXUS_ACCT_BASE || require('./servers').nexus()).replace(/\/+$/, '');
const EVERY = 6 * 3600 * 1000;
const WARN_DAYS = [14, 7, 1];

class License {
    constructor(app) {
        this.app = app;
        this.timer = null;
        this.busy = null;
        this.auto = false;
    }
    /** nach Ausstellen/Sperren/Verlängern im Hintergrund abgleichen (nur im echten Programm) */
    autoSync() { if (this.auto) this.sync().catch(() => {}); }
    get nsfw() { return this.app.nsfw; }
    now() { return Math.floor(Date.now() / 1000); }
    remote() { try { const r = JSON.parse(this.app.db.setting('lic_remote', '{}')); return { ids: Array.isArray(r.ids) ? r.ids.map(str) : [], at: int(r.at), err: str(r.err) }; } catch (e) { return { ids: [], at: 0, err: '' }; } }
    async call(a, body) {
        let r;
        try { r = await fetch(BASE() + '/nexuslic.php?a=' + a, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(15000) }); }
        catch (e) { throw new UserError('GhostNode-Webseite nicht erreichbar.'); }
        const d = await require('./servers').readJson(r, 'nexuslic.php');
        if (!r.ok || d.error) throw new UserError(str(d.error) || 'Fehler ' + r.status + '.');
        return d;
    }
    /** Sperrliste holen (öffentlich) und merken; danach eigene Lizenz prüfen und ggf. erinnern */
    async refresh() {
        if (this.busy) return this.busy;
        this.busy = (async () => {
            try {
                const d = await this.call('revoked', {});
                if (this.nsfw) this.nsfw.storeCert(d);   // 9.0: Zertifikat der Besitzerin für den Schlüssel der Webseite
                this.app.db.setSetting('lic_remote', JSON.stringify({ ids: (Array.isArray(d.ids) ? d.ids : []).map(str).filter(x => /^[\w-]{1,40}$/.test(x)).slice(0, 5000), at: Date.now() }));
            } catch (e) {
                const r = this.remote(); this.app.db.setSetting('lic_remote', JSON.stringify(Object.assign(r, { err: e.message })));
            }
            if (this.nsfw) this.nsfw.accessMemo = null;
            await this.deviceCheck().catch(() => {});   // 9.9: Gerät melden; entfernt → Schlüssel weglegen (vor dem Abholen)
            await this.fetchMine().catch(e => { this.app.db.setSetting('lic_auto_err', e.message); });   // 8.4: eigene Tags abholen (nach der Sperrliste)
            this.remind();
            return this.remote();
        })().finally(() => { this.busy = null; });
        return this.busy;
    }
    start() {
        this.auto = true;   // nur im echten Programm: Ausstellen/Sperren gleicht danach automatisch mit der Webseite ab
        if (this.timer) return;
        setTimeout(() => this.refresh().catch(() => {}), 20000).unref?.();
        this.timer = setInterval(() => this.refresh().catch(() => {}), EVERY);
        if (this.timer.unref) this.timer.unref();
    }
    stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }

    /** 8.4: eigene, von der Besitzerin vergebene Schlüssel über das Nexus-Konto abholen und den neuesten gültigen übernehmen */
    async fetchMine() {
        const ns = this.nsfw, uid = ns ? ns.myId() : '';
        if (!ns || !uid || ns.isOwner(uid)) return { got: [], added: [], msg: '' };
        const acc = this.app.account && this.app.account.current && this.app.account.current();
        if (!acc || !acc.token) return { got: [], added: [], msg: '', skipped: 'Nexus-Konto nicht verbunden.' };
        const d = await this.call('mine', { token: acc.token, device: this.deviceId() });
        this.app.db.setSetting('lic_auto_err', '');
        this.app.db.setSetting('lic_auto_at', String(Date.now()));
        const { tagsOf, ALL_TAGS } = require('./nsfw');
        let best = null;
        for (const k of (Array.isArray(d.keys) ? d.keys : []).slice(0, 20)) {
            const t = str(k && k.token).trim();
            const r = ns.check(t, uid);   // Unterschrift, VRChat-ID, Ablauf, Sperre – fremde oder kaputte Schlüssel fallen hier raus
            if (r.error) continue;
            const later = (x, y) => int(x.iat) !== int(y.iat) ? int(x.iat) > int(y.iat) : (!int(x.exp) && int(y.exp)) || (int(y.exp) && int(x.exp) > int(y.exp));
            if (!best || later(r.payload, best.p)) best = { t, p: r.payload };
        }
        if (!best) return { got: [], added: [], msg: '' };
        const cur = ns.myToken();
        if (cur === best.t) return { got: tagsOf(best.p), added: [], msg: '' };
        const cr = cur ? ns.check(cur, uid) : { error: 'kein Schlüssel' };
        // gültiger Moderator-Schlüssel (von Hand eingetragen) wird nie durch einen zugestellten ohne „mod“ ersetzt – Rechte gehen nicht still verloren
        if (!cr.error && (cr.payload.f || []).includes('mod') && !(best.p.f || []).includes('mod')) return { got: tagsOf(cr.payload), added: [], msg: '', skipped: 'Dein Moderator-Schlüssel bleibt aktiv – neue Tags bitte bei der Besitzerin zusammen mit „Moderator“ ausstellen lassen.' };
        if (!cr.error && int(cr.payload.iat) > int(best.p.iat)) return { got: tagsOf(cr.payload), added: [], msg: '' };   // eigener (eingetippter) Schlüssel ist neuer
        const enc = ns.crypt.encrypt(best.t);
        this.app.db.setSetting('nsfw_token', enc);
        require('./profiles').setSharedKey(this.app.tools && this.app.tools.userData, enc);   // wie beim Eintippen: gilt auch in den anderen Profilen dieses Kontos
        ns.accessMemo = null;
        const before = cr.error ? [] : tagsOf(cr.payload), got = tagsOf(best.p), added = got.filter(x => !before.includes(x));
        const msg = added.length ? '🏷 Neue Tags erhalten: ' + added.map(x => ALL_TAGS[x]).join(', ') : '🏷 Deine Tags wurden aktualisiert.';
        this.app.db.setSetting('lic_auto', JSON.stringify({ at: Date.now(), id: str(best.p.id), tags: got }));
        if (this.app.tools && this.app.tools.alert) { try { this.app.tools.alert('🏷 VRC Nexus', msg); } catch (e) { /* ohne Benachrichtigung */ } }
        return { got, added, msg, id: str(best.p.id) };
    }
    /** Eigene Lizenz in Klartext */
    mine() {
        const ns = this.nsfw, uid = ns ? ns.myId() : '';
        const out = { has: false, owner: false, status: 'none', roles: [], role_names: [], tags: [], tag_names: [], id: '', iat: 0, exp: 0, days_left: null, note: '', online: this.online(), remote_at: this.remote().at, auto: this.autoInfo() };
        if (!ns || !uid) return out;
        const { ROLES, ALL_TAGS, tagsOf } = require('./nsfw');
        if (ns.isOwner(uid)) return Object.assign(out, { has: true, owner: true, status: 'ok', roles: Object.keys(ROLES), role_names: Object.values(ROLES), tags: ['owner'], tag_names: [] });
        const t = ns.myToken();
        if (!t) return out;
        const r = ns.check(t, uid);
        let p = r.payload;
        if (!p) {   // trotzdem Inhalt zeigen (z. B. abgelaufen oder gesperrt), damit man weiß, was los ist
            const m = /^NXK1\.([\w-]+)\./.exec(t);
            try { p = m ? JSON.parse(Buffer.from(m[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')) : null; } catch (e) { p = null; }
        }
        if (p) Object.assign(out, { id: str(p.id), iat: int(p.iat), exp: int(p.exp), note: str(p.n), roles: (p.f || []).filter(f => ROLES[f]), tags: tagsOf(p) });
        out.role_names = out.roles.map(f => ROLES[f]);
        out.tag_names = out.tags.map(f => ALL_TAGS[f]);
        out.has = true;
        out.reason = r.error || '';
        if (r.error) out.status = /gesperrt/.test(r.error) ? 'revoked' : /abgelaufen/.test(r.error) ? 'expired' : 'invalid';
        else if (out.exp) { out.days_left = Math.max(0, Math.ceil((out.exp - this.now()) / 86400)); out.status = out.days_left <= 14 ? 'expiring' : 'ok'; }
        else out.status = 'ok';
        return out;
    }
    autoInfo() { let a = {}; try { a = JSON.parse(this.app.db.setting('lic_auto', '{}')) || {}; } catch (e) { a = {}; } return { at: int(this.app.db.setting('lic_auto_at', '0')), got_at: int(a.at), id: str(a.id), err: str(this.app.db.setting('lic_auto_err', '')) }; }
    online() { try { return JSON.parse(this.app.db.setting('lic_online', '{}')) || {}; } catch (e) { return {}; } }
    /** Eigenen Schlüssel bei der Webseite prüfen lassen (Unterschrift, Sperre, Ablauf) */
    async verifyOnline() {
        const t = this.nsfw && this.nsfw.myToken();
        if (!t) throw new UserError('Kein Freischalt-Schlüssel eingetragen.');
        let res;
        try { res = await this.checkCall(t); }
        catch (e) { res = { valid: false, reason: e.message, at: Date.now(), offline: /nicht erreichbar|JSON/.test(e.message) }; }
        this.app.db.setSetting('lic_online', JSON.stringify(res));
        if (!res.offline) await this.refresh().catch(() => {});
        return res;
    }
    /** 9.9: zufällige Geräte-ID dieser Installation (nie Hardware-Merkmale) */
    deviceId() {
        let id = str(this.app.db.setting('lic_device_id', ''));
        if (!/^[A-Za-z0-9_-]{32}$/.test(id)) { id = require('crypto').randomBytes(24).toString('base64url'); this.app.db.setSetting('lic_device_id', id); }
        return id;
    }
    deviceName() {
        const own = str(this.app.db.setting('lic_device_name', '')).replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40);
        return own || (this.app.mobile ? 'Android' : 'PC');
    }
    setDeviceName(name) {
        const n = str(name).replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40);
        this.app.db.setSetting('lic_device_name', n);
        this.checkedAt = 0;   // beim nächsten Abgleich mit neuem Namen melden
        return this.deviceName();
    }
    /** Prüfung bei der Webseite (mit Gerät); entferntes Gerät → Schlüssel hier weglegen */
    async checkCall(t) {
        const d = await this.call('check', { token: t, version: require('./vrchat').VERSION, device: this.deviceId(), device_name: this.deviceName() });
        const res = { valid: !!d.valid, reason: str(d.reason), at: Date.now() };
        this.checkedAt = Date.now();
        if (d.device_removed && this.nsfw && this.nsfw.myToken() === t) { this.dropKey(); res.device_removed = true; }
        return res;
    }
    /** stille Geräte-Prüfung beim 6-h-Abgleich (nur mit eigenem Schlüssel, nie für die Besitzerin) */
    async deviceCheck() {
        const ns = this.nsfw, t = ns && ns.myToken();
        if (!t || ns.isOwner()) return null;
        if (Date.now() - (this.checkedAt || 0) < 60000) return null;   // gerade erst geprüft (Online prüfen → Abgleich)
        const res = await this.checkCall(t);
        this.app.db.setSetting('lic_online', JSON.stringify(res));
        return res;
    }
    /** Schlüssel auf diesem Gerät entfernen (wie „Entfernen“ im Freischalt-Feld) */
    dropKey() {
        const db = this.app.db, old = db.setting('nsfw_token', '');
        if (old) { try { require('./profiles').setSharedKey(this.app.tools && this.app.tools.userData, old, true); } catch (e) { /* ohne Profile */ } }
        db.setSetting('nsfw_token', '');
        if (this.nsfw) this.nsfw.accessMemo = null;
        if (this.app.tools && this.app.tools.alert) { try { this.app.tools.alert('🔑 VRC Nexus', 'Dieses Gerät wurde in der Lizenz-Verwaltung entfernt – der Freischalt-Schlüssel ist hier nicht mehr aktiv.'); } catch (e) { /* ohne Benachrichtigung */ } }
    }
    /** 9.9: Übersicht aller eigenen Schlüssel mit Geräten (über das Nexus-Konto; nie die Schlüssel selbst) */
    accountToken() {
        const acc = this.app.account && this.app.account.current && this.app.account.current();
        if (!acc || !acc.token) throw new UserError('Erst das Nexus-Konto verbinden (Mit GhostNode verbinden).');
        return acc.token;
    }
    cleanOverview(d) {
        const keys = (Array.isArray(d && d.keys) ? d.keys : []).slice(0, 100).map(k => ({
            id: str(k.id).slice(0, 40), tags: (Array.isArray(k.tags) ? k.tags : []).map(str).slice(0, 20), exp: int(k.exp), iat: int(k.iat), status: str(k.status),
            days_left: k.days_left === null || k.days_left === undefined ? null : int(k.days_left), replaced_by: str(k.replaced_by).slice(0, 40), transfer_block: str(k.transfer_block).slice(0, 200),
            transfer_pending: !!k.transfer_pending,
            devices: (Array.isArray(k.devices) ? k.devices : []).slice(0, 100).map(v => ({ id: int(v.id), name: str(v.name).slice(0, 60), version: str(v.version).slice(0, 20), last_seen: int(v.last_seen), removed: !!v.removed, removed_by: str(v.removed_by).slice(0, 20) })),
        }));
        return { keys, manage: BASE() + '/me.php?tab=lic', device_name: this.deviceName(), at: Date.now() };
    }
    async overview() { return this.cleanOverview(await this.call('my', { token: this.accountToken() })); }
    async setDevice(kid, dev, on) {
        if (!/^[0-9a-z]{4,40}$/.test(str(kid)) || !(int(dev) > 0)) throw new UserError('Ungültiges Gerät.');
        return this.cleanOverview(await this.call('device', { token: this.accountToken(), kid: str(kid), device: int(dev), on: on ? 1 : 0 }));
    }
    /** Erinnerung vor Ablauf – je Stufe nur einmal */
    remind() {
        const m = this.mine();
        if (!m.has || m.owner || !m.exp || m.status === 'revoked') return null;
        const left = Math.ceil((m.exp - this.now()) / 86400);
        const step = WARN_DAYS.find(d => left <= d && left > 0);
        if (step === undefined && left > 0) return null;
        const key = 'lic_warned_' + m.id + '_' + (left <= 0 ? 0 : step);
        if (this.app.db.setting(key, '')) return null;
        this.app.db.setSetting(key, '1');
        const names = (m.tag_names && m.tag_names.length ? m.tag_names : m.role_names).join(', ');
        const msg = left <= 0 ? 'Dein Freischalt-Schlüssel (' + names + ') ist abgelaufen.' : 'Dein Freischalt-Schlüssel (' + names + ') läuft in ' + left + (left === 1 ? ' Tag' : ' Tagen') + ' ab.';
        if (this.app.tools && this.app.tools.alert) { try { this.app.tools.alert('🔑 VRC Nexus', msg); } catch (e) { /* ohne Benachrichtigung */ } }
        return msg;
    }
    /** Besitzer: ausgestellte Schlüssel an die Webseite melden */
    async sync() {
        const ns = this.nsfw;
        if (!ns || !ns.isOwner()) throw new UserError('Nur für den Besitzer.');
        const key = ns.serviceToken();
        if (!key) throw new UserError('Erst ein Schlüsselpaar erzeugen.');
        // 8.4: Schlüssel zur Zustellung mitschicken – nur gültige, nicht gesperrte, ohne Moderator-Rolle (die gibt die Besitzerin weiterhin selbst weiter)
        const live = e => !e.revoked && (!e.exp || e.exp > this.now());
        const web = new Set(ns.webKeys().map(w => w.id)), loc = new Set(ns.revokedLocal());
        const entries = ns.issued().map(e => web.has(e.id) ? { id: e.id, uid: e.uid, f: e.f, revoked: !!e.revoked || loc.has(e.id) }   // 9.0: von der Webseite verwaltet – nur eine Sperre zählt
            : { id: e.id, uid: e.uid, name: e.name, f: e.f, iat: e.iat, exp: e.exp, note: e.note, revoked: !!e.revoked, token: live(e) && ns.deliverable(e) ? ns.issuedToken(e) : '' });
        // 9.0: hier gesperrte Webseiten-Schlüssel mitschicken (die Webseite übernimmt nur die Sperre)
        const have = new Set(entries.map(e => e.id));
        for (const w of ns.webKeys()) if (!have.has(w.id) && loc.has(w.id)) entries.push({ id: w.id, uid: w.uid, f: w.f, revoked: true });
        // 9.0: offene Bestätigung/Rücknahme des Server-Schlüssels mitschicken (bis die Webseite sie bestätigt)
        const own = this.certOwn(), body = { key, entries };
        if (own.revoked) body.server_cert_revoked = true; else if (own.cert) body.server_cert = own.cert;
        const d = await this.call('sync', body);
        let certMsg = '';
        if (own.cert || own.revoked) {
            if (d.cert === 'stored' || d.cert === 'withdrawn') this.app.db.setSetting('lic_server_cert_own', '{}');
            else if (/^rejected/.test(str(d.cert))) { certMsg = str(d.cert).replace(/^rejected:\s*/, ''); this.app.db.setSetting('lic_server_cert_own', '{}'); }
        }
        ns.storeCert(d);
        // Sperren aus der Webseite übernehmen (dort gesperrt → hier auch)
        if (Array.isArray(d.revoked)) {
            const set = new Set(d.revoked.map(str)), l = ns.issued();
            let changed = false;
            for (const e of l) if (set.has(e.id) && !e.revoked) { e.revoked = true; changed = true; }
            if (changed) { this.app.db.setSetting('nsfw_issued', JSON.stringify(l)); this.app.db.setSetting('nsfw_revoked', JSON.stringify([...new Set(ns.revokedLocal().concat([...set]))])); }
        }
        // 9.0: Schlüssel, die auf der Webseite ausgestellt/verwaltet werden (nur Inhalt), + öffentlicher Server-Schlüssel zum Vergleichen
        if (Array.isArray(d.web)) ns.setWebKeys(d.web);
        if (typeof d.server_pub === 'string' && /^[A-Za-z0-9+/=]{0,200}$/.test(d.server_pub)) this.app.db.setSetting('lic_server_pub', d.server_pub);
        this.app.db.setSetting('lic_synced', String(Date.now()));
        await this.refresh().catch(() => {});
        return { synced: entries.length, at: Date.now(), cert: str(d.cert), cert_error: certMsg };
    }
    certOwn() { try { return JSON.parse(this.app.db.setting('lic_server_cert_own', '{}')) || {}; } catch (e) { return {}; } }
    /** 9.0 Besitzerin: öffentlichen Schlüssel der Webseite holen (zum Vergleichen des Fingerabdrucks) */
    async serverKey() {
        const ns = this.nsfw;
        if (!ns || !ns.isOwner()) throw new UserError('Nur für den Besitzer.');
        const d = await this.call('serverkey', {});
        const pub = str(d.pub);
        if (!pub) throw new UserError('Auf der Webseite ist noch kein Server-Schlüssel eingerichtet („ghostnode update“).');
        const { fingerprint } = require('./nsfw');
        return { pub, fp: fingerprint(pub) };
    }
    /** 9.0 Besitzerin: Schlüssel der Webseite bestätigen – nur, wenn die Webseite noch genau diesen Schlüssel meldet und der Fingerabdruck stimmt */
    async confirmServerKey(pub, fp) {
        const cur = await this.serverKey();
        if (cur.pub !== str(pub) || cur.fp !== str(fp)) throw new UserError('Der Schlüssel der Webseite hat sich geändert – bitte erneut prüfen.');
        const cert = this.nsfw.signCert(cur.pub);
        this.app.db.setSetting('lic_server_cert_own', JSON.stringify({ cert, at: Date.now() }));
        this.nsfw.storeCert({ server_cert: cert });   // gilt in der eigenen App sofort
        this.nsfw.logPerm('Server-Schlüssel bestätigt', cur.fp);
        const r = await this.sync();
        if (r.cert_error) throw new UserError('Webseite hat das Zertifikat abgelehnt: ' + r.cert_error);
        return { msg: '\uE00C Schlüssel der Webseite bestätigt (' + cur.fp + ') – Apps übernehmen das beim nächsten Abgleich (≤ 6 h).' };
    }
    /** 9.0 Besitzerin: Bestätigung zurückziehen – Apps vertrauen Webseiten-Schlüsseln dann nicht mehr */
    async withdrawServerKey() {
        const ns = this.nsfw;
        if (!ns || !ns.isOwner()) throw new UserError('Nur für den Besitzer.');
        this.app.db.setSetting('lic_server_cert_own', JSON.stringify({ revoked: true, at: Date.now() }));
        ns.storeCert({ server_cert_revoked: true });
        ns.logPerm('Server-Schlüssel zurückgezogen', '');
        await this.sync();
        return { msg: 'Bestätigung zurückgezogen – Apps nehmen Schlüssel der Webseite nach dem nächsten Abgleich (≤ 6 h) nicht mehr an.' };
    }
    async action(act, input) {
        switch (act) {
            case 'lic_get': return { license: this.mine(), remote: this.remote(), synced: int(this.app.db.setting('lic_synced', '0')) };
            case 'lic_check': { const r = await this.verifyOnline(); return { license: this.mine(), online: r, msg: r.valid ? '\uE00C Online geprüft: gültig.' : '\uE01E ' + (r.reason || 'Nicht gültig.') }; }
            case 'lic_my': return await this.overview();
            case 'lic_devname': { const n = this.setDeviceName(input.name); this.deviceCheck().catch(() => {}); return { device_name: n, msg: 'Gerätename: ' + n }; }
            case 'lic_dev': return Object.assign(await this.setDevice(input.kid, input.dev, input.on === '1' || input.on === true), { msg: input.on === '1' || input.on === true ? 'Gerät wieder zugelassen.' : 'Gerät entfernt.' });
            case 'lic_refresh': await this.refresh(); return { license: this.mine(), remote: this.remote(), msg: 'Sperrliste aktualisiert.' };
            case 'lic_fetch': { const r = await this.fetchMine(); return { license: this.mine(), msg: r.msg || (r.skipped ? '\uE01E ' + r.skipped : '\uE050 Keine neuen Tags.'), added: r.added }; }
            case 'lic_srv_fetch': return await this.serverKey();
            case 'lic_srv_confirm': return Object.assign(await this.confirmServerKey(input.pub, input.fp), { server_key: this.nsfw.serverKeyInfo() });
            case 'lic_srv_withdraw': return Object.assign(await this.withdrawServerKey(), { server_key: this.nsfw.serverKeyInfo() });
            case 'lic_sync': { const r = await this.sync(); return Object.assign({ msg: '\uE058 ' + r.synced + ' Schlüssel mit der Webseite abgeglichen.', items: this.nsfw.issuedPublic(), server_key: this.nsfw.serverKeyInfo() }, r); }
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { License, WARN_DAYS };
