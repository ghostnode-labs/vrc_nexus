# VMD / MMD-Recherche für das Tanz-Studio (VRC Nexus)

Stand: 2026-11-29. Zweck: Verständnis, keine Code-Übernahme. Alles hier ist eigene Zusammenfassung der gelesenen Quellen.
Lokale Kopie des Repos (nur zum Lesen): `/tmp/claude-0/-home-user/ef5f5ac9-9da6-5208-b3b0-11de163803d4/scratchpad/vmd/src/UnityMMDConverter/` (nicht ausführen, nicht in ein Projekt kopieren).

---

## 1. UnityMMDConverter (maoxig/UnityMMDConverter)

### Lizenz
- **Keine LICENSE-Datei im Repo.** Auch in README/README_zh findet sich kein Lizenzhinweis. Ohne Lizenz gelten die gesetzlichen Vollrechte des Autors. **Ergebnis: Code nicht verwendbar, nur Orientierung.** Das passt zu unserer Regel.
- Im Repo liegt ein Unterordner `3rd/mmd-for-unity-master/` (Fremdcode, u. a. VMD-Loader, IK-Solver, Morph-Klassen). Im Unterordner fehlt die Lizenzdatei ebenfalls. Herkunft und Lizenz des Unterordners sind **unsicher** (vermutlich der bekannte Open-Source-Upstream „mmd-for-unity“, Lizenz dort nicht geprüft).
- Das README verweist auf **MMD4Mecanim** (proprietär, siehe Abschnitt 2) und den Hinweis „MMD-Regeln und Copyright beachten“.

### Projektstruktur (relevant)
- `Editor/VmdTools/VMDParser.cs`: reiner Binärparser für VMD (Bones, Morphs, Cameras).
- `Editor/VmdTools/VMDCameraConverter.cs`: Kamera-VMD → Unity `AnimationClip` (Position, Rotation, Distanz, FOV, Bezier-Tangenten).
- `Editor/VmdTools/Vmd2Anim.cs`: Orchestrierung. Ruft **MMD4Mecanim** (`pmx2fbx.exe`) auf, erzeugt FBX, extrahiert daraus den Humanoid-Clip, fügt Kamera und Morphs hinzu.
- `Editor/Utils/MorphUtils.cs`: Morph-Namensabgleich (VMD-Name ↔ Modell-Blendshape).
- `Editor/Utils/AnimUtils.cs`: Morph-Keyframes und Clip-Settings (Bake Into Pose).
- `Editor/VmdAnimatorTool.cs`: Controller-/Animator-Erstellung (große Datei, UI-lastig).
- `Editor/AnimConverterConfig.json` / `UnityMMDConverterConfig.json`: Pfade für Kamera-Root, Kamera-Komponente, Distanz-Objekt, Ausgabeordner.

### Wie die Knochen-Zuordnung funktioniert
- **Im Repo selbst gibt es keine Bone-Mapping-Tabelle.** Die Umwandlung der Knochen (japanische Namen → Humanoid) passiert in MMD4Mecanim (`pmx2fbx` + Mecanim-Import). Der Code hier ruft das auf und zieht den Humanoid-Clip aus der FBX (`ExtractHumanoidAnimation`, `Vmd2Anim.cs` ~Zeile 311).
- Der Import-Importer wird auf **Humanoid** gesetzt (`Vmd2Anim.cs` ~Zeile 368), danach `frameRate` übernommen.
- Konsequenz für uns: Das Mapping muss **wir selbst** schreiben (eigene Tabelle, siehe Empfehlung). Die Bone-Namen selbst (allgemeines MMD-Wissen, **unsicher bis geprüft**): センター → Hips, 上半身 → Spine, 首/頭 → Neck/Head, 左腕/左ひじ/左手首 → Arm-Kette, 足/ひざ/足首/つま先 → Bein-Kette, 指-Knochen → Finger, 腕捩/手捩 → Twist (kein Humanoid-Pendant, meist ignoriert oder auf Oberarm/Unterarm verteilt), 足ＩＫ/つま先ＩＫ → **IK-Ziele**, keine Humanoid-Knochen.

### Achsen, Skalierung, Koordinaten (aus `VMDCameraConverter.cs`, dieselben Konventionen gelten für Position/Rotation)
- **Skalierung:** `mmd4unity_unit = 0.08f`. Jede Position (Kamera) wird mit 0.08 multipliziert (MMD-Einheit → Meter-Näherung). Ein Kamera-Scale-Faktor (`cameraScale`) wird zusätzlich multipliziert. Beispiel aus dem README: Figur 1,6 m statt 1,8 m → Faktor 1.6/1.8.
- **Achsen (MMD ist linkshändig, Unity auch, aber die Konvertierung spiegelt):**
  - Position: `x → -x`, `y → y`, `z → -z` (X und Z gespiegelt).
  - Rotation (Euler, rad → deg): `x → x`, `y → -y`, `z → z`, danach zusätzlich `* Quaternion.Euler(0,180,0)`.
  - Die Rotation wird als Quaternion gespeichert (w, x, y, z), nicht als Euler, damit die Tangenten bei Interpolation nicht springen (Kommentar im Code).
- **Zeitbasis:** `tick = 1/30 s`. Zeit = `frame_no / 30`. MMD läuft mit 30 fps (Frame-Indizes), Unity-Clip wird mit `frameRate = 30` angelegt.

### Bézier-Interpolation (wichtigster Teil, aus `VMDCameraConverter.cs`)
- Das VMD-Interpolationsfeld liefert pro Kanal vier Kontrollwerte im Bereich **0..127**.
- Der Code liest für Kanal-Typ `t` (1=X, 2=Y, 3=Z, 4=Rotation, 5=Distanz, 6=FOV) die Werte an Position `(t-1)*4 + {0..3}`:
  - `p1 = (buf[row+0], buf[row+2])`, `p2 = (buf[row+1], buf[row+3])`
  - Kommentar im Code: „(x1,x2)(y1,y2)“; die Zuordnung ist **im Code so, aber die Byte-Reihenfolge wird in Quellen unterschiedlich beschrieben (unsicher, siehe unten)**.
- Mapping auf den Keyframe-Raum: `p' = (t_out + p.x/127 * dT, v_out + p.y/127 * dV)`, mit `dT = t_in - t_out`, `dV = v_in - v_out`.
- Tangenten/Gewichte für Unitys gewichtete Bézier (`WeightedMode.Both`):
  - `outTangent = (p1.y - p0.y) / (p1.x - p0.x)`, `outWeight = (p1.x - p0.x) / (t_in - t_out)`
  - `inTangent = (p3.y - p2.y) / (p3.x - p2.x)`, `inWeight = (p3.x - p2.x) / (t_in - t_out)`
- Sonderfälle: `dV == 0` oder `dT == 1/30` (ein Frame) → Tangenten 0 (konstant/linear). Ein Frame Abstand → Right-Tangent `Constant`.
- Ein-Keyframe-Sonderfall: zweiter Keyframe 1/60000 s später duplizieren (sonst keine Kurve).
- **Distanz wird nicht interpoliert, sondern mit der Position verrechnet** (Kommentar: „Distanz ist mit Position verschmolzen, daher keine Tween“). In der Praxis wird die Distanz in einen eigenen Pfad (`Camera_root/Camera_root_1`, Z) geschrieben und ist damit doch animiert. **Das ist ein eventueller Widerspruch im Code, unsicher, wie es sich im Ergebnis verhält.**
- Ein Zwischen-Keyframe-Generator (`CalculateInterpolationKeyframe`, Dichte 0.05) existiert, ist aber **auskommentiert**. Die Bézier-Auswertung ist vorhanden: `B(t) = (1-t)^3 p0 + 3(1-t)^2 t p1 + 3(1-t) t^2 p2 + t^3 p3`.

### Kamera-Output
- Clip-Pfade (Standard, konfigurierbar): `Camera_root` (Position/Rotation, `m_LocalPosition.x/y/z`, `m_LocalRotation.x/y/z/w`), `Camera_root/Camera_root_1` (Distanz, `m_LocalPosition.z`), `Camera_root/Camera_root_1/Camera` (`field of view`).
- FOV wird direkt aus `viewing_angle` übernommen (Grad, aus VMD).
- Das ist eine **Unity-Kamerakurve**, kein OSC-Stream. Für VRChat (Desktop-Kamera) ist diese Kurve nicht direkt nutzbar.

### Morphs → Blendshapes (`AnimUtils.cs` ~Zeile 85, `MorphUtils.cs`)
- VMD-Morph-Gewicht `0.0..1.0` → Unity-Blendshape `0..100` (Faktor 100, geklemmt).
- Blendshape-Pfad: `blendShape.<name>`.
- Namensabgleich (`NormalizeMorphName`): Entfernt 【】(), `_`, Leerzeichen, macht lowercase, normalisiert japanische Kleinschreibung (っ→つ, ゃ→や …). Danach exakter Vergleich. Fallback: Nicht gefundene Morphs werden ausgelassen und in der UI angezeigt.

### Root / Ergebnis-Clip
- `Bake Into Pose` für Root (Orientierung + Position Y/XZ) wird gesetzt (`AnimUtils.cs`, `ApplyAnimationClipSettings`), `loopTime = false`. Damit bleibt die Figur am Ort, Drift wird verhindert.
- Mitgeliefert: Aufrechte Ausrichtung ist eine Option „Root Transform Rotation“ (Schritt 7 im README).

### Pitfalls laut Repo/README
- Morph-Parse-Fehler bei manchen Tools (Lip-Daten neu exportieren).
- Motionen, die stark vom PMX-Skelett abhängen, verzerren beim Import (anderes Modell oder Blender/MMDTools).
- Falsche Startpose oder Blickrichtung ist ein Unity-Setup-Thema (Center of Mass: Original).

---

## 2. MMD4Mecanim (stereoarts.jp)

- **Was es ist:** Beta-Tool von stereoarts. Konvertiert PMX/PMD-Modelle und VMD-Bewegungen zu FBX und enthält Unity-Skripte für Mecanim, inkl. Bullet-Physik-Unterstützung. Verlinkt Tutorials (PDF) und ein ZIP (`MMD4Mecanim_Beta_20200105.zip`).
- **Lizenz/Bedingungen:** Auf der Seite **keine Lizenz und keine Nutzungs-/Weiterverbreitungsbedingungen**. Einziger Hinweis: „Please do not upload to github.“ Quellcode wird nicht erwähnt.
- **Konsequenz:** Wir dürfen MMD4Mecanim **nicht** einbinden, kopieren oder weiterverteilen (keine Lizenz = keine Nutzungsrechte). Auch nicht als Abhängigkeit, die unsere Nutzer installieren sollen, ohne dass die Bedingungen geklärt sind. **Für unsere Umsetzung: eigener VMD-Parser und eigener Konverter, MMD4Mecanim nur als Konzeptreferenz.**
- **Konzepte (aus dem, was das Repo nutzt, und allgemein bekannt, nicht aus MMD4Mecanim-Code gelesen):** IK-Baking über den Animations-Export, Morph-Namen als Blendshape-Pfade, Humanoid-Clip aus FBX. Details zu IK-Baking in MMD4Mecanim konnten wir **nicht prüfen** (Seite gibt keine Details, PDF nicht gelesen) → **unsicher**.

---

## 3. Bilibili-Video BV1x1d1ByEBq

- Titel (übersetzt): „Unity/Tool-Vorstellung: MMD-zu-Unity-Animation“. Uploader laut Seite: Xenophn (Kategorie „万物研究所“ ist nur ein Tag).
- Inhalt: UnityMMDConverter + MMD4Mecanim. Ablauf: PMX + VMD → FBX → Humanoid-Clip → Ausdrücke und Kamera einmischen → Vorschau in Timeline. Video-Beschreibung nennt zwei Projekte, deren Logik übernommen wurde (Namen nicht ausgelesen → **unsicher**).
- Hinweis aus der Beschreibung: MMD-Nutzungsregeln beachten; bei Weitergabe Urheber von Motion, Kamera und Ausdrücken nennen. Das gilt auch für uns (Attribution der Tanzdaten).

---

## 4. VMD-Format (Binär)

Quellen: UnityMMDConverter `Editor/VmdTools/VMDParser.cs` (gelesen, eigene Parse-Logik vorhanden); babylon-mmd Doku (Überblick, ohne Byte-Maße); wiki.multimedia.cx (503, nicht erreichbar); Hinweis aus Suchergebnis (Bytemaße aus Erinnerung, **nicht verifiziert**).

### Aufbau (Little-Endian, ohne Padding, Reihenfolge fest)
1. **Header:** 30 Bytes, Shift-JIS, z. B. „Vocaloid Motion Data 0002“ (neuere Version) oder „Vocaloid Motion Data file“ (alt).
2. **Modellname:** 20 Bytes (Version 0002) bzw. 10 Bytes (alt). Shift-JIS.
3. **Bone-Keyframes:** `uint32` Anzahl, dann je Eintrag:
   - Name: 15 Bytes (Shift-JIS, Null-terminiert/aufgefüllt)
   - Frame: `uint32`
   - Position x,y,z: 3 × `float32` (relativ zur Bind-Pose, siehe Kommentar im Parser)
   - Rotation Quaternion x,y,z,w: 4 × `float32`
   - Interpolation: **64 Bytes** (4 Kanäle X, Y, Z, Rot × 4 Kontrollwerte × 4 Bytes-Slots, im Parser nur das erste Byte jedes Slots genutzt, Rest Padding). **Die genaue Byte-Reihenfolge pro Kanal ist in den Quellen unterschiedlich beschrieben → unsicher; der Parser liest kanalweise sequenziell (AX, AY, BX, BY je 4-Byte-Slot).** Vor Nutzung mit echten Dateien prüfen (z. B. Test mit bekannten Bewegungen).
   - Gesamtlänge eines Bone-Eintrags laut Parser: 15 + 4 + 12 + 16 + 64 = **111 Bytes** (Berechnung, deckt sich mit Erinnerung).
4. **Morph-Keyframes:** `uint32` Anzahl, dann je Eintrag: Name 15 Bytes, Frame `uint32`, Weight `float32` (0.0–1.0). Gesamt 23 Bytes.
5. **Kamera-Keyframes:** `uint32` Anzahl, dann je Eintrag (laut Parser):
   - Frame `uint32`, Distance `float32`, Position x,y,z `float32` ×3, Rotation x,y,z `float32` ×3 (Euler, rad)
   - Interpolation: **24 Bytes** (6 Kanäle: X, Y, Z, Rot, Distanz, FOV, je 4 Werte, im Parser je 1 Byte + Padding-Slots; Kanal-Reihenfolge laut Converter: 1=X, 2=Y, 3=Z, 4=Rot, 5=Dist, 6=FOV)
   - FOV: `uint32` (Grad)
   - Perspektive/Ortho: 1 Byte `bool`
   - Gesamt laut Parser: 4 + 4 + 12 + 12 + 24 + 4 + 1 = **61 Bytes** pro Kamera-Eintrag.
6. **Danach (optional):** Light, Self-Shadow, Property (Sichtbarkeit + IK-Enable-Tabelle je IK-Knochen). Ältere Dateien können diese Abschnitte weglassen. Byte-Maße **unsicher** (nicht gelesen).

### Pitfalls
- Namen sind Shift-JIS (`Encoding.GetEncoding("shift_jis")`) – im Tanz-Studio brauchen wir einen echten Shift-JIS-Decoder (Node: `iconv-lite` oder eigene Tabelle; bei Browser/Electron geht TextDecoder mit `shift_jis` nicht überall → prüfen).
- Namen werden bei 15 Bytes abgeschnitten, auch bei langen Namen.
- Frame-Zahlen sind unsigned; nach Ende der Keyframes Interpolation nicht extrapolieren.
- Kamera-FOV ist in Grad, Rotation in rad.

---

## 5. VRChat-OSC (für Tracker-Playback)

Quelle: https://docs.vrchat.com/docs/osc-overview und https://docs.vrchat.com/docs/osc-trackers (gelesen).
- Tracker-Adressen: `/tracking/trackers/1` … `/8` mit `/position` und `/rotation`, zusätzlich `/tracking/trackers/head/position` und `/rotation`.
- Werte: Vector3 = 3 Floats. Position in **Metern** (1.0 = 1 m), Unity-Koordinatensystem (linkshändig, +Y oben). Rotation in **Grad, Euler, Reihenfolge Z, X, Y**.
- Bis zu 8 Körper-Tracker; weniger Tracker geben IK mehr Spielraum.
- Keine Update-Rate-Angabe in der Quelle. Kopf-Rotation: eine Nachricht richtet sofort aus; Nachrichten innerhalb 300 ms gelten als Stream (10-s-Timeout, gelerpt). Diese Angaben stammen aus der Doku-Seite, bitte gegen die aktuelle Doku prüfen.
- `/usercamera/...` konnte **nicht verifiziert** werden (Seite lieferte dazu nichts). Die Adresse aus unserem Auftrag (`/usercamera/Pose`) bleibt **unsicher**, vor Implementierung prüfen.

---

## 6. MMD-Stationen in VRChat (Ergebnis der Websuche, Namen und Konzepte, kein Code)

Quellen (Suche, nur Titel/Beschreibungen gelesen, nicht heruntergeladen):
- Booth „[VRC/Udon] Miku-Miku-Dance Station“ (booth.pm/ja/items/5363075)
- Booth „[VRC/Udon] MMD Optional Station (Add-On)“ (booth.pm/en/items/6371871)
- Booth „アバターを踊らせるステーション Dance Station“ (booth.pm/en/items/4405124)
- Gumroad „Miku-Miku-Dance Station (VRChat World/Asset)“ (aparche.gumroad.com)
- VRChat Feedback „Special stations for dancing/no IK animations“ (feedback.vrchat.com)
- VRChat-Wiki „VRDancing“, „Music culture in VRChat“.

Befunde:
- **Grundprinzip:** Eine Station (VRCStation) setzt den Spieler in Sitzposition. Ein Animator-Controller der Welt spielt einen Humanoid-Clip auf dem Avatar. Dabei wird Tracking über **VRC Animator Tracking Control** abgeschaltet (Zustände TrackingOFF/TrackingON), damit die Tanzpose nicht von IK überschrieben wird.
- **Ohne Final IK:** Mehrere Assets verzichten auf Final IK; die Tanz-Animation ist dann ein Humanoid-Clip im Dance-Zustand (Motion ersetzen).
- **Gesichts-Animation:** Assets nutzen eine separate Anim-Datei für Mimik (Ausdrucks-Clip).
- **Reset-Station:** Ein Asset bietet eine Station, die den Spieler zwangsweise platziert, um hängenbleibende Tracking-Zustände zu lösen.
- **Sync-Grenzen:** Ein Booth-Eintrag warnt: Neu beitretende Spieler bekommen nicht exakt dieselbe Abspielzeit wie die bestehenden; bei späterem Beitritt zeigt sich die laufende Motion ggf. erst nach Rejoin. Konkrete Sync-Methode (Musik ↔ Animations-Uhr) habe ich **nicht gefunden** (unsicher).
- Animator-Parameter `Seated` und `InStation` sind die Standard-Parameter für Stationen.
- Feature-Request auf VRChat-Feedback: spezielle Station ohne Final IK und Netzwerk-IK, ggf. mit Sync-Option. Status unbekannt (unsicher).
- **Lizenzen der Fremd-Assets:** Die Booth/Gumroad-Assets haben jeweils eigene Lizenzen (meist nicht frei). Ich habe die Bedingungen **nicht** gelesen. Für uns: keine Übernahme von Prefabs/Scripts, nur Konzept.

---

## 7. Empfehlung für unsere eigene Umsetzung

Grundsatz: alles eigene Implementierung, keine Übernahme von UnityMMDConverter-Code oder MMD4Mecanim. Quellen nur als Orientierung. Lizenz- und Attributionsvermerk bei Bedarf nennen (siehe Regel „Origin nachvollziehbar“).

### Schritt 1: VMD-Parser (eigene Implementierung, Node/TS in `apps/vrc-nexus`)
1. Binär lesen (`Buffer`), Header 30 Byte, Modellname 20/10 Byte je nach Version.
2. Bone/Morph/Kamera-Blöcke nach den Längen aus Abschnitt 4 lesen.
3. Shift-JIS-Dekodierung über eine geprüfte Bibliothek (z. B. `iconv-lite`, MIT, Version pinnen, Lizenz prüfen und dokumentieren) oder eigene Tabelle.
4. Interpolations-Byte-Layout **mit mindestens drei echten VMDs testen** (Referenzwerte aus MMD selbst, nicht aus Fremdcode). Mit Unit-Tests auf Fixtures (synthetisch erzeugte Binärdateien, keine echten Nutzerdaten).
5. Ausgabe: normalisierte Datenstruktur (Keyframes pro Knochen, sortiert nach Frame, Interpolationswerte 0..127 als Zahlen).

### Schritt 2: Humanoid-Mapping-Tabelle (eigene Tabelle)
1. Eigene Tabelle JP-Name → Humanoid-Slot (Hips, Spine, Chest, Neck, Head, Upper/Lower Arm, Hand, Leg, Foot, Toes, Finger). Twist-Knochen ausklammern oder auf Ober-/Unterarm verteilen (eigene Entscheidung, dokumentieren).
2. Für fehlende Knochen: Warnliste statt stillem Verwerfen.
3. Achsen-Konvertierung eigenständig festlegen: Position `x,z` spiegeln und Skalierung (Kandidat 0.08 als Startwert, **über Referenzposen prüfen**, nicht blind übernehmen). Quaternion-Achsen über Testposen checken (Kopf nach vorn, Linke/Rechte Hand).
4. Zentrum/Groove: Hips-Position aus センター+グルーブ kombinieren (eigene Regel, prüfen).

### Schritt 3: IK-Baking-Strategie
1. IK-Knochen (足ＩＫ, つま先ＩＫ) **nicht** als Humanoid-Ziele übernehmen, sondern: Beine per Vorwärtskinematik aus FK-Keyframes ableiten oder die IK-Position in die Fuß-Knochen einbacken (eigene Entscheidung, Tests mit Beinen am Boden).
2. Bake-Frequenz: Ein Key pro Frame (30 fps) reicht für Tanz; Zwischenframes nur bei Bedarf.
3. Entscheidung dokumentieren, da die Bezier-Interpolation der IK-Keys nicht eins zu eins in Humanoid-Kurven passt (**unsicher, ob für unsere Qualität FK-only reicht**).

### Schritt 4: Kamera-Konvertierung
- **a) Unity-Clip (für Welt-Kamera / Tanz-Studio-Vorschau):** Position/Rotation/FOV wie im UnityMMDConverter-Konzept, aber eigene Formeln (Achsen, Skala, Quaternion-Konvertierung). Bézier-Tangenten aus den 0..127-Kontrollpunkten ableiten (eigene Herleitung mit der oben beschriebenen Formel, selbst testen).
- **b) VRChat-OSC (Live-Playback):** Kamera-Pose als Ausgabe an den Client-Code, eigene Adresse (`/usercamera/...` **vorher verifizieren**). Positionsskala 0.08 bzw. Meter aus Referenz prüfen, Rotation in Grad Euler (Reihenfolge checken).
- Distanz als eigene Achse in die Kamera-Pose einbauen (nicht separat animieren, vermeiden, was im Converter widersprüchlich ist).

### Schritt 5: Prop-Animation
- Props (Requisiten, Ground-Objekte) haben in VMD keine eigene Sektion: Sie sind meist über Bone-Keys in einer Begleitdatei gespeichert. Für unser Studio: Prop-Daten als eigene Spur mit Name-Mapping, Export als Unity-Transform-Clip. **Format-Details unsicher, bei echten Daten prüfen.**

### Schritt 6: MMD-Station-Export (was Welt-Ersteller brauchen)
1. Humanoid-Clip (`.anim`) mit Bake Into Pose (Root) und loopTime = false.
2. Optional Ausdrucks-Clip (Morphs → Blendshape-Kurven, Gewicht 0..100).
3. Override-Controller: Dance-Zustand mit unserem Clip ersetzen, Standard-Zustände Tracking ON/OFF.
4. Stations-Setup: VRCStation, Animator-Tracking-Control in Dance-Zustand, Reset-Station gegen hängende Tracker.
5. Musik-Sync: eigene Startzeit (Uhr des Welt-Scripts) + Versatz; Hinweis für Welt-Ersteller, dass späte Beitritte ggf. rejoinen müssen (aus Booth-Hinweis, **nicht selbst geprüft**).
6. Lizenzhinweis für die Tanzdaten (Urheber von Motion/Kamera nennen).

### Offene Punkte / unsicher
- Bit-Layout der Bone-Interpolation (64 Byte) und Kamera-Interpolation (24 Byte) in den Quellen uneinheitlich beschrieben → mit echten Dateien prüfen.
- Lizenz des Unterordners `3rd/mmd-for-unity-master` im Repo (fehlt).
- Ob MMD4Mecanim-IK-Baking eine Qualitätsfrage ist (nicht geprüft).
- Sync-Methode für Musik in VRChat (keine konkrete Quelle gefunden).
- `/usercamera/Pose` (OSC) nicht verifiziert.
- Bilibili-Video: nur Beschreibung gelesen, kein Video-Inhalt.

## Ergänzung: Aufbau einer MMD-Station in einer Welt (gelesen aus den Unterlagen der Besitzerin, 29.11.2026)

Quelle: Readme/Anleitungen eines kommerziellen Booth-Assets („VRC_MikuMikuDanceStation“, Aparches MMD World) und dessen Anleitung zur Kopplung mit einem Vollbild-System. Nur gelesen, **kein Code und kein Unitypackage geöffnet/übernommen** – das Asset ist ein Fremdprodukt mit eigenen Bedingungen.

Was eine Station pro Lied braucht (→ das soll unser Konverter erzeugen):
- **Je Tanzposition ein Animator Controller** (Kopie eines Basis-Controllers) mit der Humanoid-Tanzanimation im State „Motion“ – bei mehreren Tänzer:innen eine Animation je Position.
- **Musik** als AudioClip.
- **Kamera:** eigener Animator Controller mit der MMD-Kamerafahrt (State „Camera Motion“); die Kamera rendert in eine RenderTexture (Leinwand / optional Vollbild für Zuschauer).
- **Credits** (Motion, Kamera, Musik, Stage) – Pflicht, weil Motions eigene Nutzungsbedingungen haben.
- Stationen je Spieler:in, Positions-Erkennung, Höhen-Anpassung an die Avatar-Größe (Augenhöhe/Skalierung), Verzögerungs-Toleranz beim Sync.

Bekannte Stolperfallen (aus der Anleitung):
- **Write Defaults** der States muss zum Rest passen (an/aus umschalten können).
- **Gesture-Layer-Steuerung** in den States kann Gesichts-Blendshapes dreifach anwenden → beim Export weglassen bzw. abschaltbar.
- **Augen- und Kiefer-Kurven** (Eye Down-Up/In-Out, Jaw) im Clip stören oft → beim Export optional entfernen.
- Physik-Optionen beim Umwandeln vergrößern den Clip (~10 %) → bei uns weglassen (keine Physik-Bake).
- Objekte, die die MMD-Kamera nicht sehen soll, liegen auf einer eigenen Ebene (dort: „Water“); der Boden muss auf der Standard-Ebene bleiben.

Folgerung für unser Tanz-Studio (Weg 2): Export-Profil „MMD-Station (Welt)“ = Ordner mit je Position `Motion_<n>.anim` + Controller-Vorlage, `Camera.anim` + Kamera-Controller, Musik-Platzhalter, `credits.txt`, Optionen: Write Defaults an/aus, Augen/Kiefer weglassen, ohne Gesture-Layer-Steuerung. Eigene Udon-Seite (Station, Sync, Höhe) bauen wir in `apps/unity-tools` selbst, falls gewünscht – nicht das Fremd-Asset nachbauen.

## Ergänzung 2: Unitypackage der Station als Referenz gelesen (Besitzerin erlaubt, 29.11.2026)

Nur gelesen (ausgepackt im Scratchpad, nichts ausgeführt, nichts in ein Projekt kopiert). Fremdprodukt („Aparche Laboratory“), kommerziell – **kein Code wird übernommen**, nur Konzepte. Inhalt: ~150 Dateien, Udon-Skripte (UdonSharp), Animator-Controller-Vorlagen, Prefabs, Editor-Menüs.

Konzepte, die wir für unsere eigene Umsetzung mitnehmen:
- **Start-Sync über Serverzeit:** Wer startet, setzt eine synchronisierte Startzeit (Server-Millisekunden). Alle anderen starten lokal mit einer kleinen Toleranz (dort 0,5 s) nach dieser Zeit; wer später kommt oder hängt, springt zur bereits vergangenen Zeit (Startzeit → verstrichene Sekunden → Animation und Musik an derselben Stelle starten). Ausgleich der halben Laufzeit-Differenz zum Master.
- **Station + Tracking:** Im Controller-State „Motion“ liegt der Tanz-Clip; eine Tracking-Steuerung stellt Kopf, Hände, Füße, Finger auf „Animation“ (der Clip bewegt den ganzen Körper), am Ende wieder auf „Tracking“ (eigener Reset-Controller). Write Defaults dort an.
- **Höhe:** Vor dem Tanz wird die Augenhöhe der Spieler:in auf eine Normgröße gesetzt (damit Tanz und Kamera passen) und danach auf den gemerkten Wert zurückgestellt.
- **NPC-Vorschau:** Leere Positionen tanzen als NPC (Vorschau-Figur) mit; sobald jemand die Station betritt, wird der NPC ausgeblendet.
- **Kamera:** eigener Controller nur für die Kamerafahrt, Kamera hoch/runter per Taste, Auflösung umschaltbar, Bild auf eine Leinwand bzw. Vollbild.
- **Editor-Helfer:** Write Defaults umschalten, Gesten-Steuerung entfernen, Augen-/Kiefer-Kurven entfernen, lokale Tanz-Controller automatisch anlegen.

Für unser Tanz-Studio heißt das: Export-Profil „MMD-Station“ liefert Clip + Controller-Vorlage je Position (State „Motion“, Tracking-Steuerung an/aus), Kamera-Controller, Musik und Credits. Eine eigene, schlanke Station-Logik (Start-Sync über Serverzeit mit Nachstarten, Höhe setzen/zurücksetzen, Tracking zurückgeben) schreiben wir selbst in `apps/unity-tools` (UdonSharp), mit eigenem Aufbau – nicht dem Fremd-Asset nachgebaut.

## Ergänzung 3: ShiinaRinne/MMD6UnityTool (als Referenz gelesen, 29.11.2026)

- **Lizenz:** Repo selbst MIT (2022). Laut README aber „direkt kopiert“ aus MMD2UnityTool (Lizenz nicht geprüft) und MMD4UnityTools (WTFPL); dazu ein Unterordner `3rd/mmd-for-unity-master` ohne eigene Lizenzdatei → **Herkunftskette unklar, daher nur Referenz/Inspiration, kein Code übernehmen** (Regel „Eigener Code“).
- **Umfang:** nur **Kamera** und **Morphs** aus VMD (Körper-Tanz überlässt es MMD4Mecanim).
- **Kamera-Aufbau (wichtigste Erkenntnis):** Die Kamera-VMD beschreibt ein **Ziel mit Abstand**: oberes Objekt (mit Animator) = Zielpunkt + Drehung, Kind-Objekt „Distance“ (um 180° um Y gedreht) trägt den Abstand auf seiner Z-Achse, darunter die eigentliche Kamera (FOV aus der VMD). → Für unseren Konverter: Kamera-Rig genauso aus drei Ebenen erzeugen (oder Weltposition der Kamera selbst ausrechnen, z. B. für die VRChat-Kamera per OSC: Position = Ziel + Rotation × (0, 0, −Abstand)).
- **Timeline-Hinweis:** Beim Abspielen über die Timeline „Remove Start Offset“ ausschalten, sonst verrutscht die Kamera.
- **Morphs:** Kurven direkt auf das Gesichts-Mesh mit den Blendshapes (Ziel-Objekt wählbar), Gewicht 0–1 → 0–100.
- Für uns: Kamera-Rig-Vorlage + Timeline-Vorlage im Export mitliefern; Morph-Ziel-Mesh im Konverter auswählbar (statt fester Pfad).

## Ergänzung 4: SAFullBodyIK und MMD4Mecanim (29.11.2026)

**Stereoarts/SAFullBodyIK** (Unity-Komponente für Ganzkörper-IK, „Reconstructs & TestBuilds“, laut eigener Aussage instabil):
- Bedingungen (Readme): kostenlos nutzbar, aber jede Nutzung muss das Copyright und „Using SAFullBodyIK“ in Hinweis/Readme nennen. Keine Standard-Lizenzdatei.
- Für uns: **Referenz für die IK-Rechnung** (Bein-IK mit Knie-Winkelgrenzen, Hüfte, Hand-Twist), weil MMD-Tänze Bein-IK-Knochen (足ＩＫ/つま先ＩＫ) nutzen, die wir für Humanoid-Clips in normale Knochenrotationen „einbacken“ müssen. Unsere Umsetzung schreiben wir selbst (Zwei-Knochen-IK + Winkelgrenzen); falls wir je den Code selbst nutzen, Hinweis „Using SAFullBodyIK“ + Copyright in die Doku.

**MMD4Mecanim (Beta 2020-01-05)** – nur die Readme gelesen, Download danach wieder gelöscht:
- **Ausdrücklich verboten:** umgewandelte Modelle/Bewegungen **für VRChat** zu verwenden; Veröffentlichen ohne Erlaubnis aller Autoren; Ändern/Zerlegen der exe/dll; Hochladen (GitHub usw.); erotische Inhalte.
- **Folge für uns:** MMD4Mecanim wird **nicht** benutzt, nicht empfohlen und nicht als Zwischenschritt eingeplant – auch nicht „nur zum Umwandeln“. Unser Tanz-Studio wandelt selbst um (eigener VMD-Leser, eigene Humanoid-Zuordnung, eigenes IK-Einbacken). Im Programm ein Hinweis: Nutzungsbedingungen der Motion-/Kamera-/Musik-Autor:innen beachten (viele verbieten Weitergabe oder bestimmte Nutzungen).

## Ergänzung 5: FAQ der Station (Google-Doc „VRC_MikuMikuDanceStation FAQ“, JP/EN/KR, vollständig gelesen, 29.11.2026)

Erkenntnisse für unser Tanz-Studio:
- **Sync hat Grenzen:** Jede Spieler:in spielt die Bewegung auf dem eigenen PC ab; die Welt verteilt nur den Startbefehl. Ping und PC-Last erzeugen Versatz, der sich nie ganz beheben lässt. → Bei uns: Startzeit über Serveruhr + Nachstarten auf die verstrichene Zeit; ehrlicher Hinweis in der Oberfläche statt „perfekter Sync“.
- **Körpersteuerung kommt manchmal nicht zurück** (Ereignis-Reihenfolge VRChat/PC). → Bei uns: Rückgabe doppelt absichern (nach Tanzende und beim Verlassen) + manueller „Steuerung zurück“-Knopf; im Avatar-Export ein Reset im Aktionsmenü.
- **Größe/Kamerahöhe** wird über die Kopfposition (View Position) geschätzt und ist nie ganz genau. → Größen-Feinregler + gespeicherter Wert je Avatar.
- **SDK-/Unity-Umzug kann Controller beschädigen** (entfernte Skripte). → Unser Export nutzt nur Standard-Unity-Teile ohne eigene Komponenten im Controller; Anleitung: vor Umzug Projekt kopieren.
- **Kamera aus Blender umgewandelt passt oft nicht** (Abstand geht verloren); die Station erwartet den Kamera-Aufbau wie MMD6UnityTool (Ziel → Abstand → Kamera) – bestätigt unseren Plan.
- **Gesicht „3-fach“ (Blendshapes zu stark)** – Ursachen: (a) Rechenfehler beim Umwandeln, (b) Avatar hat dieselben MMD-Formen mehrfach in mehreren Sprachen (JP/EN alt/EN neu) und die Animation bedient alle, (c) Bugs mit Additive-Ebenen im Avatar-Animator, (d) Motion-Autor:innen tragen Werte über 1,0 ein (MMD begrenzt intern auf 1,0). → Bei uns: Morph-Werte immer auf 0–1 begrenzen, **genau eine** Zuordnung je Ausdruck (eine Sprache), Warnung bei doppelten Blendshapes im Ziel-Mesh, Hinweis auf Additive-Ebenen; Vorschau der Morph-Kurven.
- Fremde Welt-Codes mit „besserem Sync“ sind nicht öffentlich – wir bauen unsere eigene Lösung.
