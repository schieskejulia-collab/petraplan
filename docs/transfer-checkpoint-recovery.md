# Lokale Speicherpunkte und lesende Wiederherstellung

Der lokale profilgebundene Prüflauf schreibt zusätzlich zu Bericht und finalem Transfernachweis ein eigenes Speicherpunktprotokoll während des Laufs. Der kontrollierte HTTPS-Reader kann inzwischen separat konfigurierte, [geschützte lokale Speicherpunkte](controlled-read-checkpoints.md) nutzen. Standardmäßig bleibt dieser Netzwerkweg im Arbeitsspeicher; es wird kein Speicher aktiviert.

## Verwendung

```sh
node scripts/profiled-order-review.mjs --headers heads.json --items items.json --scope scope.json --output review.json
node scripts/recover-order-transfer.mjs --journal review.json.checkpoints.ndjson --output recovered.json
```

Ausgaben des ersten Befehls:

- `review.json`: fachlicher Prüflauf, wenn die Eingaben auswertbar waren;
- `review.json.transfer.json`: finaler Transfernachweis wie bisher;
- `review.json.checkpoints.ndjson`: Speicherpunkte während des tatsächlichen Laufs.

`--checkpoint-output` legt einen anderen Speicherpfad fest. Alle drei Ausgabepfade müssen verschieden sein und dürfen keine Eingaben ersetzen. Exklusive Neuerstellung verhindert das Überschreiben vorhandener Dateien. Das Verzeichnis muss existieren. Neue Nachweisdateien werden mit Modus 0600 erstellt. Der unterstützte Speicherweg ist ein lokales Linux-Dateisystem mit den benötigten Datei- und Verzeichnis-Sync-Operationen; bei fehlender Unterstützung wird kein Erfolg vorgetäuscht.

## Was protokolliert wird

Die CLI wartet auf Speicherpunkte vor dem tatsächlichen Einlesen, nach gezählten Chunks, nach Empfang, vor und nach Verarbeitung sowie beim Beginn/Ende separater Regelauswertung und Codeidentitätsprüfung. Auch vor und nach der Berichtsausgabe werden Grenzen protokolliert. Die Abschlussmarkierung kommt zuletzt. Eine Ausgabe auf stdout erfolgt erst nach erfolgreichem Abschluss dieser Schritte.

Ein Speicherpunkt enthält eine Kopie des bestehenden `transfer-journal-v1`-Metadatenstands, eine Sequenznummer, den Hash des Vorgängers, eine benannte Grenze, den lokalen Erstellungszeitpunkt des Speicherpunktversuchs und den Stand der Berichtsausgabe. Dieser Zeitpunkt liegt vor dem Schreiben/Sync und ist kein unabhängiger Zeitstempel. Die CLI speichert dort keine Eingabebytes, Tokens, Dateipfade oder HTTP-Header. Das generische Modul wird nur von vertrauenswürdigem Anwendungscode mit Journalmetadaten aufgerufen; es ist kein Upload- oder Benutzer-API-Eingang.

Schreiben erfolgt seriell. Nach jeder vollständig geschriebenen Zeile wird `FileHandle.sync()` abgewartet, nach der ersten Zeile zusätzlich ein Sync des übergeordneten Verzeichnisses. Die Bestätigung an den Aufrufer folgt erst danach. Die Zeile selbst enthält nur `file_sync_requested`: Sie kann nicht ihre eigene erfolgreiche Sync-Rückkehr bezeugen. Ein Schreib-/Sync-Fehler sperrt weitere erfolgreiche Anhänge und damit einen regulären Abschluss. Vorhandene Dateien werden weder geleert noch fortgesetzt.

Node beschreibt `filehandle.sync()` als Anforderung, Daten des Dateideskriptors an das Speichergerät zu übertragen; die Umsetzung hängt von Betriebssystem und Gerät ab: [Node.js 24, FileHandle.sync](https://nodejs.org/docs/latest-v24.x/api/fs.html#filehandlesync).

Grenzen pro Datei: 32 MiB, 4096 Datensätze, 512 KiB pro vollständiger Zeile. Ein Grenzübertritt beendet den Prüflauf ohne bestätigten Abschluss. Das Protokoll speichert Metadaten, keine zum späteren Weiterverarbeiten geeigneten Source-Chunks.

## Wiederherstellung

`recover-order-transfer.mjs` liest ausschließlich. Der ursprüngliche Log wird nicht verändert, abgeschnitten oder erweitert. Es werden eine begrenzte Datei und ausschließlich vollständige, mit Zeilenumbruch abgeschlossene Einträge verarbeitet. Sequenz, Vorgängerhash, operationId und jede Zeilenprüfsumme werden geprüft. Doppelte JSON-Feldnamen, ungültiges UTF-8/JSON, falsche Hashes, fremde Vorgänge, Einträge nach einer Abschlussmarkierung und vollständige beschädigte Zeilen führen zum Abbruch. Eine nicht abgeschlossene letzte Zeile wird als unbestätigter Rest markiert und verworfen. Ein leerer Log oder ein Log ohne vollständigen Speicherpunkt lässt keine Wiederherstellung zu. Symlinks und andere Dateitypen werden abgewiesen.

Das Ergebnis `transfer-checkpoint-recovery-v1` enthält nur den letzten vollständig lesbaren Journalstand und seine Wiederherstellungsbasis. Es enthält **keine fachliche Auswertung**, keine kanonischen Daten, kein Schreibrecht und keine Freigabe. Die mobile Ansicht unter `/reports/orders` kann diese Datei öffnen und zeigt die letzte Grenze, verworfene Restbytes, Abschlussstatus und den protokollierten Stand der Berichtsausgabe.

Ein vorheriger Stand `running` bleibt `running`: Ein fehlendes Ende wird nicht erfunden, eine alte monotone Uhr wird nicht in den neuen Prozess verlängert. Selbst ein protokollierter vollständig ausgeführter Empfang oder eine abgeschlossene Verarbeitung macht keine verlorene fachliche Auswertung gültig. `completion_unproven` besagt, dass dieser gelesene Stand keinen vollständigen Abschluss belegt. Es beweist weder, dass der alte Prozess beendet ist, noch, dass ein Stromausfall die Ursache war.

Ein neuer Prüflauf benötigt eine neue Vorgangs-ID, neue Ausgabedateien und neu eingelesene/validierte Eingaben. Die vorhandenen Checkpoints erlauben keine automatische Fortsetzung und keinen Wiedergebrauch gespeicherter Fragmente. Im lokalen lesenden Weg entstehen keine ERP-Schreiboperationen. Ein echter wiederaufnehmbarer ERP-Transfer braucht zusätzlich eine dauerhafte Zielablage, unveränderte Snapshot-Identität, stabile Wiederholungskennungen und erneute Berechtigungsprüfung; diese Eigenschaften sind hier nicht implementiert.

## Beweisgrenzen

- Getestet wird ein harter Prozessabbruch per SIGKILL. Ein physischer Stromausfall mit Festplattencontroller, Cache, Dateisystem, Netzlaufwerk oder Hostverlust ist damit nicht nachgewiesen. Es gibt keine Hardware-/Backup-/Verfügbarkeitsgarantie.
- Sync-Bestätigungen hängen vom lokalen Dateisystem ab. Ein lesbarer Log beweist nicht unabhängig, dass ein früherer Sync vor dem Abbruch bestätigt wurde. Der Wiederherstellungsleser bestätigt nur jetzt gelesene vollständige Einträge.
- Die Hashkette erkennt interne Brüche. Ohne separat vertrauenswürdigen Anker erkennt sie keinen vollständigen Neuentwurf und kein Entfernen eines vollständigen Endabschnitts. Sie ist kein manipulationsgeschütztes Audit-Log und hat keinen unabhängigen Zeitstempel.
- Berichtsschreiben wird weiterhin separat beobachtet. Ein `written` im Speicherpunkt enthält dessen protokollierten SHA-256; die Wiederherstellung liest und prüft die Berichtsausgabedatei nicht automatisch. Für diese besteht dadurch keine zusätzliche dauerhafte Speicherbestätigung.
- Kein Nachweis von SAP-/Odoo-Live-Betrieb, Mandantentrennung, physischer Redundanz oder automatischer Wiederaufnahme. Kein Deployment oder Aktivieren der abgeschalteten Netzwerk-API.

## Gegenproben

Tests verwenden echte Dateien und Unterprozesse. Deterministisch bestätigte Speicherpunkte werden vor SIGKILL abgewartet; getestet werden Abbruch während des Empfangs, während Verarbeitung und vor bestätigtem Berichtsschreiben. Die Wiederherstellung läuft anschließend in einem anderen Prozess und ihr Ergebnis wird vom mobilen Parser gelesen. Hinzu kommen unvollständige letzte Zeilen, beschädigte vollständige Zeilen, doppelte JSON-Felder, vertauschte Sequenzen, fremde Vorgänge, Dateilimits, Pfad-/Symlinkkollisionen, parallele Speicheranforderungen und ein fehlgeschlagener Sync. Ein tatsächlicher CLI-Lauf bindet den protokollierten Berichtshash an die Ausgabebytes. Keine Originale A/B oder Kundendaten werden veröffentlicht.

Lokale Validierung dieser Änderung: 306 mobile Node-Tests bestanden, 0 Fehler, 0 ausgelassen; davon 19 neue Gegenproben. Mobile TypeScript-Prüfung und Produktionsbuild bestanden. Die neue Speicherpunktansicht hat noch keine visuelle Browser-/Handyabnahme. Ein Hardware-Stromausfall, die Abnahme einer beständigen Ablage im tatsächlichen Serverbetrieb und automatische Fortsetzung sind weiterhin offen.
