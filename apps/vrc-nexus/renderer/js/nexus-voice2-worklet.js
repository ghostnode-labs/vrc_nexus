/* VRC Nexus – Voice 2.0: Aufnahme-Prozessor (AudioWorklet). Reicht jeden Mono-Block an die Seite weiter (nexus-voice2-audio.js).
 * 9.4: als eigene Datei statt blob:-URL, damit die Seite mit script-src 'self' auskommt. */
class NexusV2Capture extends AudioWorkletProcessor {
    process(inputs) {
        const c = inputs[0] && inputs[0][0];
        if (c) this.port.postMessage(c.slice(0));
        return true;
    }
}
registerProcessor('nexus-v2-capture', NexusV2Capture);
