'use strict';
/*
 * Auto-Update über GitHub-Releases (Tag „vrc-nexus-v<Version>“).
 * Windows: Installer still ausführen bzw. portable EXE ersetzen (macht main.js über host.installUpdate).
 * 9.4: nur nach erfolgreicher Prüfung der Ed25519-Signatur („<Datei>.sig“, backend/updsig.js).
 * 9.6: bevorzugt über die EINE signierte Liste „VRC-Nexus-<Version>-signaturen.json“ (Größe + SHA-256 je Datei);
 *      die alten .sig-Dateien gelten nur noch als Ersatz (werden bis 9.7 mit veröffentlicht).
 * Android: APK-Download öffnen – installieren muss man selbst bestätigen.
 */
const { str, now, cut, UserError } = require('./util');
/** Handy-APK: „…-android.apk“ (ältere Releases: jede .apk) – aber nie die Uhr-App „VRC-Nexus-Watch-…-wearos.apk“ und nie „Nexus-Pet-….apk“ (eigene App im selben Release) */
const PHONE_APK = /^(?!.*(watch|wear|pet)).*\.apk$/i;
const { VERSION } = require('./vrchat');
const UPDSIG = require('./updsig');

const REPO = 'ghostnode-labs/vrc_nexus';
const TAG_PREFIX = 'vrc-nexus-v';

/** „1.2.10“ > „1.2.9“; Datums-Versionen (ab „10“) sind immer neuer – siehe backend/version.js */
const { newer } = require('./version');

class Updater {
    constructor(app) { this.app = app; this.last = null; this.busy = false; this.timer = null; this.progress = ''; this.fetchImpl = null; this.publicKey = null; /* beide nur Tests */ }
    s(k) { return this.app.settings.get(k); }
    api() { return (process.env.NEXUS_UPDATE_API || 'https://api.github.com').replace(/\/+$/, ''); }

    /** Neueste Version auf GitHub suchen → { available, current, version, notes, published, page, assets } */
    async check() {
        // GitHub sortiert die Release-Liste NICHT nach Datum oder Versionsnummer (1.9.2 kam vor 1.10.0 – Textsortierung),
        // daher alle Seiten holen (max. 5 × 100) und selbst die höchste Version suchen.
        const list = [];
        for (let page = 1; page <= 5; page++) {
            let res;
            try {
                res = await fetch(this.api() + '/repos/' + REPO + '/releases?per_page=100&page=' + page, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'VRC-Nexus-Updater/' + VERSION }, signal: AbortSignal.timeout(15000) });
            } catch (e) { throw new UserError('GitHub nicht erreichbar (' + (e.cause && e.cause.code || e.message) + ').'); }
            if (res.status === 404) throw new UserError('Keine Releases gefunden (ist das Repository privat?).');
            if (res.status === 403 || res.status === 429) throw new UserError('GitHub hat die Anfrage gerade begrenzt – später noch einmal versuchen.');
            if (!res.ok) throw new UserError('GitHub antwortet mit HTTP ' + res.status + '.');
            const got = (await res.json()) || [];
            if (!Array.isArray(got)) break;
            list.push(...got);
            if (got.length < 100) break;
        }
        // Nur Releases, die die Datei für DIESES Gerät schon haben: Android- und Windows-Build laden ihre Dateien
        // nacheinander hoch – sonst meldet die App ein Update, bevor das Setup da ist („Im Release fehlt die passende Datei“).
        const need = this.app.mobile ? PHONE_APK : process.env.PORTABLE_EXECUTABLE_FILE ? /-portable\.exe$/i : /-Setup\.exe$/i;
        const up = x => x && (x.state === undefined || x.state === 'uploaded');
        const cands = [];
        for (const r of list) {
            if (!r || r.draft || r.prerelease || !str(r.tag_name).startsWith(TAG_PREFIX)) continue;
            const v = str(r.tag_name).slice(TAG_PREFIX.length);
            if (!/^\d+\.\d+\.\d+$/.test(v)) continue;
            const assets = r.assets || [];
            const file = assets.find(x => need.test(str(x.name)) && up(x));
            if (!file) continue;
            // 9.4: am PC nur Releases, deren Datei auch schon signiert ist – das Handy prüft Android selbst (APK-Signatur)
            // 9.6: signiert = alte „<Datei>.sig“ ODER die Signaturliste „VRC-Nexus-<Version>-signaturen.json“
            const legacy = assets.some(y => str(y.name) === str(file.name) + '.sig' && up(y));
            const lst = assets.find(y => str(y.name) === UPDSIG.listName(v) && up(y) && /^https:\/\//.test(str(y.browser_download_url)));
            if (!this.app.mobile && !legacy && !lst) continue;
            cands.push({ v, r, file, legacy, lst });
        }
        cands.sort((a, b) => (newer(a.v, b.v) ? -1 : newer(b.v, a.v) ? 1 : 0));
        let best = null, tries = 0;
        for (const c of cands) {
            if (this.app.mobile || c.legacy) { best = c; break; }
            // 9.6: nur die Liste → klein laden, Signatur prüfen und nachsehen, ob die Datei schon drinsteht
            // (die Build-Jobs ergänzen die Liste nacheinander – sonst meldet die App ein Update, das sie nicht prüfen kann)
            if (++tries > 3) break;
            try {
                const l = await UPDSIG.fetchList({ url: str(c.lst.browser_download_url), version: c.v, fetch: this.fetchImpl || undefined, publicKey: this.publicKey || undefined });
                const e = UPDSIG.listEntry(l, str(c.file.name));
                if (e && (!c.file.size || e.size === Number(c.file.size))) { best = c; break; }
            } catch (e) { /* ungültige/fehlende Liste → älteres Release versuchen */ }
        }
        const out = { available: false, current: VERSION, version: VERSION, notes: '', published: '', page: '', assets: {}, checked: now() };
        if (best) {
            const a = {};
            const sigs = {};   // 9.4: „<Datei>.sig“ → Adresse
            for (const x of best.r.assets || []) { const n = str(x.name), u = str(x.browser_download_url); if (/\.sig$/i.test(n) && /^https:\/\//.test(u)) sigs[n.slice(0, -4)] = u; }
            const listUrl = best.lst ? str(best.lst.browser_download_url) : '';   // 9.6
            for (const x of best.r.assets || []) {
                const n = str(x.name), u = str(x.browser_download_url);
                if (!/^https:\/\//.test(u) && !(process.env.NEXUS_UPDATE_API && /^http:\/\/127\.0\.0\.1:/.test(u))) continue;   // http nur im lokalen Test
                if (/-Setup\.exe$/i.test(n)) a.setup = { name: n, url: u, size: x.size, sig: sigs[n] || '', list: listUrl };
                else if (/-portable\.exe$/i.test(n)) a.portable = { name: n, url: u, size: x.size, sig: sigs[n] || '', list: listUrl };
                else if (PHONE_APK.test(n) && (!a.apk || /-android\.apk$/i.test(n))) a.apk = { name: n, url: u, size: x.size };   // nie die Wear-OS-App der Uhr
            }
            Object.assign(out, { available: newer(best.v, VERSION), version: best.v, notes: cut(str(best.r.body), 4000), published: str(best.r.published_at), page: str(best.r.html_url), assets: a });
        }
        this.last = out;
        this.app.db.setSetting('update_last', JSON.stringify(out));
        return out;
    }
    status() {
        if (!this.last) { try { this.last = JSON.parse(this.app.db.setting('update_last', 'null')); } catch (e) { this.last = null; } }
        const l = this.last || {};
        return Object.assign({ current: VERSION, available: false }, l, { available: !!(l.version && newer(l.version, VERSION)), current: VERSION, busy: this.busy, progress: this.progress, prog: this.prog || null, platform: this.app.mobile ? 'android' : process.platform });
    }
    /** Update anwenden (Windows: herunterladen + installieren; Android: Download öffnen) */
    async install() {
        let st = this.status();
        if (this.app.mobile && st.assets && st.assets.apk && !PHONE_APK.test(str(st.assets.apk.name))) { await this.check(); st = this.status(); }   // 6.2.1: alter Stand zeigte auf die Uhr-APK
        if (!st.available) throw new UserError('Du hast schon die neueste Version (' + VERSION + ').');
        const host = this.app.tools.host;
        if (this.app.mobile) {
            if (!st.assets.apk) throw new UserError('Im Release fehlt die APK.');
            if (host.downloadApk) {
                if (this.busy) throw new UserError('Update läuft schon …');
                this.busy = true;
                this.setProg('download', 0, st.assets.apk.size || 0);
                // im Hintergrund laden – die Oberfläche fragt den Fortschritt ab
                host.downloadApk(st.assets.apk, (got, total) => this.setProg('download', got, total || st.assets.apk.size || 0))
                    .then(() => { this.setProg('install', 1, 1); this.progress = 'Installation geöffnet – „Installieren“ antippen'; setTimeout(() => { this.busy = false; }, 4000); })
                    .catch(async e => {
                        this.busy = false;
                        this.setProg('error', 0, 0, e.message);
                        if (host.openExternal) await host.openExternal(st.assets.apk.url);   // Ersatzweg: Browser-Download
                    });
                return { msg: 'Update auf ' + st.version + ' wird heruntergeladen …', busy: true };
            }
            if (host.openExternal) await host.openExternal(st.assets.apk.url);
            return { msg: 'Download von ' + st.assets.apk.name + ' geöffnet – danach antippen und „Installieren“ wählen.' };
        }
        if (!host.installUpdate) throw new UserError('Automatisches Installieren geht nur in der Windows-App – Download: ' + (st.page || 'GitHub-Releases'));
        if (this.busy) throw new UserError('Update läuft schon …');
        // 9.4: gespeicherter Stand von vor 9.4 kennt die Signatur noch nicht → einmal neu suchen (9.6: Signatur = .sig oder Liste)
        const pick = () => (process.env.PORTABLE_EXECUTABLE_FILE ? st.assets.portable : st.assets.setup) || {};
        const signed = () => !!(pick().sig || pick().list);
        if (!signed()) { await this.check(); st = this.status(); }
        if (!st.available) throw new UserError('Du hast schon die neueste Version (' + VERSION + ').');
        if (!signed()) throw new UserError('Dieses Update ist (noch) nicht signiert und wird darum nicht automatisch installiert – später erneut versuchen oder selbst laden: ' + (st.page || 'GitHub-Releases'));
        this.busy = true;
        try {
            this.progress = 'lade herunter …';
            const a = (process.env.PORTABLE_EXECUTABLE_FILE ? st.assets.portable : st.assets.setup) || {};
            this.setProg('download', 0, a.size || 0);
            await host.installUpdate(st.assets, (p, total) => {
                if (typeof p === 'number') this.setProg('download', p, total || a.size || 0);
                else this.progress = p;
            }, st.version);   // 9.4: Version gehört zur Signaturprüfung (keine Rückstufung auf alte signierte Dateien)
            this.setProg('install', 1, 1);
            this.progress = 'wird installiert – die App startet gleich neu';
            return { msg: 'Update auf ' + st.version + ' wird installiert – VRC Nexus startet gleich neu.' };
        } catch (e) { this.busy = false; this.progress = ''; this.setProg('error', 0, 0, e.message); throw e; }
    }

    /** Fortschritt: Phase, Bytes, Prozent, Geschwindigkeit (gleitend), Restzeit */
    setProg(phase, got, total, error) {
        const now = Date.now(), p = this.prog && this.prog.phase === phase ? this.prog : null;
        // Geschwindigkeit über Zeitfenster ≥ 0,5 s messen (einzelne Pakete kommen viel zu dicht)
        let speed = p ? p.speed : 0, sAt = p ? p.sAt : now, sGot = p ? p.sGot : got;
        if (p && now - p.sAt >= 500) {
            const inst = (got - p.sGot) / ((now - p.sAt) / 1000);
            speed = speed ? speed * 0.6 + inst * 0.4 : inst;
            sAt = now; sGot = got;
        }
        const pct = total > 0 ? Math.min(100, Math.round(got / total * 1000) / 10) : null;
        this.prog = { phase, got, total, pct, speed: Math.round(speed), eta: speed > 0 && total > got ? Math.round((total - got) / speed) : null, sAt, sGot, error: error || '' };
        if (phase === 'download') this.progress = pct !== null ? pct.toFixed(0) + ' %' : Math.round(got / 1048576) + ' MB';
    }

    start() {
        const run = () => {
            if (!this.s('upd.check')) return;
            this.check().then(st => {
                if (!st.available) return;
                if (this.s('upd.mode') === 'auto' && !this.app.mobile && this.app.tools.host.installUpdate && !this.app.game.state.running) this.install().catch(() => {});
                else if (this.notified !== st.version) { this.notified = st.version; this.app.tools.alert('⬆ VRC Nexus ' + st.version + ' ist da', 'Einstellungen → System → Update installieren'); }
            }).catch(() => {});
        };
        setTimeout(run, 20000);
        this.timer = setInterval(run, 6 * 3600 * 1000);
        if (this.timer.unref) this.timer.unref();
    }
    stop() { if (this.timer) clearInterval(this.timer); }
}

module.exports = { Updater, newer, REPO, TAG_PREFIX };
