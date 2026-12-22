// SPDX-License-Identifier: AGPL-3.0-only
// Kurzschreibweise → SVG-Pfad (wie pi_path() im Website-Repo) und SVG-Pfad → Konturen für TrueType (Geraden und quadratische Bögen).
'use strict';
const n = v => String(Math.round(v * 100) / 100);

function pathData(d) {
    return d.replace(/@([cro])\(([^)]*)\)/g, (_, kind, args) => {
        const a = args.split(',').map(Number);
        if (kind === 'c') { const [x, y, r] = a; return `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0z`; }
        if (kind === 'r') { const [x, y, w, h] = a; return `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}z`; }
        const [x, y, w, h, e] = a;
        return `M${n(x + e)} ${n(y)}h${n(w - 2 * e)}q${n(e)} 0 ${n(e)} ${n(e)}v${n(h - 2 * e)}q0 ${n(e)} ${n(-e)} ${n(e)}h${n(2 * e - w)}q${n(-e)} 0 ${n(-e)} ${n(-e)}v${n(2 * e - h)}q0 ${n(-e)} ${n(e)} ${n(-e)}z`;
    });
}

/** elliptischer Bogen (SVG-Endpunktform) → quadratische Stücke */
function arc(x1, y1, rx, ry, rot, large, sweep, x2, y2) {
    if (!rx || !ry) return [[null, { x: x2, y: y2 }]];
    const phi = rot * Math.PI / 180, cos = Math.cos(phi), sin = Math.sin(phi);
    const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
    const px = cos * dx + sin * dy, py = -sin * dx + cos * dy;
    rx = Math.abs(rx); ry = Math.abs(ry);
    const l = px * px / (rx * rx) + py * py / (ry * ry);
    if (l > 1) { rx *= Math.sqrt(l); ry *= Math.sqrt(l); }
    const num = rx * rx * ry * ry - rx * rx * py * py - ry * ry * px * px;
    const co = (large !== sweep ? 1 : -1) * Math.sqrt(Math.max(0, num) / (rx * rx * py * py + ry * ry * px * px));
    const cxp = co * rx * py / ry, cyp = -co * ry * px / rx;
    const cx = cos * cxp - sin * cyp + (x1 + x2) / 2, cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
    const t1 = Math.atan2((py - cyp) / ry, (px - cxp) / rx);
    let dt = Math.atan2((-py - cyp) / ry, (-px - cxp) / rx) - t1;
    if (sweep && dt < 0) dt += 2 * Math.PI;
    if (!sweep && dt > 0) dt -= 2 * Math.PI;
    const steps = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 4) - 1e-6)), d = dt / steps;
    const at = (t, k = 1) => ({ x: cx + k * (rx * Math.cos(t) * cos - ry * Math.sin(t) * sin), y: cy + k * (rx * Math.cos(t) * sin + ry * Math.sin(t) * cos) });
    const out = [];
    for (let i = 0; i < steps; i++) {
        const a = t1 + i * d;
        out.push([at(a + d / 2, 1 / Math.cos(d / 2)), i === steps - 1 ? { x: x2, y: y2 } : at(a + d)]);
    }
    return out;
}

/** Pfad → Liste von Konturen; Punkt = { x, y, on } */
function contours(d) {
    const tok = d.match(/[a-zA-Z]|-?(?:\d*\.\d+|\d+\.?)(?:e-?\d+)?/g) || [];
    let i = 0, x = 0, y = 0, sx = 0, sy = 0, cmd = '', cur = null, lastC = null;
    const out = [];
    const num = () => Number(tok[i++]);
    // Bogen-Kennzeichen dürfen ohne Leerzeichen stehen („1 0“ oder „10“)
    const flag = () => { const s = tok[i]; if (s.length > 1 && /^[01]/.test(s)) { tok[i] = s.slice(1); return Number(s[0]); } i++; return Number(s); };
    const open = () => { if (!cur) { cur = [{ x, y, on: true }]; out.push(cur); sx = x; sy = y; } };
    const line = (nx, ny) => { open(); x = nx; y = ny; cur.push({ x, y, on: true }); };
    const quad = (c, p) => { open(); cur.push({ x: c.x, y: c.y, on: false }, { x: p.x, y: p.y, on: true }); x = p.x; y = p.y; };
    while (i < tok.length) {
        if (/[a-zA-Z]/.test(tok[i])) cmd = tok[i++];
        const rel = cmd === cmd.toLowerCase(), ox = rel ? x : 0, oy = rel ? y : 0;
        const C = cmd.toUpperCase();
        if (C !== 'C' && C !== 'S') lastC = null;
        if (C === 'M') { x = ox + num(); y = oy + num(); cur = null; sx = x; sy = y; open(); cmd = rel ? 'l' : 'L'; }
        else if (C === 'L') line(ox + num(), oy + num());
        else if (C === 'H') line(ox + num(), y);
        else if (C === 'V') line(x, oy + num());
        else if (C === 'Q') { const c = { x: ox + num(), y: oy + num() }; quad(c, { x: ox + num(), y: oy + num() }); }
        else if (C === 'C' || C === 'S') {
            const p0 = { x, y };
            const c1 = C === 'C' ? { x: ox + num(), y: oy + num() } : lastC ? { x: 2 * x - lastC.x, y: 2 * y - lastC.y } : p0;
            const c2 = { x: ox + num(), y: oy + num() }, p = { x: ox + num(), y: oy + num() };
            const at = t => ({ x: (1 - t) ** 3 * p0.x + 3 * (1 - t) ** 2 * t * c1.x + 3 * (1 - t) * t * t * c2.x + t ** 3 * p.x, y: (1 - t) ** 3 * p0.y + 3 * (1 - t) ** 2 * t * c1.y + 3 * (1 - t) * t * t * c2.y + t ** 3 * p.y });
            for (let k = 0; k < 4; k++) {
                const a = at(k / 4), m = at((k + 0.5) / 4), b = at((k + 1) / 4);
                quad({ x: 2 * m.x - (a.x + b.x) / 2, y: 2 * m.y - (a.y + b.y) / 2 }, b);
            }
            lastC = c2;
        } else if (C === 'A') {
            const rx = num(), ry = num(), rot = num(), large = flag(), sweep = flag(), nx = ox + num(), ny = oy + num();
            open();
            for (const [c, p] of arc(x, y, rx, ry, rot, large, sweep, nx, ny)) if (c) quad(c, p); else line(p.x, p.y);
            x = nx; y = ny;
        } else if (C === 'Z') { x = sx; y = sy; cur = null; }
        else throw new Error('Pfad-Befehl ' + cmd + ' wird nicht unterstützt: ' + d);
    }
    for (const c of out) { const a = c[0], b = c[c.length - 1]; if (c.length > 1 && b.on && Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01) c.pop(); }
    return out.filter(c => c.length > 2);
}
module.exports = { pathData, contours };
