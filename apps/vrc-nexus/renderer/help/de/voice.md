---
title: Sprachräume
summary: Sprechen in den Kanälen deiner Clubs und Gruppen – Sprechmodus, Lautstärke und was die Verschlüsselung bedeutet.
keywords: sprachräume voice kanäle mumble push-to-talk sprachaktivierung mikrofon taub stumm lautstärke club gruppe ghostnode konto anruf verschlüsselung panik
---
## Voraussetzung
Sprachräume brauchen ein **GhostNode-Konto** (melde dich dafür in den Einstellungen bei GhostNode an); ohne Konto gibt es keinen Zugang. Die Seite gibt es nur in der Windows-App. VRC Nexus ist dabei selbst der Sprach-Client – ein zusätzliches Programm brauchst du nicht.

## Kanäle und Beitreten
Es erscheinen nur Kanäle, die für dich bestimmt sind. Sie entstehen automatisch für deine Clubs, deine VRChat-Gruppen und deine Rollen auf der Webseite. Mit **Beitreten** gehst du in einen Kanal; unter „Personen“ siehst du, wer drin ist und wer gerade spricht.

## Sprechen
Der **Sprechmodus** hat drei Stufen:
- **Push-to-talk** – du sprichst, solange die Taste gehalten wird (Taste änderbar). Sie gilt, solange Nexus im Vordergrund ist; Uhr und Stream Deck funktionieren auch sonst.
- **Sprachaktivierung** – das Mikrofon öffnet sich ab einer Schwelle, die du am Pegelbalken einstellst.
- **Immer offen** – das Mikrofon sendet dauerhaft, solange du nicht stumm bist.

Mit den Knöpfen oben schaltest du das Mikrofon stumm oder dich taub. Pro Person kannst du die Lautstärke regeln oder sie nur bei dir stumm schalten.

## Panik und Verschlüsselung
Panik schaltet das Mikrofon immer sofort stumm und trennt die Verbindung; erst danach verbindest du dich wieder, wenn du bereit bist. Die Verbindung ist verschlüsselt (TLS + OCB-AES), aber **nicht Ende-zu-Ende** – der Server könnte theoretisch mithören. Für private Gespräche gibt es den **1:1-Anruf**, der Ende-zu-Ende verschlüsselt ist.

Mikrofon, Lautsprecher und Lautstärke kommen aus Einstellungen → Audio.
