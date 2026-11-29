---
title: Voice rooms
summary: Talking in the channels of your clubs and groups – talk mode, volume and what the encryption means.
keywords: voice rooms channels mumble push-to-talk voice activation microphone deafen mute volume club group ghostnode account call encryption panic
---
## Requirement
Voice rooms need a **GhostNode account** (sign in to GhostNode in the settings); without an account there is no access. The page exists only in the Windows app. VRC Nexus is the voice client itself – you do not need an extra program.

## Channels and joining
Only channels meant for you appear. They are created automatically for your clubs, your VRChat groups and your roles on the website. **Join** takes you into a channel; under “People” you see who is in it and who is talking.

## Talking
The **talk mode** has three options:
- **Push-to-talk** – you talk while the key is held (the key can be changed). It works while Nexus is in the foreground; the watch and Stream Deck work otherwise too.
- **Voice activation** – the microphone opens above a threshold that you set on the level bar.
- **Always open** – the microphone transmits constantly unless you are muted.

The buttons at the top mute your microphone or deafen you. For each person you can change the volume or mute them just for yourself.

## Panic and encryption
Panic always mutes the microphone immediately and disconnects; you reconnect only when you are ready. The connection is encrypted (TLS + OCB-AES) but **not end-to-end** – the server could in theory listen in. For private conversations use the **1:1 call**, which is end-to-end encrypted.

Microphone, speakers and volume come from Settings → Audio.
