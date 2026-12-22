/* SPDX-License-Identifier: AGPL-3.0-only */
/* Bilder VOR dem Entfernen der Metadaten richtig herum drehen: Kameras speichern die Drehung oft nur als EXIF-Angabe. Die App entfernt EXIF
 * (backend/albums.js) – also wird hier zuerst das Bild selbst gedreht. Gedreht wird immer hier und genau einmal: die Angabe wird in einer Kopie
 * vor dem Dekodieren auf „keine“ gesetzt (Chromium wendet sie bei JPEG und PNG selbst an, bei WebP nicht). Canvas schreibt ohne EXIF.
 * Formate: JPEG APP1 „Exif“, PNG eXIf, WebP EXIF; Drehung = TIFF-Tag 0x0112. */
(function (root) {
    'use strict';
    const latin = (b, p, n) => String.fromCharCode.apply(null, b.subarray(p, p + n));
    const NONE = { o: 1 };
    /** → { o: Drehung 1–8, set(): Angabe in b auf 1 setzen } */
    function tiff(b, at, end) {
        if (latin(b, at, 6) === 'Exif\0\0') at += 6;
        if (at + 8 > end) return NONE;
        const le = latin(b, at, 2) === 'II';
        const u16 = p => le ? b[p] | (b[p + 1] << 8) : (b[p] << 8) | b[p + 1];
        const u32 = p => le ? u16(p) + u16(p + 2) * 65536 : u16(p) * 65536 + u16(p + 2);
        const dir = at + u32(at + 4);
        if (dir + 2 > end) return NONE;
        for (let i = 0, p = dir + 2; i < u16(dir) && p + 12 <= end; i++, p += 12) if (u16(p) === 0x0112) {
            const v = u16(p + 8);
            return v > 1 && v <= 8 ? { o: v, set() { b[p + 8] = le ? 1 : 0; b[p + 9] = le ? 0 : 1; } } : NONE;
        }
        return NONE;
    }
    /** Format und Drehung aus den Bytes (nie aus dem Dateinamen) */
    function find(b) {
        if (b[0] === 0xff && b[1] === 0xd8) {
            for (let p = 2; p + 4 <= b.length && b[p] === 0xff;) {
                if (b[p + 1] === 0xff) { p++; continue; }
                const len = (b[p + 2] << 8) | b[p + 3];
                if (b[p + 1] === 0xda || len < 2) break;
                if (b[p + 1] === 0xe1 && latin(b, p + 4, 6) === 'Exif\0\0') return Object.assign({ type: 'image/jpeg' }, tiff(b, p + 4, Math.min(b.length, p + 2 + len)));
                p += 2 + len;
            }
        } else if (b[0] === 0x89 && b[1] === 0x50) {
            for (let p = 8; p + 12 <= b.length;) {
                const len = ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
                if (latin(b, p + 4, 4) === 'eXIf') return Object.assign({ type: 'image/png' }, tiff(b, p + 8, Math.min(b.length, p + 8 + len)));
                p += 12 + len;
            }
        } else if (latin(b, 0, 4) === 'RIFF' && latin(b, 8, 4) === 'WEBP') {
            for (let p = 12; p + 8 <= b.length;) {
                const len = ((b[p + 7] << 24) | (b[p + 6] << 16) | (b[p + 5] << 8) | b[p + 4]) >>> 0;
                if (latin(b, p, 4) === 'EXIF') return Object.assign({ type: 'image/webp' }, tiff(b, p + 8, Math.min(b.length, p + 8 + len)));
                p += 8 + len + (len & 1);
            }
        }
        return NONE;
    }
    /** EXIF-Drehung 1–8 (1 = keine) */
    const orientation = b => find(b).o;
    /** Abbildung der gespeicherten Bildpunkte (w × h) auf das aufrechte Bild */
    const matrix = (o, w, h) => ({ 2: [-1, 0, 0, 1, w, 0], 3: [-1, 0, 0, -1, w, h], 4: [1, 0, 0, -1, 0, h], 5: [0, 1, 1, 0, 0, 0], 6: [0, 1, -1, 0, h, 0], 7: [0, -1, -1, 0, h, w], 8: [0, -1, 1, 0, 0, w] }[o]);
    /** gedrehtes Bild als neue Datei; ohne Drehung die Datei selbst. Wirft, wenn sich ein gedrehtes Bild nicht neu zeichnen lässt. */
    async function upright(file) {
        const b = new Uint8Array(await file.arrayBuffer()), f = find(b);
        if (f.o === 1) return file;
        f.set();
        const bmp = await root.createImageBitmap(new root.Blob([b], { type: f.type }));
        try {
            const w = bmp.width, h = bmp.height, c = root.document.createElement('canvas'), x = c.getContext('2d');
            c.width = f.o > 4 ? h : w; c.height = f.o > 4 ? w : h;
            x.setTransform.apply(x, matrix(f.o, w, h));
            x.drawImage(bmp, 0, 0);
            const out = await new Promise(r => c.toBlob(r, f.type, 0.92));
            if (!out) throw new Error('canvas');
            return out;
        } finally { if (bmp.close) bmp.close(); }
    }
    const api = { orientation, upright };
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.NexusImgOrient = api;
}(typeof window !== 'undefined' ? window : this));
