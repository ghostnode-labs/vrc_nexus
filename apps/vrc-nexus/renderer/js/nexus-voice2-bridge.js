'use strict';
/* VRC Nexus – Voice 2.0 Etappe 4: Brücke zwischen dem Audio-Modul (nexus-voice2-audio.js) und backend/voice2.js.
 *
 * Transport: ein MessagePort (main.js → preload.js → window.postMessage), nicht der normale „nexus.php“-Weg.
 * Nachrichten vom Backend: {t:'audio'|'mute'|'unmute'|'deaf'|'volume'|'remove'|'ptt'|'cfg'|'start'|'stop'|'state'}.
 * Nachrichten ans Backend: {t:'hello'} und {t:'audio', frame, opus: Uint8Array, terminator}.
 * 'mute' (u. a. Panik) ruft SOFORT audio.muteNow() – das Backend verwirft unabhängig davon jeden Rahmen.
 * Läuft im Renderer (window.NexusVoice2Bridge) und in Node (require) für Tests.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.NexusVoice2Bridge = factory();
}(typeof self !== 'undefined' ? self : this, function () {
    /**
     * @param {MessagePort} port
     * @param {() => object|null} getAudio   liefert die aktuelle Voice2Audio-Instanz (oder null, solange keine läuft)
     * @param {{onState?:Function, onStart?:Function, onStop?:Function}} [hooks]
     */
    function attach(port, getAudio, hooks = {}) {
        const call = (fn, ...a) => { const au = getAudio(); if (au && typeof au[fn] === 'function') { try { au[fn](...a); } catch { } } };
        function handle(m) {
            if (!m || typeof m !== 'object') return;
            switch (m.t) {
                case 'audio': call('receive', { session: m.session, frame: m.frame, opus: m.opus, terminator: !!m.terminator }); break;
                case 'mute': call('muteNow'); break;
                case 'unmute': call('setMuted', false); break;
                case 'deaf': call('setDeafened', !!m.on); break;
                case 'volume': call('setSpeakerVolume', m.session, m.volume); call('setSpeakerMuted', m.session, !!m.muted); break;
                case 'remove': call('removeSpeaker', m.session); break;
                case 'ptt': call('setPtt', !!m.down); break;
                case 'cfg': call('setMode', m.mode); call('setPttKey', m.ptt_key); call('setVad', { threshold: m.vad_threshold }); break;
                case 'start': if (m.muted) call('muteNow'); if (hooks.onStart) { try { hooks.onStart(m); } catch { } } break;
                case 'stop': call('stop'); if (hooks.onStop) { try { hooks.onStop(m); } catch { } } break;
                case 'state': if (hooks.onState) { try { hooks.onState(m.status); } catch { } } break;
                default: break;
            }
        }
        const onMsg = e => handle(e && e.data);
        if (typeof port.addEventListener === 'function') port.addEventListener('message', onMsg); else port.onmessage = onMsg;
        if (typeof port.start === 'function') port.start();
        port.postMessage({ t: 'hello' });
        return {
            handle,
            /** als `send` in Voice2Audio eintragen: ({frame, opus, terminator}) */
            send(f) { if (!f) return; try { port.postMessage({ t: 'audio', frame: f.frame, opus: f.opus, terminator: !!f.terminator }); } catch { } },
            detach() { if (typeof port.removeEventListener === 'function') port.removeEventListener('message', onMsg); else port.onmessage = null; try { port.close(); } catch { } },
        };
    }

    /** Port beim Hauptprozess anfordern (nur in der Windows-App mit preload.js). → Promise<MessagePort|null> */
    function requestPort(win, timeoutMs = 5000) {
        return new Promise(resolve => {
            const host = win && win.NexusVoice2Host;
            if (!host || typeof host.requestPort !== 'function') return resolve(null);
            let done = false;
            const fin = p => { if (done) return; done = true; win.removeEventListener('message', onMsg); clearTimeout(t); resolve(p); };
            const onMsg = e => { if (e.source === win && e.data && e.data.nexusVoice2Port === 1 && e.ports && e.ports[0]) fin(e.ports[0]); };
            const t = setTimeout(() => fin(null), timeoutMs);
            win.addEventListener('message', onMsg);
            host.requestPort();
        });
    }

    return { attach, requestPort };
}));
