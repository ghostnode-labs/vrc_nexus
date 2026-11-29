/* VRC Nexus 9.3 – 📸 Foto-Studio: volle Auflösung im Hintergrund rendern (OffscreenCanvas), damit das Fenster bei großen Bildern flüssig bleibt.
 * Bekommt { bmp (ImageBitmap), w, h, edit, type, quality }, antwortet { blob } oder { error }. Rechnung aus nexus-photocore.js. */
/* global importScripts, NexusPhotoCore, OffscreenCanvas */
importScripts('nexus-photocore.js');
self.onmessage = async ev => {
    const d = ev.data || {};
    try {
        const cv = NexusPhotoCore.render(d.bmp, d.w, d.h, d.edit, 1, (w, h) => new OffscreenCanvas(w, h));
        const blob = await cv.convertToBlob({ type: d.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', quality: d.quality });
        if (d.bmp && d.bmp.close) d.bmp.close();
        self.postMessage({ blob });
    } catch (e) { self.postMessage({ error: String((e && e.message) || e).slice(0, 200) }); }
};
