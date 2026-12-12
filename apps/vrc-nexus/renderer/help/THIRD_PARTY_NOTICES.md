# Third-party notices

VRC Nexus is free software under the **GNU Affero General Public License v3.0 only** (AGPL-3.0-only, see `LICENSE`).
The following parts are taken from, or are closely based on, other open-source projects. Their licences (MIT, compatible with the AGPL)
require that the copyright notice and the licence text are kept; both are reproduced below. In the app the same text is available under
**Einstellungen → Über → Danke → Lizenzen anzeigen**, and every page that contains such a part shows a small ⓘ with the origin.

Paths are relative to `apps/vrc-nexus/`.

## 1. VRCX

- Project: VRCX – https://github.com/vrcx-team/VRCX
- Version studied/used: commit `f61760d`
- Licence: MIT, Copyright (c) 2019-2026 pypy and individual contributors.
- Kind: "adopted" = logic taken over and adapted; "based on" = structure studied, own implementation.

| File in VRC Nexus | Origin in VRCX | Kind | Used for |
| --- | --- | --- | --- |
| `backend/pipeline.js` | `src/services/websocket.js` | adopted | Live connection to VRChat (WebSocket pipeline) |
| `backend/vrcaccounts.js` | `src/views/Login/components/QrLogin.vue`, `src/api/auth.ts`, `src/stores/auth.js` | adopted | QR sign-in (device code), resend of the e-mail code |
| `renderer/js/nexus.js` (sign-in block "QR-Anmeldung") | `src/views/Login/components/QrLogin.vue` | adopted | Sign-in page |
| `backend/p4.js` | `src/shared/utils/userTransforms.js` | adopted | Trust/tag chips on profiles |
| `backend/deco.js` | `src/components/IconFrame.vue`, `ProfileEffect.vue` | adopted | Profile decorations (icon frame, effects) |
| `renderer/js/nexus-deco.js` | `src/components/IconFrame.vue`, `ProfileEffect.vue` | adopted | Profile decorations in the lists |
| `backend/instx.js` | `src/stores/instance.js`, `src/components/dialogs/InstanceAnnouncementDialog.vue`, `src/components/dialogs/GroupDialog/useGroupModerationData.js`, `NewInstanceDialog.vue` | based on | Instance/world window, group log |
| `renderer/js/nexus-instx.js` | `src/components/dialogs/NewInstanceDialog.vue` | based on | Instance options |

No VRCX design, name or branding is used.

### Licence text (VRCX)

```
MIT License

Copyright (c) 2019-2026 pypy and individual contributors.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 2. qrcode-generator

- Project: qrcode-generator 1.4.4 – https://github.com/kazuhikoarase/qrcode-generator (npm `qrcode-generator`)
- Licence: MIT, Copyright (c) 2009 Kazuhiko Arase
- Files in VRC Nexus: `backend/vendor/qrcode-generator.js` (unchanged copy of `qrcode.js`; used by `backend/vrcaccounts.js` for the QR sign-in)
- "QR Code" is a registered trademark of DENSO WAVE INCORPORATED.

### Licence text (qrcode-generator)

```
MIT License

Copyright (c) 2009 Kazuhiko Arase

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 3. Ideas only, no code

These projects were only looked at for ideas; no code was taken, everything is an own implementation:

- VRCNext (own implementation, no code taken)
- MagicChatbox
- OscGoesBrrr
- HRtoVRChat
- TTS Voice Wizard

## 4. Libraries and other credits

Further libraries (Electron, sql.js, libsignal, whisper.cpp, Piper, OpenVR …) are listed in the README ("Credits") and under Über → Danke; their licences are those of the respective projects.
