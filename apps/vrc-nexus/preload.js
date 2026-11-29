'use strict';
/*
 * VRC Nexus – Preload des Hauptfensters (contextIsolation + sandbox bleiben an).
 * Einzige Aufgabe: Voice 2.0 – einen MessagePort für Sprachrahmen beim Hauptprozess anfordern und an die Seite weiterreichen
 * (Muster aus der Electron-Doku: Port per window.postMessage in die Hauptwelt, weil contextBridge keine Ports überträgt).
 * Kein Node, keine weiteren Rechte für die Seite.
 */
const { contextBridge, ipcRenderer } = require('electron');

ipcRenderer.on('nexus-v2-port', e => {
    if (e.ports && e.ports[0]) window.postMessage({ nexusVoice2Port: 1 }, '*', [e.ports[0]]);
});
contextBridge.exposeInMainWorld('NexusVoice2Host', Object.freeze({ requestPort: () => ipcRenderer.send('nexus-v2-port') }));
