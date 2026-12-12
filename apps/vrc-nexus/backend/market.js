'use strict';
/*
 * 4.4: Plugin-Marktplatz – Katalog von der GhostNode-Website (market.php?api=index).
 *  - Der Katalog ist mit Ed25519 signiert. Den öffentlichen Schlüssel merkt sich die App beim ersten Abruf;
 *    ändert er sich später, wird der Katalog abgelehnt (Schutz vor untergeschobenen Katalogen).
 *  - Jedes Paket wird nur von der Marktplatz-Adresse geladen, auf Größe und SHA-256 geprüft und läuft danach durch
 *    die normale Plugin-Prüfung (plugin.json, Pfade, Rechte) – die Rechte bestätigt der Nutzer wie bei einer .nxp-Datei.
 */
const crypto = require('crypto');
const { str, UserError } = require('./util');

const MAX_PACK = 6 * 1024 * 1024;
const base = () => String(process.env.NEXUS_MARKET_BASE || require('./servers').nexus()).replace(/\/+$/, '');
const cmpVer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); } return 0; };
/** 9.9: Kategorien des Marktplatzes (gleiche Schlüssel wie MK_CATS der Webseite); Unbekanntes fällt auf „other“ */
const CATS = ['tools', 'chatbox', 'osc', 'social', 'stream', 'inventory', 'stats', 'admin', 'fun', 'other'];
const cat = v => (CATS.includes(str(v)) ? str(v) : 'other');
/** 9.9: Bewertung aus dem signierten Katalog: Durchschnitt 0–5 (eine Nachkommastelle) + Anzahl; fehlt sie, gilt „noch keine“ */
function rate(p) {
    const v = Number(p.votes) | 0, a = Number(p.rating);
    return v > 0 && a >= 0 && a <= 5 ? { rating: Math.round(a * 10) / 10, votes: Math.min(v, 1e9) } : { rating: 0, votes: 0 };
}
/** 9.9: Bilder nur von der Marktplatz-Adresse (https), nur Bilddateien, höchstens 4 – alles andere wird nicht angezeigt */
function shots(p, b) {
    return [].concat(p.screenshots || []).map(str).filter(u => u.startsWith(b + '/') && /^https:\/\//.test(u) && u.length <= 300 && !/[\s"'<>]/.test(u) && /\.(png|jpe?g|webp|gif)(\?[\w=&.-]*)?$/i.test(u)).slice(0, 4);
}
/** „>=3.6.0“ o. Ä. gegen die eigene Version prüfen */
const fits = (req, mine) => { const m = /^\s*>=?\s*(\d+\.\d+\.\d+)/.exec(str(req)); return !m || cmpVer(mine, m[1]) >= 0; };

class Market {
    constructor(app) { this.app = app; this.index = null; this.at = 0; this.fetch = (u, o) => globalThis.fetch(u, o); }
    plugins() { return this.app.plugins; }
    pinned() { return str(this.app.db.setting('market_key', '')); }

    verify(j, kind) {
        if (!j || typeof j.index !== 'string' || typeof j.sig !== 'string' || typeof j.key !== 'string') throw new UserError('Marktplatz: Antwort unvollständig.');
        const raw = Buffer.from(j.key, 'base64');
        if (raw.length !== 32) throw new UserError('Marktplatz: ungültiger Schlüssel.');
        const pin = this.pinned();
        if (pin && pin !== j.key) throw new UserError('Marktplatz: Der Signaturschlüssel hat sich geändert – Katalog abgelehnt. Wenn der Wechsel angekündigt war: in den Plugin-Einstellungen „Schlüssel neu lernen“.');
        const key = crypto.createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), raw]), format: 'der', type: 'spki' });
        if (!crypto.verify(null, Buffer.from(j.index, 'utf8'), key, Buffer.from(j.sig, 'base64'))) throw new UserError('Marktplatz: Signatur ungültig – Katalog abgelehnt.');
        if (!pin) this.app.db.setSetting('market_key', j.key);   // beim ersten Mal merken
        const idx = JSON.parse(j.index);
        if (kind === 'scenes') { if (!idx || idx.format !== 1 || idx.kind !== 'scenes' || !Array.isArray(idx.scenes)) throw new UserError('Marktplatz: unbekanntes Katalog-Format.'); return idx; }   // 9.3: Szenen-Katalog, gleicher Schlüssel
        if (!idx || idx.format !== 1 || !Array.isArray(idx.plugins)) throw new UserError('Marktplatz: unbekanntes Katalog-Format.');
        return idx;
    }
    async load(force) {
        if (!force && this.index && Date.now() - this.at < 120000) return this.index;
        let r;
        try { r = await this.fetch(base() + '/market.php?api=index', { signal: AbortSignal.timeout(10000), cache: 'no-store' }); } catch (e) { throw new UserError('Marktplatz nicht erreichbar.'); }
        if (!r.ok) throw new UserError('Marktplatz: HTTP ' + r.status);
        this.index = this.verify(await r.json());
        this.at = Date.now();
        return this.index;
    }
    /** Katalog mit Installations- und Update-Status */
    async list(force) {
        const idx = await this.load(force), mine = require('./vrchat').VERSION, pl = this.plugins();
        const adultOpen = !!(pl && pl.adultGate && pl.adultGate().open);   // 9.4: 🔞-Plugins nur zeigen, wenn das 18+-Tor offen ist
        const items = idx.plugins.filter(p => /^[a-z0-9][a-z0-9-]{1,39}$/.test(str(p.id)) && [].concat(p.apps || ['vrc']).includes('vrc')
            && (adultOpen || !(Array.isArray(p.permissions) && p.permissions.map(str).includes('adult')))).map(p => {   // 8.1: gemeinsamer Marktplatz, nur Plugins für VRC Nexus
            const m = pl && pl.manifest(p.id);
            return { id: p.id, name: str(p.name), version: str(p.version), author: str(p.author), description: str(p.description), icon: str(p.icon) || '🧩', category: str(p.category),
                permissions: Array.isArray(p.permissions) ? p.permissions.map(str) : [], size: Number(p.size) || 0, downloads: Number(p.downloads) || 0, updated: Number(p.updated) || 0,
                changelog: str(p.changelog), homepage: /^https:\/\//.test(str(p.homepage)) ? str(p.homepage) : '', fits: fits(p.nexus, mine), nexus: str(p.nexus), apps: [].concat(p.apps || ['vrc']).map(str), tags: [].concat(p.tags || []).map(str).slice(0, 8),
                installed: m ? m.version : '', update: !!(m && cmpVer(p.version, m.version) > 0),
                // 9.9: Kategorie, Bewertung (nur lesen), Bilder, Link zur Seite des Plugins auf der Webseite (dort bewerten)
                cat: cat(p.category), ...rate(p), screenshots: shots(p, base()), page: base() + '/market.php#' + encodeURIComponent(str(p.id)),
                // 9.4 Plugins 2.0: Format, Einstellungs-Seite, eigenes Panel (fehlt im Katalog: Format 1)
                format: Number(p.format) === 2 ? 2 : 1, settings: Number(p.settings) > 0 ? Math.min(40, Number(p.settings) | 0) : 0, panel: p.panel === true };
        });
        const cats = {}; items.forEach(i => { cats[i.cat] = (cats[i.cat] || 0) + 1; });
        return { items, cats, updates: items.filter(i => i.update).length, generated: idx.generated, key: this.pinned().slice(0, 12) };
    }
    /** Paket laden + prüfen → Ergebnis wie plug_inspect (Rechte-Dialog in der Oberfläche) */
    async get(id) {
        const idx = await this.load();
        const p = idx.plugins.find(x => x.id === str(id));
        if (!p || ![].concat(p.apps || ['vrc']).includes('vrc')) throw new UserError('Plugin nicht im Marktplatz gefunden (oder nur für D2 Nexus).');
        if (!fits(p.nexus, require('./vrchat').VERSION)) throw new UserError('Dieses Plugin braucht VRC Nexus ' + str(p.nexus) + ' – bitte zuerst die App aktualisieren.');
        const url = str(p.url);
        if (!url.startsWith(base() + '/market.php?dl=')) throw new UserError('Marktplatz: Paket-Adresse nicht erlaubt.');
        if (!(Number(p.size) > 0 && Number(p.size) <= MAX_PACK)) throw new UserError('Marktplatz: Paketgröße unzulässig.');
        let r;
        try { r = await this.fetch(url, { signal: AbortSignal.timeout(30000), redirect: 'error' }); } catch (e) { throw new UserError('Paket konnte nicht geladen werden.'); }
        if (!r.ok) throw new UserError('Paket: HTTP ' + r.status);
        const buf = Buffer.from(await r.arrayBuffer());
        if (buf.length > MAX_PACK || buf.length !== Number(p.size)) throw new UserError('Paket: Größe stimmt nicht mit dem Katalog überein.');
        if (crypto.createHash('sha256').update(buf).digest('hex') !== str(p.sha256).toLowerCase()) throw new UserError('Paket: Prüfsumme stimmt nicht – Installation abgebrochen.');
        const res = this.plugins().inspect(buf);
        if (res.manifest.id !== p.id || res.manifest.version !== p.version) throw new UserError('Paket passt nicht zum Katalog-Eintrag.');
        return Object.assign(res, { market: true });
    }
    relearn() { this.app.db.setSetting('market_key', ''); this.index = null; return { ok: true, msg: 'Der Marktplatz-Schlüssel wird beim nächsten Abruf neu gelernt.' }; }
}

module.exports = { Market, fits, cmpVer, base, CATS, cat, rate, shots };
