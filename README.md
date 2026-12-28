# Uni-Bot

Richtet einen Uni-Discord mit einem Befehl komplett ein: Rollen, Channels, Rechte, Klausurplan, Lern-Timer.

## Starten
1. **Server anlegen:** In Discord einen leeren Server erstellen (das kann ein Bot nicht selbst).
2. **Bot anlegen:** [Discord Developer Portal](https://discord.com/developers/applications) → *New Application* → **Bot** → Token kopieren.
   Dort **Server Members Intent** und **Message Content Intent** einschalten. Nimm eine eigene App, nicht die eines anderen Bots.
3. **Auf den Host laden:** Dieses Repo auf bot-hosting.net installieren, Startdatei `index.js`. Beim ersten Start entsteht die `config.json` – dort nur `"token"` eintragen und neu starten. Das Token gehört nie ins Repo.
4. **Einladen:** Der Bot schreibt den Einladungslink in die Konsole (mit Administrator-Recht).
5. **`/setup`** in Discord ausführen und auf **⚡ Jetzt einrichten** klicken.

`/setup` kann man beliebig oft wiederholen: Fehlendes wird ergänzt, leere Standard-Kanäle von Discord (`#allgemein` usw.) werden gelöscht, bei den Bot-Kanälen setzt es die Rechte neu.

**🗑️ Alles löschen & neu** in `/setup` löscht alle bisherigen Kanäle samt Nachrichten und baut den Server neu auf. Vorher muss man `LÖSCHEN` eintippen. Rollen, Mitglieder, Fächer und Klausurplan bleiben. Gesichert wird nur der Aufbau, nicht die Nachrichten.

## Zugang
Neue sehen nur den Start-Bereich. Ein Klick auf „Regeln akzeptieren“ schickt eine Anfrage nach **🛂・anfragen**. Freischalten können nur der Owner und Admins, per Knopf oder mit `/student freischalten`. Moderatoren können das nicht.

## Anpassen
- Klausurtermine: in Discord mit `/klausur`, Startwerte in `src/exams.js`
- Fächer: in Discord mit `/fach hinzufuegen` und `/fach archivieren`
- Rollen und Channels: `src/layout.js`
- Studiengänge und Semester: oben in `src/modules/selfroles.js`
- Name, Farbe, Regeln, Auto-Mod: `config.json`

## Befehle
| Wer | Befehle |
|---|---|
| 🎓 Student | `/klausur import` `/klausur eintragen` `/klausur entfernen` `/klausur liste` `/lernen start` `/lernen stopp` `/lernen stand` `/fach liste` `/umfrage` `/voice` `/hilfe` `/userinfo` `/serverinfo` |
| ⚔️ Moderator+ | `/timeout` `/timeout-ende` `/dwarn` `/dwarns` `/dwarn-entfernen` `/notiz` `/notizen` `/clear` `/kick` `/ban` `/unban` `/lockdown` |
| 🛡️ Admin | `/setup` `/student freischalten` `/student entfernen` `/student offen` `/fach hinzufuegen` `/fach archivieren` `/ankuendigung` `/backup` `/regelnpanel` `/rollen-panel` |

`/klausur import` liest Termine aus einem Foto des Prüfungsplans. Die Texterkennung läuft im Bot selbst, das Bild geht an keinen Erkennungsdienst.

Test ohne echten Server: `npm test`
