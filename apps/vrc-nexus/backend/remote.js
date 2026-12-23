'use strict';
/*
 * Handy-Fernbedienung: kleine Webseite im Heimnetz (http://<PC-IP>:<Port>/#k=<Schlüssel>).
 * Eigener Server, eigener Schlüssel – die Stream-Deck-Schnittstelle bleibt nur auf 127.0.0.1.
 * Erlaubt nur wenige Befehle: Panik, Privat-Modus, Avatar-Paare, Grenzen-Karte, Spielzeug-Stärke/Stopp.
 * 9.4: Der Schlüssel steht nur noch im Fragment (#k=…, geht nie übers Netz) und wird nie mitgeschickt – jede Anfrage trägt
 *   eine HMAC-SHA256-Signatur (Zeit + Nonce, nur einmal gültig). Alte Links mit ?t= gehen nicht mehr (neuen Link am PC holen).
 *   Die Seite rechnet SHA-256/HMAC selbst (ohne Bibliothek), weil Browser über http:// im Heimnetz kein WebCrypto anbieten.
 */
const Z = require('./zeichen');   // eigene Zeichen (Schrift der Oberfläche) – alles, was die App verlässt, bleibt reiner Text
const http = require('http');
const os = require('os');
const crypto = require('crypto');
const { str, int, UserError } = require('./util');

const ALLOWED = ['nsfw_panic', 'nsfw_panic_full', 'nsfw_private', 'nsfw_avatar', 'nsfw_boundaries', 'toys_set', 'toys_stop', 'toys_status', 'toys_surprise', 'toys_pattern', 'toys_pattern_stop', 'nsfw_consent', 'toys_consent', 'toys_edge_release', 'toys_climax', 'toys_scene_stop'];
const DEF = { on: false, port: 17870, key: '' };
const WINDOW = 120000;
const b64u = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** Signatur einer Anfrage (gleich wie in der Seite unten) */
const remoteSig = (key, method, path, ts, nonce, body) => crypto.createHmac('sha256', Buffer.from(String(key).replace(/-/g, '+').replace(/_/g, '/'), 'base64')).update('nxr1|' + method + '|' + path + '|' + ts + '|' + nonce + '|' + (body || '')).digest('hex');

class Remote {
    constructor(app) { this.app = app; this.server = null; this.port = 0; this.error = ''; this.hits = 0; this.seen = new Map(); }
    cfg() {
        let c; try { c = Object.assign({}, DEF, JSON.parse(this.app.db.setting('remote_cfg', '{}'))); } catch (e) { c = Object.assign({}, DEF); }
        if (!c.key) { c.key = this.newToken(); delete c.token; this.write(c); }   // 9.4: alter (im Link mitgeschickter) Schlüssel wird ersetzt
        return c;
    }
    write(c) { this.app.db.setSetting('remote_cfg', JSON.stringify(c)); }
    newToken() { return b64u(crypto.randomBytes(32)); }
    ips() {
        const out = [];
        for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
        return out;
    }
    status() {
        const c = this.cfg();
        return { on: c.on, running: !!this.server, port: c.port, error: this.error, urls: this.ips().map(ip => 'http://' + ip + ':' + c.port + '/#k=' + c.key), token: c.key };
    }
    apply() {
        const c = this.cfg();
        const allowed = this.app.nsfw ? this.app.nsfw.access().features.includes('remote') : false;
        const want = c.on && allowed ? c.port : 0;
        if (want === this.port && (this.server || !want)) return;
        this.stopServer();
        if (!want) return;
        this.server = http.createServer((req, res) => this.handle(req, res).catch(e => this.json(res, e instanceof UserError ? 400 : 500, { error: e.message || 'Fehler' })));
        this.server.on('error', e => { this.error = e.code === 'EADDRINUSE' ? 'Port ' + want + ' ist schon belegt.' : e.message; this.server = null; this.port = 0; });
        this.server.listen(want, process.env.NEXUS_REMOTE_HOST || '0.0.0.0', () => { this.error = ''; });
        this.port = want;
    }
    stopServer() { if (this.server) this.server.close(); this.server = null; this.port = 0; }
    json(res, code, d) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(Z.klarAlles(d))); }
    /** 9.4: Signatur, Zeit und Nonce prüfen */
    ok(req, path, body) {
        const ts = str(req.headers['x-nexus-ts']), nonce = str(req.headers['x-nexus-nonce']), sig = str(req.headers['x-nexus-sig']);
        if (!/^\d{10,16}$/.test(ts) || !/^[0-9a-f]{32}$/.test(nonce) || !/^[0-9a-f]{64}$/.test(sig)) return false;
        const want = Buffer.from(remoteSig(this.cfg().key, req.method, path, ts, nonce, body), 'hex');
        if (!crypto.timingSafeEqual(want, Buffer.from(sig, 'hex'))) return false;
        if (Math.abs(Date.now() - Number(ts)) > WINDOW || this.seen.has(nonce)) return false;
        this.seen.set(nonce, Date.now());
        if (this.seen.size > 5000) for (const [n, t] of this.seen) if (Date.now() - t > 2 * WINDOW) this.seen.delete(n);
        return true;
    }
    async handle(req, res) {
        const url = new URL(req.url, 'http://x');
        // Seite selbst enthält nichts Geheimes – der Schlüssel kommt aus dem #Fragment des Links
        if (req.method === 'GET' && url.pathname === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' }); return res.end(PAGE); }
        let body = '';
        if (req.method === 'POST') for await (const c of req) { body += c; if (body.length > 4000) throw new UserError('Zu groß.'); }
        if (!this.ok(req, url.pathname, body)) {
            await new Promise(r => setTimeout(r, 400));
            const old = req.headers['x-nexus-remote'] || url.searchParams.get('t');
            return this.json(res, 401, { error: old ? 'Link veraltet – am PC den neuen Link öffnen (VRC Nexus 9.4).' : 'Falscher Schlüssel.' });
        }
        this.hits++;
        if (req.method === 'GET' && url.pathname === '/state') {
            const n = this.app.nsfw.state();
            return this.json(res, 200, { private: n.private, pairs: (n.cfg && n.cfg.pairs || []).map(p => ({ name: p.name, nsfw: n.current_avatar === p.nsfw })), boundaries: !!(n.cfg && (n.cfg.yes || n.cfg.maybe || n.cfg.no)),
                // Überraschung: welches Muster läuft, bleibt auch in den Daten geheim
                toys: n.toys && n.toys.pattern && n.toys.pattern.surprise ? Object.assign({}, n.toys, { pattern: Object.assign({}, n.toys.pattern, { id: '' }) }) : n.toys, world: this.app.game.state.worldName || '' });
        }
        if (req.method === 'POST' && url.pathname === '/act') {
            let d; try { d = JSON.parse(body || '{}'); } catch (e) { throw new UserError('Ungültig.'); }
            if (!ALLOWED.includes(str(d.act))) throw new UserError('Nicht erlaubt.');
            if (this.app.nsfwhub && !/^(nsfw_panic|nsfw_panic_full|nsfw_private|toys_stop|toys_consent|toys_status|toys_scene_stop|toys_pattern_stop)$/.test(str(d.act))) {
                const hg = this.app.nsfwhub.gate('phone');   // 9.4: gemeinsame Grenzen + Einverständnis „Handy-Fernbedienung“
                if (!hg.ok && hg.why !== 'locked') return this.json(res, 403, { error: hg.text });
            }
            return this.json(res, 200, await this.app.post(Object.assign({}, d, { act: str(d.act) }), {}));
        }
        return this.json(res, 404, { error: 'Nicht gefunden.' });
    }
    action(act, input) {
        this.app.nsfw.need('remote');
        const c = this.cfg();
        if (act === 'remote_cfg') {
            if (input.on !== undefined) c.on = input.on === '1' || input.on === true;
            if (input.port !== undefined) c.port = Math.max(1024, Math.min(65535, int(input.port) || 17870));
            if (input.new_token) c.key = this.newToken();
            this.write(c); this.apply();
            return Object.assign(this.status(), { msg: c.on ? 'Handy-Fernbedienung an.' : 'Handy-Fernbedienung aus.' });
        }
        if (act === 'remote_status') return this.status();
        throw new UserError('Unbekannte Aktion.');
    }
}

const PAGE = `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1"><meta name="robots" content="noindex">
<title>VRC Nexus – Fernbedienung</title><style>
:root{color-scheme:dark}body{margin:0;background:#0b0f15;color:#e2e8f0;font:16px/1.4 system-ui,sans-serif;padding:14px 14px 40px}
h1{font-size:1.1rem;margin:0 0 4px;color:#f5c242;letter-spacing:2px}small{color:#94a3b8}
.card{background:#121a24;border:1px solid #233142;border-radius:14px;padding:12px;margin:12px 0}
button{font:inherit;border:0;border-radius:12px;padding:14px;width:100%;background:#1e2b3a;color:#e2e8f0;margin:4px 0}
button.on{background:#38d5e6;color:#04121a;font-weight:700}
#panic{background:#dc2626;color:#fff;font-size:1.3rem;font-weight:800;padding:22px;letter-spacing:2px}
#stop{background:#7f1d1d;color:#fff;font-weight:700}
.dev{margin:10px 0}.dev b{display:flex;justify-content:space-between}
input[type=range]{width:100%;height:40px;accent-color:#f5c242}.pat{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}.pat button{flex:1 1 30%;margin:0;padding:10px 4px;font-size:.95rem}.err{color:#f87171}
</style></head><body>
<h1>VRC NEXUS</h1><small id="st">verbinde …</small>
<button id="panic">🚨 PANIK</button>
<div class="card"><button id="priv">🕶 Privat-Modus</button><div id="pairs"></div><button id="bnd" hidden>🟢🟡🔴 Grenzen-Karte in die Chatbox</button><button id="cons">🤝 „Alles okay?“ fragen</button></div>
<div class="card"><b>🎮 Spielzeug</b><div id="toys"><small>–</small></div><div id="pat" class="pat"></div><button id="surp">🎁 Überraschung</button><button id="stop">⏹ Alles stoppen</button></div>
<p class="err" id="err"></p>
<script>
// 9.4: Schlüssel nur aus dem #Fragment (geht nie übers Netz), danach auf diesem Handy gemerkt; jede Anfrage signiert (HMAC-SHA256, eigene Umsetzung)
let K='';try{const h=new URLSearchParams(location.hash.slice(1)).get('k');if(h){localStorage.setItem('nxr_k',h);history.replaceState(null,'',location.pathname)}K=localStorage.getItem('nxr_k')||''}catch(e){K=(new URLSearchParams(location.hash.slice(1)).get('k'))||''}
const KH=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
function sha(m){const l=m.length,n=((l+9+63)>>6)<<6,b=new Uint8Array(n);b.set(m);b[l]=128;const v=new DataView(b.buffer);v.setUint32(n-4,l*8>>>0);v.setUint32(n-8,Math.floor(l/536870912));
let H=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];const w=new Uint32Array(64),r=(x,k)=>x>>>k|x<<32-k;
for(let o=0;o<n;o+=64){for(let i=0;i<16;i++)w[i]=v.getUint32(o+4*i);for(let i=16;i<64;i++){const a=w[i-15],c=w[i-2];w[i]=(r(a,7)^r(a,18)^a>>>3)+w[i-7]+(r(c,17)^r(c,19)^c>>>10)+w[i-16]|0}
let[a,bb,c,d,e,f,g,h]=H;for(let i=0;i<64;i++){const t1=h+(r(e,6)^r(e,11)^r(e,25))+(e&f^~e&g)+KH[i]+w[i]|0,t2=(r(a,2)^r(a,13)^r(a,22))+(a&bb^a&c^bb&c)|0;h=g;g=f;f=e;e=d+t1|0;d=c;c=bb;bb=a;a=t1+t2|0}
H=[H[0]+a|0,H[1]+bb|0,H[2]+c|0,H[3]+d|0,H[4]+e|0,H[5]+f|0,H[6]+g|0,H[7]+h|0]}const out=new Uint8Array(32);H.forEach((x,i)=>new DataView(out.buffer).setUint32(4*i,x>>>0));return out}
function hmac(k,m){if(k.length>64)k=sha(k);const p=new Uint8Array(64),q=new Uint8Array(64);p.set(k);q.set(k);for(let i=0;i<64;i++){p[i]^=0x36;q[i]^=0x5c}const a=new Uint8Array(64+m.length);a.set(p);a.set(m,64);const b=new Uint8Array(96);b.set(q);b.set(sha(a),64);return sha(b)}
const U8=s=>new TextEncoder().encode(s),HX=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
const KB=(()=>{try{const s=atob(K.replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(s,c=>c.charCodeAt(0))}catch(e){return new Uint8Array(0)}})();
function req(path,body){const m=body===undefined?'GET':'POST',ts=String(Date.now()),n=HX(crypto.getRandomValues(new Uint8Array(16))),b=body===undefined?'':JSON.stringify(body);
return fetch(path,{method:m,headers:Object.assign({'X-Nexus-Ts':ts,'X-Nexus-Nonce':n,'X-Nexus-Sig':HX(hmac(KB,U8('nxr1|'+m+'|/'+path+'|'+ts+'|'+n+'|'+b)))},m==='POST'?{'Content-Type':'application/json'}:{}),body:m==='POST'?b:undefined})}
const $=s=>document.querySelector(s),E=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
async function act(a,d){try{const r=await req('act',Object.assign({act:a},d||{}));const j=await r.json();if(j.error)throw new Error(j.error);$('#err').textContent='';if(j.msg)$('#st').textContent=j.msg;load();return j}catch(e){$('#err').textContent='⚠ '+e.message}}
let drag=false,timer=null;
async function load(){if(KB.length<16){$('#err').textContent='⚠ Bitte den Link (oder QR-Code) vom PC öffnen: VRC Nexus → 🔞 → Handy-Fernbedienung.';return}try{const r=await req('state');const d=await r.json();if(d.error)throw new Error(d.error);
$('#priv').classList.toggle('on',d.private);$('#priv').textContent=d.private?'🕶 Privat-Modus AN':'🕶 Privat-Modus aus';
$('#pairs').innerHTML=d.pairs.map((p,i)=>'<button data-i="'+i+'" class="'+(p.nsfw?'on':'')+'">'+(p.nsfw?'🔞 ':'🙂 ')+E(p.name||'Avatar '+(i+1))+'</button>').join('');
$('#bnd').hidden=!d.boundaries;
const t=d.toys;if(!drag)$('#toys').innerHTML=!t||!t.connected?'<small>Intiface nicht verbunden – in VRC Nexus verbinden.</small>':!t.devices.length?'<small>Keine Geräte gefunden.</small>':
'<div class="dev"><b>Alle <span id="lv-all"></span></b><input type="range" min="0" max="100" value="0" data-dev="all"></div>'+t.devices.map(x=>'<div class="dev"><b>'+E(x.name)+' <span>'+x.level+' %</span></b><input type="range" min="0" max="100" value="'+x.level+'" data-dev="'+x.index+'"></div>').join('');
$('#pat').innerHTML=t&&t.connected&&t.devices.length?(t.patterns||[]).map(p=>'<button data-p="'+p.id+'" class="'+(t.pattern&&t.pattern.id===p.id&&!t.pattern.surprise?'on':'')+'">'+E(p.name)+'</button>').join('')+(t.pattern?'<button data-p="">⏸ Muster aus</button>':''):'';
$('#st').textContent=d.world?'🌐 '+d.world:'verbunden';$('#err').textContent=''}catch(e){$('#err').textContent='⚠ '+e.message}}
$('#panic').onclick=()=>act('nsfw_panic_full');$('#priv').onclick=()=>act('nsfw_private');$('#bnd').onclick=()=>act('nsfw_boundaries');$('#stop').onclick=()=>act('toys_stop');$('#surp').onclick=()=>act('toys_surprise');$('#cons').onclick=()=>act('nsfw_consent');
$('#pat').onclick=e=>{const b=e.target.closest('[data-p]');if(b)act(b.dataset.p?'toys_pattern':'toys_pattern_stop',{id:b.dataset.p,speed:1,strength:60})};
$('#pairs').onclick=e=>{const b=e.target.closest('[data-i]');if(b)act('nsfw_avatar',{i:b.dataset.i})};
$('#toys').addEventListener('input',e=>{const r=e.target.closest('[data-dev]');if(!r)return;drag=true;const s=r.previousElementSibling.querySelector('span');if(s)s.textContent=r.value+' %';clearTimeout(timer);timer=setTimeout(()=>req('act',{act:'toys_set',device:r.dataset.dev,level:r.value/100}),60)});
$('#toys').addEventListener('change',()=>{drag=false});
load();setInterval(()=>{if(!drag)load()},2500);
</script></body></html>`;

module.exports = { Remote, ALLOWED, remoteSig };
