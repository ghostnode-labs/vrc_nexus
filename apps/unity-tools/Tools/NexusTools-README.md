# GhostNode – Nexus-Werkzeuge 2.0

Menü **Tools ▸ GhostNode ▸ Nexus-Werkzeuge** (Unity 2022.3, VRChat Avatars SDK 3 *oder* Worlds SDK).
Das Fenster hat drei Reiter. Alles lässt sich mit **Strg+Z** zurücknehmen; nichts wird hochgeladen oder gesendet.

## Prüfliste
Zeigt klare Hinweise zu Unity-Version, fehlendem SDK, Parameter-Budget (256 Bit), doppelten Parameter-Namen,
falschen Typen vorhandener Nexus-Parameter, VIP-Tafel-Paket und doppelten Info-Schildern. Die Prüfung ändert nichts.

## Avatar
Legt die Parameter an, die VRC Nexus für den Puls tatsächlich per OSC sendet:
`HR` (Int), `HRPercent` (Float), `isHRActive` (Bool), `isHRConnected` (Bool), `onesHR` / `tensHR` / `hundredsHR` (Int).
Jeder Parameter ist lokal (kostet kein Budget) oder synchron (Int/Float 8 Bit, Bool 1 Bit). Vor dem Anlegen wird das
Budget geprüft; bei Überschreitung ist der Knopf gesperrt. Optional entsteht im Expressions-Menü ein Untermenü
**Nexus** mit einem Schalter `NX/HRAnzeige` (nur für deine eigene Anzeige; VRC Nexus liest ihn nicht).
Der Chatbox-Tippindikator ist kein Avatar-Parameter (VRChat-OSC `/chatbox/typing`) und wird deshalb nicht angelegt.

## Welt
- **VIP-Tafel einfügen** – nutzt das Paket *GhostNode VIP-Board* (siehe `VipBoard/README.md`).
- **Info-Schild einfügen** – ein Schild nur mit Text (`TextMesh`, kein Skript) ca. 3 m vor der Szenenansicht.
  Das Prefab liegt danach unter `Assets/GhostNode/NexusTools/NexusInfoSign.prefab`.

Der Welt-Baustein `NexusToyBridge` gehört nicht in dieses Fenster (eigener, bewusst manueller Einbau, siehe README der Werkzeuge).
