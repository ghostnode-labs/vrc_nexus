# Tanz-Import für Unity – Kurzanleitung für Creator

VRC Nexus (Tanz-Studio) wandelt MMD-Tänze (VMD) in eine Austausch-Datei **`*.nexusdance.json`** um. Die GhostNode-Unity-Werkzeuge machen daraus echte Unity-Clips – für jeden Humanoid-Avatar. **MMD4Mecanim wird nicht benutzt und nicht gebraucht** (seine Bedingungen verbieten die Nutzung für VRChat).

Voraussetzungen: Unity 2022.3 (VRChat-Version), VRChat-SDK aus dem Creator Companion. Für die Station: Worlds-SDK (UdonSharp ist enthalten) und TextMeshPro. Für den Avatar-Tanz: Avatars-SDK.

## 1. Installieren

- **Welt-Projekt:** `GhostNode-VIP-Board.unitypackage` aus dem VRC-Nexus-Release importieren → `Assets/GhostNode/Dance/` (Tanz-Import + Station).
- **Avatar-Projekt:** die Ordner `apps/unity-tools/Dance/Editor/` und die Datei `apps/unity-tools/Editor/NexusAvatarDance.cs` nach `Assets/GhostNode/…` kopieren (das Welt-Paket enthält Udon-Skripte, die in Avatar-Projekten nicht kompilieren).

## 2. Tanz importieren

1. In VRC Nexus: *Tanz-Studio → Export für Unity* → `meintanz.nexusdance.json`.
2. In Unity: **Tools ▸ VRC Nexus ▸ Tanz-Import** → *Öffnen …*.
3. Avatar wählen (Objekt mit **Animator** und Humanoid-Rig). Häkchen *Grundpose aus der Avatar-Einstellung* an lassen.
4. Optional *Gesichts-Mesh* (meist „Body“) – Morphs werden zu Blendshape-Kurven (0–1 → 0–100, nie über 100). Je Blendshape nur eine Spur; doppelte Formen (z. B. JP und EN) meldet das Protokoll.
5. *Augen- und Kiefer-Kurven weglassen* ist voreingestellt (stören oft).
6. *Tanz-Clip (Humanoid) erstellen …* – der Clip hat *Bake Into Pose* (Drehung, Y, XZ), Schleife aus. Die Pose des Avatars in der Szene wird danach wiederhergestellt.

Kamera und Requisite: *Kamera-Clip …* / *Kamera-Rig erstellen* (Ziel → „Distance“ 180° gedreht → Kamera mit Bildwinkel) und *Requisiten-Clip …* (Objekt „Prop“ unter einem Objekt mit Animator).

**Größe:** Die Datei ist auf Körperhöhe 1 normiert. Die Hüft-Bewegung wird mit *Hüfthöhe des Avatars ÷ Hüfthöhe der Datei* skaliert – Schritte und Sprünge passen dadurch zur Beinlänge.

## 3. Export-Profil „MMD-Station (Welt)“

Im selben Fenster, Abschnitt 4: weitere Positionen (Duett/Gruppe: je Position eine Datei) hinzufügen, Musik wählen, Write Defaults passend zum Rest einstellen, Ordner wählen → **MMD-Station exportieren**. Ergebnis:

| Datei | Inhalt |
|---|---|
| `Motion_<n>.anim` | Tanz der Position n (Humanoid) |
| `Station_<n>.controller` | State „Motion“ (Tracking → Animation) → „Ende“ (Tracking zurück) |
| `NPC_<n>.controller` | „Idle“ + „Motion“ für eine Vorschau-Figur |
| `Camera.anim`, `Camera.controller` | „Idle“ + „Camera Motion“ |
| `Prop.anim`, `Prop.controller` | „Idle“ + „Prop Motion“ (falls Requisite) |
| `TrackingReset.controller` | stellt alles auf Tracking zurück |
| `credits.txt` | Credits aus der Datei |

Es wird **keine Gesture-Layer-Steuerung** angelegt (Ursache für „Gesicht 3-fach“).

## 4. Station einrichten (Welt)

1. Leeres Objekt „Tanz“ → Skript **NexusDanceStation** (UdonSharp).
2. Je Position ein Objekt mit Collider + **VRCStation** (Animator Controller = `Station_<n>`, *Disable Station Exit* aus, Exit-Position am Bühnenrand) + Skript **NexusDanceSeat** (Feld *main* = die Station, *station* = diese VRCStation). In der Station das Feld *seats* füllen.
3. Eine weitere VRCStation mit `TrackingReset.controller` am Bühnenrand → Feld *resetStation*.
4. AudioSource (Play On Awake aus) → Feld *music*. Kamera-Rig (Animator mit `Camera.controller`) → *cameraAnimator*; Requisite → *propAnimator*.
5. Optional NPC-Vorschau: Humanoid-Figur mit Animator (`NPC_<n>.controller`) → am Sitz *npc* / *npcAnimator*.
6. Im Tanz-Import-Fenster *Station in der Szene* wählen → **Länge, Augenhöhe und Musik in die Station eintragen**.
7. UI-Knöpfe (Button → UdonBehaviour.SendCustomEvent): `DanceStart`, `DanceStop`, `ReturnControl` („Steuerung zurück“), `ToggleNpc`.

So läuft es: Spieler:innen melden sich per Klick am Sitz an. Wer *Start* drückt, setzt eine gemeinsame Startzeit (Serverzeit + 3 s Vorlauf). Kurz vorher wird die Augenhöhe auf die Norm-Höhe des Tanzes gesetzt, zur Startzeit setzen sich alle Angemeldeten. Musik, Kamera, Requisite und NPCs starten auf jedem Client an derselben Lied-Stelle; wer später kommt oder hängt, springt zur verstrichenen Zeit (Toleranz 0,5 s). Am Ende, beim Verlassen der Station und mit „Steuerung zurück“ kommen Tracking und die gemerkte Augenhöhe zurück.

**Grenzen (ehrlich):** Jede:r spielt den Tanz auf dem eigenen PC ab; die Welt verteilt nur die Startzeit. Ping und PC-Last erzeugen Versatz. Wer die Instanz erst während eines Tanzes betritt, sieht die Tänzer:innen versetzt (Musik und Kamera stimmen trotzdem). Zwei Personen, die sich gleichzeitig an derselben Position anmelden: nur die erste bekommt den Platz.

## 5. Avatar-Tanz (ohne Welt)

**Tools ▸ VRC Nexus ▸ Avatar-Tanz einrichten** (oder im Tanz-Import Abschnitt 5) legt Tanz-Clips in die **Action-Ebene** des Avatars. Parameter **`NexusDance`** (Int, synchron, 8 Bit): 0 = Stopp, 1..n = Tanz n. Kopf, Hände, Finger, Hüfte und Füße folgen dem Tanz – in VR und am Desktop. Stopp (0) und Clip-Ende geben das Tracking immer zurück. VRC Nexus startet den Tanz passend zur Musik per OSC (`/avatar/parameters/NexusDance`).

- **Als VRCFury-Prefab (empfohlen):** Ist VRCFury installiert (über die VCC), entsteht ein Kind-Objekt „NexusDance (VRCFury)“ mit einem *Full Controller*; VRCFury fügt Controller, Parameter und Menü erst beim Hochladen ein – der Avatar selbst bleibt unverändert. VRCFury wird nicht mitgeliefert (eigene Lizenz von Senky: privat frei; kommerziell nur, wenn Nutzer:innen es selbst offiziell herunterladen, nicht mitgeliefert und nicht verändert).
- **Direkt (ohne VRCFury):** ändert Action-Controller, Parameter und Menü des Avatars; vorher werden Sicherungskopien (`….backup-<Datum>`) angelegt.

## Rechte und Credits

Motion, Kamera, Musik und Bühne gehören ihren Autor:innen. Viele verbieten Weitergabe, Verkauf, bestimmte Inhalte oder Avatare. Vor dem Hochladen die Bedingungen lesen, Credits in der Welt sichtbar machen (`credits.txt`) und im Zweifel nachfragen.
