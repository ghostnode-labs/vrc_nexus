---
title: Stream bot & Stream Studio
summary: Twitch and YouTube chat, points, commands, rewards and overlays – Windows app only.
keywords: stream bot twitch youtube chat points commands rewards events overlay obs studio scenes token raid sub timer
---
## Stream bot
The stream bot (Windows app only) reads the chat of **Twitch** and **YouTube** and reacts to it. Its tabs:
- **Live chat** – read messages and write yourself.
- **Points** – viewers collect points; you see the list and can adjust points.
- **Commands** and **Rewards** – your own chat commands; rewards can trigger VRChat macros.
- **Events** – texts for subs, raids, bits, Super Chats and so on.
- **Bar & Twitch panel**, **Timers**, **Games & extras** – goal display, stream bar and Twitch panel, timers, and games and extras for the chat.
- **Connection** – set everything up here.

## Setting up the connection
- **Twitch:** enter the channel and (optionally) a bot account and save an OAuth token with chat rights (chat:read, chat:edit). The token is stored encrypted.
- **YouTube:** the link or ID of the live stream and a Google API key (YouTube Data API v3). Reading and evaluating work; the bot's replies appear in the OBS chat overlay and in the app.
- With “Stream chat into the VRChat chatbox” chat messages also show up in the game.

The OBS chat overlay has its own address under Settings → Integrations.

## Stream Studio
**Stream Studio** (its own page, Windows only) bundles Nexus scenes that switch OBS, chatbox, timers and overlays together, with a preview and alert tests. Panic locks and clears everything.
