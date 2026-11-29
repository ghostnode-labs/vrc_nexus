# Backlog – Fehler & Ideen

Sammelliste, bis genug für ein Update zusammen ist. Neue Einträge oben in der passenden Liste. Erledigte Punkte werden mit Version abgehakt.

Format: `- [ ] **Bereich** – Beschreibung` (Quelle/Datei, falls bekannt)

## 🚀 9.2 – geplant (Besitzerin: ab 29.11.2026, 02:10 Uhr; erst nach 9.1)

Aus der Roadmap (Screenshots der Besitzerin):
- **Voice 2.0** – Gruppen-Sprachräume (SFU auf dem eigenen Server, eigener TURN) · Sprachräume für VRChat-Gruppen mit Rollen · Push-to-Talk, Geräuschunterdrückung, Lautstärke je Person · Verschlüsselte Übertragung auch in Gruppen · Sprach-Nachrichten im Messenger
  - Besitzerin: **Voice 2.0 über Mumble** (der Mumble-Server läuft schon über `ghostnode`, voice.<domain>) statt eigener SFU. Plan: Sprachräume = Mumble-Kanäle (je VRChat-Gruppe/Club, Rechte über die Webseiten-Rollen/Gruppenrollen per Mumble-ACL bzw. Zertifikat-/Token-Anmeldung), Beitreten aus App/Webseite (`mumble://`-Link bzw. eingebetteter Web-Client), Push-to-Talk/Rauschunterdrückung/Lautstärke je Person kommen vom Mumble-Client. Hinweis: Mumble verschlüsselt den Transport (TLS + OCB-AES), aber nicht Ende-zu-Ende – der eigene Server könnte mithören; das in der Oberfläche ehrlich so benennen.
  - Besitzerin: **Nexus wird selbst der Mumble-Client** – kein separates Mumble-Programm nötig. Eigene Umsetzung des offenen Mumble-Protokolls in der App (TLS-Steuerverbindung mit Protobuf, Sprache per UDP/TCP-Tunnel mit Opus über Chromium-WebCodecs/WebAudio): Kanäle anzeigen/betreten, Sprechen mit Push-to-Talk/Sprachaktivierung, Rauschunterdrückung, Lautstärke je Person, Stummschalten, Sprech-Anzeige; Anmeldung mit dem GhostNode-Konto (Serverseitig ein Authenticator am Mumble-Server, der ein kurzlebiges Token der Webseite prüft; Rollen → Kanal-Rechte/ACL). Kein Code aus anderen Mumble-Clients übernehmen. Danach Android (gleiche Logik) und Uhr (Push-to-Talk-Knopf). Gäste ohne GhostNode-Konto: kein Zugang (bzw. nur Lobby, einstellbar).
  - Sicherheit: Skript gibt SuperUser-/Serverpasswort nie mehr im Klartext aus (nur Datei in /etc/ghostnode), damit nichts im Cron-/Update-Protokoll landet.
- **Eigenes Profil bearbeiten** (Besitzerin, 29.11.2026, Screenshot vom VRChat-Dialog „Edit Profile“) – im eigenen Profil über das „…“-Menü ein Fenster „Profil bearbeiten“ (eigenes Design, Masonry-Karten, zwischen den Sidebars): Status (Join Me/Online/Ask Me/Busy) + Statustext mit Verlauf und „Als Vorlage speichern“, Profilbild (Icon), Banner, Pronomen, Bio (Zeichenzähler) mit Bio-Links (hinzufügen/entfernen), Sprachen (Chips, max. 3), Profil-Thema (Farben Button/Icon/Subtitle, eigene Themen anlegen/löschen), Profil-Hintergrund, Namensschild-Effekt, Profil-Effekt, Icon-Rahmen (jeweils mit „Entfernen“). Nur Felder, die die VRChat-API für das Konto zulässt (VRC+-Felder nur anzeigen, wenn verfügbar), Abbrechen/Speichern, Prüfung nur mit Mocks.
- **Öffnung & Föderation** – Fediverse/ActivityPub: föderierte Profile und Beiträge · Geräteübergreifender, verschlüsselter Einstellungs-Abgleich · Mehrsprachigkeit ausbauen (weitere Sprachen über die Community)
- **Android 2.0** – Push-Benachrichtigungen ohne Google-Zwang (eigener Dienst) · Sprachanrufe auf dem Handy · Offline-Modus mit Abgleich beim nächsten Start
- **Webseite** – WoltLab: VRChat-Profilfeld, Online-Box und Kopplung mit dem Nexus-Konto · Öffentliche Profilseiten mit eigener Adresse (freiwillig)

Aus 9.1 verschoben:
- [ ] **Layout** – Kachelgrößen der Community-Seiten hängen davon ab, ob das Menü links oder oben ist (Seiten-Schlüssel vereinheitlichen).
- [ ] **Layout** – „Anpassen“ auf der Startseite und der Layout-Modus lassen sich getrennt umschalten (zusammenführen).
- [ ] **Design** – in manchen Karten mehr als ein gefüllter Hauptknopf (Knopf-Rollen je Karte prüfen: ein Hauptknopf).

Server-Hinweis: Produktionsserver läuft PHP 8.5 – phpMyAdmin 5.2.3 (neueste stabile, Stand 29.11.2026) ist offiziell nur bis 8.3 freigegeben; bei neuer Version im Script nachziehen.

## 🗺 9.3 – geplant
Plan: docs/update-9.3.md

## 🗺 9.4 – geplant
Plan: docs/update-9.4.md

## 🗺 9.5 – geplant (Notizen)
- [ ] **🕺 Tanz-Studio (MMD-Bewegungen, .vmd)** – eigener VMD-Leser (öffentliches Dateiformat, eigene Umsetzung; Shift-JIS-Knochennamen → Humanoid-Zuordnung). Getestet mit Beispieldateien der Besitzerin: Tanz (145 Knochen, 60 Morphs, 199 s), Kamera (271 Kamera-Keys), Requisit (Stuhl: „Alle Eltern“/„Zentrum“). Bewegungsdateien liefern wir nie mit (Nutzungsbedingungen der Motion-Creator).
  - **Weg 1 – live über OSC-Tracker (VR):** Nexus rechnet aus der VMD pro Bild Hüfte, Brust, Füße, Knie, Ellbogen und schickt sie als OSC-Tracker an VRChat; Musik synchron, Tempo, Schleife, Spiegeln, Höhe/Größe anpassen. Kopf/Hände bleiben beim Spieler. Panik/Stopp beenden sofort.
    - **Musik für alle (Besitzerin, 29.11.2026):** zweite Audio-Ausgabe – die Musik geht zusätzlich auf ein virtuelles Mikrofon (z. B. virtuelles Audiokabel, in VRChat als Mikro gewählt), damit andere sie synchron zum Tanz hören; eigener Mithör-Ausgang bleibt. Auswahl in 🔊 Audio („Musik an virtuelles Mikro“), Lautstärke getrennt, Versatz-Regler (ms) zum Angleichen von Ton und Bewegung, optional Mikro-Mix (eigene Stimme dazu). Hinweis: VRChat-Mikro ist sprachoptimiert (Qualität begrenzt); Musikrechte liegen bei der Person.
  - **Weg 2 – Konverter in VRC Nexus („VMD → Unity“):** Tanz → Humanoid-AnimationClip (.anim) inkl. Finger, Morphs → Blendshape-Kurven mit Zuordnungstabelle (MMD-Namen ↔ Avatar-Blendshapes, editierbar), Requisiten-VMD (z. B. Stuhl) → generische Animation für ein Objekt, **Kamera-VMD → Kamerafahrt** (a) für die VRChat-Kamera im Foto-Studio (Kamera-Fahrten, OSC `/usercamera/Pose`, Zoom/FOV) und (b) als Unity-Kamera-Animation. Ausgabe als Unity-Paket mit Ordner + Anleitung; dazu Unity-Helfer in `apps/unity-tools`, der Tanz-Schalter ins Avatar-Menü (FX/Action-Layer, Parameter) einbaut. Nexus startet Tanz + Musik + Kamera synchron per OSC.
  - Vorschau im Konverter (Strichfigur + Kamera-Pfad), Länge/Bildrate (30 → 60 fps), Ausschnitt wählen, Fehlerbericht für unbekannte Knochen.
  - **Auch für MMD-Stationen in VRChat-Welten** (Besitzerin, 29.11.2026): Export als Paket für Welt-Creator – Humanoid-Clip + Animator-Override für die Station, Musik- und Kamera-Sync in der Welt (Udon), Anleitung. Quellen nur zur Recherche (eigener Code): maoxig/UnityMMDConverter, stereoarts.jp (MMD4Mecanim, proprietär – nicht verwenden), Bilibili-Anleitung BV1x1d1ByEBq. Recherche-Notizen: Haiku-Helfer.

## 🗺 9.6 – geplant (Notizen)

- [ ] **Webseite – Instagram-Anbindung** (Besitzerin, 29.11.2026) – über die offizielle Instagram Graph API (Business-/Creator-Konto mit Facebook-Seite, Meta-App): automatische Posts bei Releases (Bild + „New in …“), Poster/Events von der Webseite posten, Kommentare/DMs im Admin anzeigen. Zugriffs-Token nur als Server-Secret (`/etc/ghostnode`), nie in Git/Chat; Meta-Grenzen beachten (Tageslimit, Bilder per öffentlicher URL, Reels/Stories eingeschränkt). Nie 18+-Inhalte.
  - **Eigenes privates Repo** für diese Teile (Name legt die Besitzerin fest; anlegen macht sie selbst). Nur der Server braucht Zugriff: `ghostnode update` klont/aktualisiert es mit einem **schreibgeschützten Deploy-Key** (privater Schlüssel root-only unter `/etc/ghostnode`, öffentlicher Teil als Deploy-Key im Repo), die Webseite bindet es als optionales Modul ein (fehlt es, läuft die Seite normal weiter). Für die Arbeit daran muss das Repo der Sitzung per add_repo hinzugefügt werden.

## 🛠 9.1 – Bugfix (9.1.0)

Von dir gemeldet (29.11.2026, mit Screenshots):
- [x] **Jede Seite in Nexus durchsehen (Besitzerin: „in jeder Seite nachschauen“)** (9.1.0) – vollständige Durchsicht ALLER Seiten und Unterseiten/Reiter (inkl. 18+, Admin, Werkzeug-Ansichten, Popups) mit großen, realistischen Testdaten (z. B. 400 Freunde, 30+ Orte, 75 in privaten Welten, viele News mit Bildern, lange Namen, viele Gruppen) in allen Themes und den Breiten 1920/1440/1100/800/420. Automatische Prüfung (Überlappung, Abschneiden, Überlauf, Schrift < 12 px, Kontrast, JS-Fehler) UND Screenshots jeder Seite, die einzeln angesehen werden; Befunde in diese Liste, dann beheben und erneut prüfen.
- [x] **Überlappungen** (9.1.0) – Karten/Bereiche überlagern sich bzw. werden abgeschnitten auf: Werkzeuge → Alle Werkzeuge (Abschnitte „VR & Extras“, „Gruppe“, „Alltag“ – z. B. „Instanz-Warteschlange“, „Screenshot-Manager“ abgeschnitten), Stream-Bot → Alerts (Abo/Geschenk-Abos/Bits/Raid/Super Chat/Mitglied …), 🔞 Spielzeug-Seite (Wearables/Höhepunkt ↔ Szenen-Begleiter/Lust-Meter), Nexus Pulse → News (Karten unten überdeckt). Ursache im Masonry/Auto-Raster suchen (Höhe nach dem Laden von Bildern/Inhalt, Abschnitte als Karten), Prüfung muss echte Datenmengen abdecken.
- [x] **Layout-Modus** (9.1.0) – der S/M/L/XL-Wähler soll nur für die gesamte Box (Bereichskarte) gelten, nicht für einzelne Einträge darin (z. B. nicht für jede Instanz in Freunde-Orte).
- [x] **Abstand zwischen Boxen** (9.1.0) – zwischen allen Karten/Bereichen immer ein kleiner, gleichmäßiger Abstand; nie berühren oder überlappen. Beispiel Freunde-Orte: „Private Welt / unterwegs“ (75 Freunde) läuft unten in „Online auf der Website / App“ hinein (letzte Zeile abgeschnitten), und der S/M/L/XL-Wähler ragt rechts über den Rand („XL“ abgeschnitten).
- [x] **Layout ändern passt sich nicht sauber an** (9.1.0) – nach dem Umstellen einer Kachel (z. B. 🔞 Spielzeug → „PCS“ auf L) bleibt rechts daneben eine Spalte leer, und die Karten darunter („Puls-Kopplung“, „Stimm-Kopplung“) schieben sich unter bzw. in die geänderte Karte. Nach jeder Größenänderung muss das Raster sofort komplett neu packen: freie Spalten rechts mit passenden Karten füllen, Höhen neu messen, nichts überlappt. Mit vielen Karten unterschiedlicher Höhe testen. Zweites Beispiel (Besitzerin): „Stimm-Kopplung“ auf S überlappt die „PCS“-Karte (L) seitlich, „Szenen-Timer“ (M) beginnt innerhalb von PCS – Karten liegen übereinander statt nebeneinander.
- [x] **Layout-Modus bei Listen/Feeds: nur Spaltenzahl** (9.1.0) – bei gleichartigen Einträgen (z. B. Nexus Pulse News, Feeds, Listen) fragt der Layout-Modus nur „Wie viele Spalten?“ (1–4) für die ganze Liste, statt an jeder einzelnen Karte S/M/L/XL anzubieten. Größenwähler je Karte nur bei echten Bereichskarten. Ebenso **Werkzeuge → Alle Werkzeuge**: dort gilt das Layout für die ganze Seite (Spaltenzahl der Abschnitte), keine S/M/L/XL-Wähler an den einzelnen Abschnitten (Bilder, VR & Extras, Gruppe, Alltag, Verknüpfungen …). Dort zusätzlich: Text von „Instanz-Warteschlange“ wird unten abgeschnitten, und die Layout-Leiste verdeckt die letzte Zeile.
- [x] **Nexus Pulse mit Bildern** (9.1.0) – News-Karten zeigen das Vorschaubild des Beitrags (Titelbild/Thumbnail aus der Quelle bzw. og:image), mit Platzhalter wenn keins da ist, lazy geladen; Layout so, dass Bilder die Kartenhöhe nicht nachträglich verschieben (feste Bildhöhe/Seitenverhältnis).
- [x] **Leiste „Layout bearbeiten“ unten** (9.1.0) – liegt über den Seitenleisten (links über der Sprach-Flagge/Menü-Ende, rechts über der Freundesliste). Muss wie alle Popups zwischen den Seitenleisten sitzen (Seitenleiste | Leiste | Seitenleiste) und darf nichts verdecken; Text an die neue Logik anpassen (Spaltenzahl bei Listen, Größe nur bei Bereichskarten).
- [x] **Kopfzeile ohne Hintergrund-Kachel** (9.1.0) – die feste Kopfzeile (Titel, Status, Layout/Panik/Konto) soll nicht als Kachel/Box mit Hintergrund, Rahmen und Schatten erscheinen, sondern frei auf dem Seitenhintergrund stehen. Vorschlag: erst beim Scrollen (wenn Inhalt darunter durchläuft) eine dezente Unschärfe ohne sichtbaren Kasten, damit der Text lesbar bleibt.
- [x] **Drag & Drop im Layout-Modus** (9.1.0) – Bereichskarten/Abschnitte per Ziehen umsortieren (Reihenfolge je Seite gemerkt, mit „Zurücksetzen“); Vorschau-Platzhalter beim Ziehen, Raster packt sofort neu, keine Überlappung. Barrierefrei: auch per Tastatur verschiebbar (z. B. Karte fokussieren → Pfeiltasten/„nach vorn/hinten“-Knöpfe), Ansage für Screenreader; auf Touch lange drücken zum Ziehen.
- [x] **Freunde-Orte** (9.1.0) – Welten/Instanzen generell untereinander (1 Spalte, volle Breite); der Bereich „Privat“ als große Box (L–XL, 3–4 Spalten).


Webseite (gleiche Runde, eigenes Repo ghostenode):
- [x] **Admin → Mein Konto** (9.1.0) – große leere Fläche oben links (Raster füllt nicht auf; Karten „Discord/E-Mail“ und „Zwei-Faktor“ rutschen weit nach unten), rechts laufen Karten über den Rand (Protokoll, Meine Geräte abgeschnitten), Navigation oben rechts ragt über den Rand (Suche/Theme/Sprache teils abgeschnitten). Ganzen Admin-Bereich mit echten Datenmengen (langes Protokoll) prüfen.

Aus den 9.0-Prüfungen bekannt (Vorschlag zum Mitnehmen):
- [x] **Layout** (9.1.0) – 7 Seiten haben eine einzelne breite Karte, die bei kleiner Kachelgröße in sich seitlich scrollt statt umzubrechen (Aktivität, Spiel & OSC → Kamera/Live/Sprache, Einstellungen → Integrationen, Statistik, Werkzeuge → Stream Deck).
- [x] **Design** (9.1.0) – 38 Symbol-Knöpfe ohne Beschriftung für Screenreader (27 davon Emoji-/Kaomoji-Auswahl, dazu ↻ ■ ◀ ▶ ↺).
- [x] **Design** (9.1.0) – Kontrast: Uhr-Ziffernblatt-Vorschau-Chips und ein Lizenz-Rollen-Etikett in hellen Themes.
- [x] **Sprache** (9.1.0) – Größenwähler-Beschriftungen wechseln die Sprache erst nach Neuzeichnen der Karte.
- [x] **Avatar je Welt** (9.1.0) – bei schnellem Weltwechsel wird ein Wechsel übersprungen statt nachgeholt.

Zusätzlich in 9.1.0 behoben (Seitenprüfung mit allen Themen und Breiten):
- [x] **Schmale Fenster** (9.1.0) – Knöpfe unten in der linken Leiste (Thema, Krone, Schild, Flagge) liegen untereinander in der Leiste; Startseiten-Reiter behalten ihre Größe.
- [x] **Roter Fehler-Balken „Cannot set properties of null“** (9.1.0) – Aktualisieren scheiterte, wenn die Verbindungs-Karte fehlte; „Spiel & OSC“ und Stream-Bot blieben nach einem Fehler hängen.
- [x] **Favoriten (schmal)** (9.1.0) – waagerechte Leiste ohne gequetschten Leer-Hinweis.

## 🐞 Fehler

- [x] **Gruppen-Moderation** (9.0.0) (Profil/Moderation → „Gruppen-Moderation“) – Jede Gruppe ist eine große Karte mit allen Knöpfen, die Liste wird sehr lang. Ziel: **aufklappbar (Dropdown/Akkordeon)** – zugeklappt nur Bild, Name, Mitglied seit/Rollen-Kurzinfo; Rollen, + Rolle, Entfernen, Bannen, Bann aufheben, Gruppe öffnen erst nach dem Aufklappen.
- [x] **Profil-Fenster eines Nutzers** (9.0.0) (z. B. Freund öffnen) – Aufbau neu ordnen:
  - **Linke Spalte fixiert**, nur der rechte Bereich (Reiter Info, Gemeinsame Freunde, Gruppen …) **scrollt**.
  - Knöpfe **Nachricht / Anrufen / Community-Profil** aus der Nexus-Community-Zeile **in die linke Spalte** unter die Profilkarte (drei Knöpfe nebeneinander).
  - Die fünf Werte-Kacheln (Im Spiel 7 Tage, Im Spiel 30 Tage, Sitzungen, Zuletzt gesehen, Freund seit) **untereinander in die linke Spalte** darunter.
  - „Wann ist X online?“ (Heatmap) bekommt die **linke Hälfte** des Info-Reiters, **„Meine Notiz“** (mit Favorit, Benachrichtigen, Eigene Listen) rückt **rechts daneben nach oben**.
  - Abschnitt **„Gemeinsam“ (gemeinsame Freunde)** aus dem Info-Reiter **entfernen** – gibt es schon im Reiter „Gemeinsame Freunde“.

## 💡 Ideen

- [ ] **Puls über Health Connect** (Idee, 29.11.2026) – Handy liest den Puls aus Android Health Connect (z. B. von Samsung Health, Ring oder Brustgurt) und gibt ihn an Nexus weiter – praktisch zum Testen ohne Uhr. Hinweis: Health Connect liefert keine Live-Werte, sondern mit Verzögerung (je nach App Minuten) – nur als Notlösung/Anzeige, nicht für Puls-Kopplung in Echtzeit.
- [x] **Chatbox + Chatbox-Studio zusammenführen** (9.0.0) (Werkzeuge → Chatbox) – heute zwei getrennte Karten (links „Chatbox“ mit Textfeld, Emojis, Übersetzen, Senden, Zuletzt; rechts „Chatbox-Studio“ mit Vorschau, Platzhaltern, Vorlagen, Schnelltexten, Geplant, Verlauf). Ziel: **ein gemeinsamer, schönerer Editor** – oben Textfeld mit Live-Vorschau „wie in VRChat“ direkt darunter, Platzhalter/Emojis/Kaomoji als einklappbare Leisten oder Einfüge-Menü am Textfeld, Optionen (Übersetzen, lange Nachrichten aufteilen, Tipp-Anzeige, Ton, Verzögerung) als kompakte Schalterzeile, Senden/Leeren/Als Schnelltext speichern/Planen als eine Aktionsleiste; Schnelltexte, Vorlagen, Geplant und Verlauf als Masonry-Karten darunter. „Zuletzt“ und „Verlauf“ zusammenlegen (doppelt). Volle Breite, Masonry, keine Lücken.

## ✅ Erledigt

### Erledigt (8.2.0)

- [x] **Geräte (Tools → 📡 Geräte)** – Karten „Verbindung“ und „Gekoppelte Geräte“ nutzen jetzt die ganze Breite (zwei gleich breite Spalten, auf schmalen Fenstern eine). Nur CSS (`renderer/css/app.css`, `#toolBody > .nc-grid:has(.nw-design)`).
- [x] **Geräte** – Nie verbundene Geräte zeigen „noch nie verbunden“ statt „zuletzt noch nie“ (`ago()` in `nexus-watch.js`).
