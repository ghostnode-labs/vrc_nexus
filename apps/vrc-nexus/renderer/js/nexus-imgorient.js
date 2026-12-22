/* SPDX-License-Identifier: AGPL-3.0-only */
/* Bilder VOR dem Entfernen der Metadaten richtig herum drehen: Kameras speichern die Drehung oft nur als EXIF-Angabe. Die App entfernt EXIF
 * (backend/albums.js) – also wird hier zuerst das Bild selbst gedreht (Chromium wendet die Angabe beim Dekodieren an, Canvas schreibt ohne EXIF).
 * Formate: JPEG APP1 „Exif“, PNG eXIf, WebP EXIF; Drehung = TIFF-Tag 0x0112. */
(function (root) {
    'use strict';
    const latin = (b, p, n) => String.fromCharCode.apply(null, b.subarray(p, p + n));
    function tiff(b, at, end) {
        if (latin(b, at, 6) === 'Exif\0\0') at += 6;
        if (at + 8 > end) return 1;
        const le = latin(b, at, 2) === 'II';
        const u16 = p => le ? b[p] | (b[p + 1] << 8) : (b[p] << 8) | b[p + 1];
        const u32 = p => le ? u16(p) + u16(p + 2) * 65536 : u16(p) * 65536 + u16(p + 2);
        const dir = at + u32(at + 4);
        if (dir + 2 > end) return 1;
        for (let i = 0, p = dir + 2; i < u16(dir) && p + 12 <= end; i++, p += 12) if (u16(p) === 0x0112) { const v = u16(p + 8); return v >= 1 && v <= 8 ? v : 1; }
        return 1;
    }
    /** EXIF-Drehung 1–8 (1 = keine) */
    function orientation(b) {
        if (b[0] === 0xff && b[1] === 0xd8) {
            for (let p = 2; p + 4 <= b.length && b[p] === 0xff;) {
                if (b[p + 1] === 0xff) { p++; continue; }
                const len = (b[p + 2] << 8) | b[p + 3];
                if (b[p + 1] === 0xda || len < 2) break;
                if (b[p + 1] === 0xe1 && latin(b, p + 4, 6) === 'Exif\0\0') return tiff(b, p + 4, Math.min(b.length, p + 2 + len));
                p += 2 + len;
            }
        } else if (b[0] === 0x89 && b[1] === 0x50) {
            for (let p = 8; p + 12 <= b.length;) {
                const len = ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
                if (latin(b, p + 4, 4) === 'eXIf') return tiff(b, p + 8, Math.min(b.length, p + 8 + len));
                p += 12 + len;
            }
        } else if (latin(b, 0, 4) === 'RIFF' && latin(b, 8, 4) === 'WEBP') {
            for (let p = 12; p + 8 <= b.length;) {
                const len = ((b[p + 7] << 24) | (b[p + 6] << 16) | (b[p + 5] << 8) | b[p + 4]) >>> 0;
                if (latin(b, p, 4) === 'EXIF') return tiff(b, p + 8, Math.min(b.length, p + 8 + len));
                p += 8 + len + (len & 1);
            }
        }
        return 1;
    }
    /** gedrehtes Bild als neue Datei; ohne Drehung die Datei selbst. Wirft, wenn sich ein gedrehtes Bild nicht neu zeichnen lässt. */
    async function upright(file) {
        const b = new Uint8Array(await file.arrayBuffer());
        if (orientation(b) === 1) return file;
        const bmp = await root.createImageBitmap(file, { imageOrientation: 'from-image' });
        try {
            const c = root.document.createElement('canvas');
            c.width = bmp.width; c.height = bmp.height;
            c.getContext('2d').drawImage(bmp, 0, 0);
            const type = ['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ? file.type : 'image/jpeg';
            const out = await new Promise(r => c.toBlob(r, type, 0.92));
            if (!out) throw new Error('canvas');
            return out;
        } finally { if (bmp.close) bmp.close(); }
    }
    const api = { orientation, upright };
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.NexusImgOrient = api;
}(typeof window !== 'undefined' ? window : this));
