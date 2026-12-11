'use strict';
/*
 * 9.7.x: DNS-Ausweichweg für die GhostNode-Server (Anlass 2026-12-11: Domain beim Registrar auf „clientHold“ → NXDOMAIN,
 * obwohl der Server läuft). Eigene Umsetzung für GhostNode Labs, nur Node-Bordmittel (dns, net).
 *
 * Wie es wirkt:
 *  • Die normale DNS-Auflösung hat IMMER Vorrang. Nur wenn sie für einen Namen aus der festen Positivliste (HOSTS) mit einem
 *    echten DNS-Fehler scheitert (ENOTFOUND/NXDOMAIN, EAI_AGAIN, ESERVFAIL …), liefert lookup() die eingebaute Server-IP.
 *  • Verbunden wird dann zur IP, aber TLS-SNI, Host-Kopfzeile und Zertifikatsprüfung bleiben auf dem NAMEN
 *    (z. B. ghostnode-labs.dev). Es gibt nie https://<IP> und nie eine abgeschaltete Zertifikatsprüfung – eine falsche IP
 *    kann also nichts vortäuschen, sie scheitert an der Prüfung.
 *  • Der Rückfall wird 5 Minuten gemerkt (kein langes Warten auf DNS bei jeder Anfrage); danach wird DNS wieder gefragt
 *    und bei Erfolg sofort wieder normal aufgelöst.
 *  • install() hängt lookup() in den globalen undici-Dispatcher von Node (globales fetch UND globales WebSocket – alle
 *    Verbindungen der App zu GhostNode laufen darüber) und in https.globalAgent; tls.connect-Aufrufe (Mumble) bekommen
 *    lookup als Option. Für Chromium (Bilder, eingebettete Webseite) gibt es tunnel() + pac(): nur während eines Ausfalls
 *    ein lokaler CONNECT-Tunnel, der ausschließlich Namen der Positivliste auf Port 443 zur IP durchreicht – TLS bleibt
 *    Ende-zu-Ende zwischen Chromium und Server (Chromium prüft das Zertifikat auf den Namen).
 *
 * Grenzen (ehrlich): wirkt nur, solange das HTTPS-Zertifikat des Servers gültig ist (die Verlängerung bei Let's Encrypt
 * braucht funktionierendes DNS) und die eingebaute IP stimmt. Server-Umzug → IP hier nachtragen (Liste, neue vorn).
 * Kein UI-Feld für eine eigene IP (niemand soll Nutzer auf fremde IPs lenken); nur NEXUS_FALLBACK_IP für Tests.
 */
const dns = require('dns');
const net = require('net');
// Android-Bündel (apps/vrc-nexus-android): net/dns sind dort Attrappen, die beim Aufruf werfen – dann einfache Prüfung
const isIP = x => { try { return net.isIP(x); } catch (e) { return /^(\d{1,3}\.){3}\d{1,3}$/.test(String(x)) ? 4 : 0; } };

/** Namen, für die der Ausweichweg gilt (nur exakt diese – keine Platzhalter) */
const HOSTS = ['ghostnode-labs.dev', 'www.ghostnode-labs.dev', 'hr.ghostnode-labs.dev', 'voice.ghostnode-labs.dev', 'ghostnode-labs.de', 'www.ghostnode-labs.de'];   // 9.7.2: + Zweit-Domain
/** eingebaute Server-Adressen (IPv4/IPv6), in Vorrang-Reihenfolge */
const IPS = ['45.93.249.81'];
/**
 * Login-Dienst (Besitzerin 2026-12-11): eigene Server-IP nur für die GhostNode-Anmeldung – dort ist serverseitig alles außer den
 * Anmelde-Pfaden gesperrt. Nur das Anmeldefenster (backend/loginwin.js) nutzt sie im Ausweichfall zuerst, bei Verbindungsfehler
 * die IPS. Alle übrigen Verbindungen der App nehmen NIE diese IP.
 */
const LOGIN_IPS = ['45.81.234.104'];
/** IP-Folge für den Login-Weg */
const loginIps = (inst = DEFAULT) => (parseIps(process.env.NEXUS_FALLBACK_IP).length ? inst.ips() : [...LOGIN_IPS, ...inst.ips()])   // NEXUS_FALLBACK_IP (Tests) ersetzt beide
    .filter((x, i, a) => isIP(x) && a.indexOf(x) === i);
/** DNS-Fehler, bei denen der Ausweichweg greift (keine Zeitüberschreitung der Verbindung, kein TLS-Fehler) */
const DNS_FAIL = new Set(['ENOTFOUND', 'EAI_NONAME', 'EAI_AGAIN', 'EAI_FAIL', 'ESERVFAIL', 'ENODATA', 'EAI_NODATA']);
const HOLD_MS = 5 * 60000;
const NOTE = 'DNS-Ausweichweg aktiv (Server per IP, Zertifikat geprüft)';
const LIMIT = 'Wirkt nur, solange das HTTPS-Zertifikat des Servers gültig ist und die eingebaute IP stimmt.';

const normHost = h => String(h || '').trim().toLowerCase().replace(/\.$/, '');
/** IP-Liste aus Text („1.2.3.4, ::1“) – Ungültiges wird verworfen */
function parseIps(s) { return String(s || '').split(/[\s,;]+/).map(x => x.trim()).filter(x => isIP(x)); }

/**
 * Eigene Instanz (Tests: eigene Namen, IPs und DNS-Attrappe).
 * @param {object} [o]
 * @param {string[]} [o.hosts]   Positivliste
 * @param {string[]} [o.ips]     Ausweich-IPs
 * @param {Function} [o.resolve] DNS-Funktion wie dns.lookup (Standard: dns.lookup zur Aufrufzeit)
 * @param {Function} [o.now]
 * @param {Function} [o.log]     einmaliger Hinweis beim ersten Greifen
 */
function create(o = {}) {
    const hosts = new Set((o.hosts || HOSTS).map(normHost));
    const envIps = parseIps(process.env.NEXUS_FALLBACK_IP);
    const ips = (o.ips || (envIps.length ? envIps : IPS)).filter(x => isIP(x));
    const resolve = o.resolve || ((h, opt, cb) => dns.lookup(h, opt, cb));
    const now = o.now || Date.now;
    let log = o.log || (m => console.warn('[VRC Nexus] ' + m));
    const held = new Map();   // Name → { until, used }
    const listeners = new Set();
    let logged = false, wasActive = false, timer = null;
    const info = {};   // vom Host gesetzt: installed (install() geklappt?), chromium ('' | 'proxy' | 'switch')
    /** Ablauf ohne Nutzung muss „aus“ melden (Tunnel + PAC gehen weg) – Prüfung jede Minute, hält den Prozess nicht wach */
    function watch() {
        if (timer) return;
        timer = setInterval(() => { emit(); if (!wasActive) { clearInterval(timer); timer = null; } }, 60000);
        if (timer.unref) timer.unref();
    }

    function emit() {
        const a = active();
        if (a === wasActive) return;
        wasActive = a;
        for (const fn of listeners) { try { fn(a); } catch (e) { /* egal */ } }
    }
    function active() { for (const v of held.values()) if (now() - v.used < 3 * HOLD_MS) return true; return false; }
    function pick(family) {
        const fam = Number(family) || 0;
        return ips.filter(ip => !fam || isIP(ip) === fam);
    }
    function answer(host, options, cb) {
        const list = pick(options.family);
        const h = held.get(host); if (h) h.used = now();
        if (options.all) return cb(null, list.map(address => ({ address, family: isIP(address) })));
        return cb(null, list[0], isIP(list[0]));
    }
    /** Ersatz für dns.lookup (gleiche Signatur: (name, [optionen|family], callback)) */
    function lookup(hostname, options, cb) {
        if (typeof options === 'function') { cb = options; options = {}; }
        if (typeof options === 'number') options = { family: options };
        options = options || {};
        const host = normHost(hostname);
        if (!hosts.has(host) || !ips.length) return resolve(hostname, options, cb);
        const h = held.get(host);
        if (h && h.until > now() && pick(options.family).length) { process.nextTick(() => answer(host, options, cb)); return; }
        resolve(hostname, options, (err, ...rest) => {
            if (!err) {
                if (held.delete(host)) emit();   // DNS geht wieder → normal
                return cb(null, ...rest);
            }
            if (!DNS_FAIL.has(err.code) || !pick(options.family).length) return cb(err, ...rest);
            held.set(host, { until: now() + HOLD_MS, used: now(), code: String(err.code) });
            watch();
            if (!logged) { logged = true; try { log(NOTE + ' – ' + host + ': ' + err.code + '. ' + LIMIT); } catch (e) { /* egal */ } }
            emit();
            answer(host, options, cb);
        });
    }
    /** Zustand für die Diagnose (keine IPs im Bericht nötig – nur ob und für welche Namen) */
    function status() {
        emit();   // abgelaufen → „aus“ melden
        const list = [...held.entries()].filter(([, v]) => now() - v.used < 3 * HOLD_MS).map(([k, v]) => ({ host: k, code: v.code }));
        return { active: list.length > 0, hosts: list, note: list.length ? NOTE : '', limit: LIMIT, installed: info.installed, chromium: info.chromium || '' };
    }
    return {
        lookup, status, active, isListed: h => hosts.has(normHost(h)), ips: () => ips.slice(), hosts: () => [...hosts],
        onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
        setLog(fn) { if (typeof fn === 'function') log = fn; },
        setInfo(o) { Object.assign(info, o || {}); },
        tick: emit,
        _held: held,
    };
}

const DEFAULT = create();
let installed = false;

let saved = null, httpsSet = null;
/**
 * lookup() in die Netzwege von Node einhängen. Gibt true zurück, wenn der undici-Dispatcher (fetch + WebSocket) umgestellt wurde.
 * Abschaltbar mit NEXUS_NO_DNS_FALLBACK=1. extra: zusätzliche TLS-Optionen (nur Tests, z. B. eigene Test-CA).
 */
function install(inst = DEFAULT, extra = {}) {
    if (installed) return true;
    if (/^(1|true|on)$/i.test(String(process.env.NEXUS_NO_DNS_FALLBACK || ''))) return false;
    try {
        const https = require('https');
        if (https.globalAgent && https.globalAgent.options && !https.globalAgent.options.lookup) { https.globalAgent.options.lookup = inst.lookup; httpsSet = inst.lookup; }
    } catch (e) { /* egal */ }
    try {
        // Node legt seinen undici-Dispatcher beim ersten Zugriff auf WebSocket/fetch an – danach dessen Klasse (Agent) mit eigenem lookup
        void globalThis.WebSocket; void globalThis.fetch;
        const S = Symbol.for('undici.globalDispatcher.1');
        const cur = globalThis[S];
        const Agent = cur && cur.constructor;
        if (typeof Agent !== 'function' || Agent.name !== 'Agent') return false;
        saved = cur;
        globalThis[S] = new Agent({ connect: Object.assign({}, extra, { lookup: inst.lookup }) });
        installed = true;
        return true;
    } catch (e) { return false; }
}

/** nur für Tests: vorherigen Dispatcher zurück */
function _uninstall() {
    if (!installed) return;
    globalThis[Symbol.for('undici.globalDispatcher.1')] = saved;
    try { const https = require('https'); if (httpsSet && https.globalAgent.options.lookup === httpsSet) delete https.globalAgent.options.lookup; } catch (e) { /* egal */ }
    installed = false; saved = null; httpsSet = null;
}

/**
 * Lokaler CONNECT-Tunnel für Chromium (nur während eines Ausfalls). Nimmt nur „CONNECT <Name der Positivliste>:443“ an,
 * verbindet zur Ausweich-IP und reicht die Bytes unverändert durch – TLS und Zertifikatsprüfung macht Chromium selbst.
 * @returns {Promise<{port:number, close:Function}>}
 */
function tunnel(inst = DEFAULT, o = {}) {
    const connect = o.connect || ((port, host) => net.connect({ port, host, lookup: inst.lookup }));
    const allowPort = o.port || 443;
    const srv = net.createServer(c => {
        let buf = Buffer.alloc(0), done = false;
        c.setTimeout(15000, () => c.destroy());
        c.on('error', () => {});
        const deny = code => { if (done) return; done = true; c.end('HTTP/1.1 ' + code + '\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'); };
        c.on('data', function onData(d) {
            if (done) return;
            buf = Buffer.concat([buf, d]);
            const end = buf.indexOf('\r\n\r\n');
            if (end < 0) { if (buf.length > 8192) deny('431 Request Header Fields Too Large'); return; }
            c.pause();   // nichts verlieren, bis die Gegenseite steht (pipe() setzt fort)
            c.removeListener('data', onData);
            const m = /^CONNECT ([a-z0-9.-]{1,253}):(\d{1,5}) HTTP\/1\.[01]\r\n/i.exec(buf.slice(0, end + 2).toString('latin1'));
            if (!m || Number(m[2]) !== allowPort || !inst.isListed(m[1])) return deny('403 Forbidden');
            done = true;
            const rest = buf.slice(end + 4);
            const host = normHost(m[1]);
            // o.targets: feste IP-Folge (Login-Weg: erst LOGIN_IPS, bei Verbindungsfehler IPS) – sonst connect() mit lookup
            const targets = o.targets ? o.targets(host).filter(x => isIP(x)) : null;
            let i = 0;
            const attempt = () => {
                let opened = false, retry = false;
                const up = targets ? net.connect({ port: o.dialPort || allowPort, host: targets[i] }) : connect(allowPort, host);
                up.setTimeout(o.connectTimeout || 15000, () => up.destroy(new Error('Zeitüberschreitung')));
                up.on('error', () => {
                    if (!opened && targets && i + 1 < targets.length) { retry = true; i++; return attempt(); }   // nächste IP
                    if (opened) c.destroy();   // nach dem Aufbau: TLS-Strom läuft schon – keine HTTP-Antwort mehr hineinschreiben
                    else if (!c.destroyed) c.end('HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n');
                });
                up.once('connect', () => {
                    opened = true;
                    const idle = o.idleMs || 5 * 60000;   // Leerlauf-Zeitlimit
                    up.setTimeout(idle, () => up.destroy()); c.setTimeout(idle, () => c.destroy());
                    c.write('HTTP/1.1 200 Connection Established\r\n\r\n');
                    if (rest.length) up.write(rest);
                    c.pipe(up); up.pipe(c);
                });
                c.on('close', () => up.destroy());
                up.on('close', () => { if (!retry) c.destroy(); });
            };
            if (targets && !targets.length) return void c.end('HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n');
            attempt();
        });
    });
    srv.maxConnections = o.maxConnections || 64;
    return new Promise((res, rej) => {
        srv.once('error', rej);
        srv.listen(0, '127.0.0.1', () => res({ port: srv.address().port, close: () => new Promise(r => srv.close(() => r())), server: srv }));
    });
}

/** PAC-Skript: nur die Namen der Positivliste über den lokalen Tunnel, alles andere direkt */
function pac(port, inst = DEFAULT) {
    const list = JSON.stringify(inst.hosts());
    return 'function FindProxyForURL(url, host) { var h = String(host).toLowerCase(); var l = ' + list + ';'
        + ' for (var i = 0; i < l.length; i++) if (h === l[i]) return "PROXY 127.0.0.1:' + Number(port) + '"; return "DIRECT"; }';
}

module.exports = {
    HOSTS, IPS, LOGIN_IPS, loginIps, DNS_FAIL, HOLD_MS, NOTE, LIMIT, create, parseIps, install, _uninstall, tunnel, pac,
    lookup: (...a) => DEFAULT.lookup(...a), status: () => DEFAULT.status(), onChange: fn => DEFAULT.onChange(fn), default: DEFAULT,
};
