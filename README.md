# Uni-Bot

Nur für den Studiengang Wirtschaftsinformatik. Richtet den Discord mit einem Befehl komplett ein: Rollen, Channels, Rechte, Klausurplan, Lern-Timer.

## Starten
1. **Server anlegen:** In Discord einen leeren Server erstellen (das kann ein Bot nicht selbst).
2. **Bot anlegen:** [Discord Developer Portal](https://discord.com/developers/applications) → *New Application* → **Bot** → Token kopieren.
   Dort **Server Members Intent** und **Message Content Intent** einschalten. Nimm eine eigene App, nicht die eines anderen Bots.
3. **Auf den Host laden:** Dieses Repo auf bot-hosting.net installieren, Startdatei `index.js`. Beim ersten Start entsteht die `config.json` – dort nur `"token"` eintragen und neu starten. Das Token gehört nie ins Repo.
4. **Einladen:** Der Bot schreibt den Einladungslink in die Konsole (mit Administrator-Recht).
5. **`/setup`** in Discord ausführen und auf **⚡ Jetzt einrichten** klicken.

`/setup` kann man beliebig oft wiederholen: Fehlendes wird ergänzt, leere Standard-Kanäle von Discord (`#allgemein` usw.) und leere Bot-Kanäle aus früheren Versionen werden gelöscht, bei den Bot-Kanälen setzt es die Rechte neu.

**🗑️ Alles löschen & neu** in `/setup` löscht alle bisherigen Kanäle samt Nachrichten und baut den Server neu auf. Vorher muss man `LÖSCHEN` eintippen. Auch alle alten Rollen verschwinden, außer denen aus dem Aufbau und denen anderer Bots. Mitglieder und Klausurplan bleiben. Gesichert wird nur der Aufbau, nicht die Nachrichten.

## Zugang
Neue sehen nur Regeln und Ankündigungen. „Regeln akzeptieren“ gibt sofort die Rolle 🎓 Student. Jeder Neue erscheint in **🛂・anfragen**. Owner und Admins können dort **Ablehnen**: Die Rolle ist weg, und die Person kommt nur mit `/student freischalten` wieder rein. Moderatoren können das nicht.

## Eigene Lernräume
Wer **➕ Lernraum erstellen** betritt, bekommt einen eigenen Sprachkanal. Im Chat des Raums liegt ein Panel: Name, Plätze, sperren, verstecken, einladen, rauswerfen, übergeben, Lern-Timer. Alternativ `/voice`; `/voice panel` postet das Panel neu.

## Lerntermine
In **➕・termin-erstellen** auf den Knopf klicken (oder `/termine hinzufuegen`): Der Bot postet einen Termin mit **Teilnehmen**-Knopf in **📆・lerntermine**. 5 Minuten vorher legt der Bot einen Lernraum an, den nur die Teilnehmer (und das Team) sehen, und erwähnt sie. Wer später noch auf **Noch teilnehmen** klickt, sieht ihn auch. Bleibt der Raum leer, verschwindet er 30 Minuten nach Beginn. Ist der Termin vorbei, löscht der Bot ihn samt Erwähnungen, abgesagte nach 30 Minuten.

## Autodelete
`/autodelete an zeit:2h` löscht Nachrichten im Kanal immer nach 2 Stunden (1 Minute bis 30 Tage). Angepinntes, laufende Umfragen und Timer bleiben. Nachrichten von vor dem Einschalten bleiben, außer mit `auch_alte:True`. Nach **Alles löschen & neu** muss man es neu einschalten.

## Anpassen
- Klausurtermine: in Discord mit `/klausur`, Startwerte in `src/exams.js`
- Rollen, Fächer und Channels: `src/layout.js`
- Name, Farbe, Regeln, Auto-Mod: `config.json`

## Befehle
| Wer | Befehle |
|---|---|
| 🎓 Student | `/klausur import` `/klausur eintragen` `/klausur entfernen` `/klausur liste` `/termine hinzufuegen` `/termine liste` `/termine absagen` `/lernen start` `/lernen stopp` `/lernen stand` `/umfrage` `/voice` `/hilfe` `/userinfo` `/serverinfo` |
| ⚔️ Moderator+ | `/termine delete` `/timeout` `/timeout-ende` `/dwarn` `/dwarns` `/dwarn-entfernen` `/notiz` `/notizen` `/clear` `/kick` `/ban` `/unban` `/lockdown` |
| 🛡️ Admin | `/setup` `/student freischalten` `/student entfernen` `/student offen` `/autodelete an` `/autodelete aus` `/autodelete liste` `/ankuendigung` `/backup` `/regelnpanel` |

`/klausur import` liest Termine aus einem Foto des Prüfungsplans. Die Texterkennung läuft im Bot selbst, das Bild geht an keinen Erkennungsdienst.

Test ohne echten Server: `npm test`
