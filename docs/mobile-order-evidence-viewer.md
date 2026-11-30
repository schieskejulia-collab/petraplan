# Mobile Regel- und Übertragungsberichte

Stand: 30. November 2026. Lesende lokale Dateiansicht unter `/reports/orders`.

## Verhalten

Die bisherige Ansicht unter `/reports` liest archivierte `sap-order-snapshot-v1`-Läufe. Sie enthält einen Verweis auf die neue Ansicht. Die neue Ansicht unterstützt:

- rohe `profiled-order-review-v1`-Engine-Ergebnisse;
- lokale CLI-Berichte mit `reportType: profiled-order-review-v1`, Regelergebnis und Transferjournal;
- `controlled-order-read-v1` mit Ergebnis oder blockiertem Abruf;
- separate `profiled-review-transfer-evidence-v1`-Nachweise, auch wenn der lokale Lauf keine Ergebnisdatei schreiben konnte.
- `transfer-checkpoint-recovery-v1` als lesenden Speicherpunkt ohne fachliche Auswertung; siehe [Wiederherstellungsgrenzen](transfer-checkpoint-recovery.md).

Zuerst erscheinen Gesamtstatus, Fehler, Unentscheidbares, nicht ausgewertete und erfüllte Regeln. Gezählt werden Regelbewertungen, nicht Aufträge oder Dateien. Von dort führen vier Ansichten zu Übertragung, Regelbewertungen, Originaldaten und Dateibasis. Gesamtstatus und Laufkontext bleiben oben stehen. Die Prüfungsliste behält beim Rückweg ihren Filter und ihre Seitengröße. Listen zeigen zunächst 30 Einträge; vollständige Rohdaten und Journale bleiben hinter Details erreichbar.

Jede Regel zeigt den gespeicherten Ausgang, beobachtete/berechnete Werte, primäre und zugehörige Fundstellen sowie Profil- und Quellprüfsummen. Der Viewer berechnet keine Geschäftsregeln erneut. Ein `passed`-Eintrag wird auch dann als erfüllt bezeichnet, wenn sein technischer Regelcode einen Fehlernamen trägt.

Die Originalwertadressierung ist an ID, Version **und** SHA-256 des bekannten Testprofils gebunden. Sie ist ein Anzeigevertrag, keine zweite Implementierung der Regeln. Andere Profile können als Berichte angezeigt werden; ihre Fundstellen werden nicht stillschweigend dem bekannten SalesOrder-Schema zugeordnet. Originaldaten bleiben separat verfügbar. Fehlende Felder, `null`, `false`, Null und leere Strings werden unterschieden. Doppelte Quellzeilen werden nicht bereinigt.

## Übertragung und Beweisgrenzen

Empfang und Verarbeitung werden getrennt angezeigt. Versuch, Zeitpunkte, monotone Dauer, aufbewahrte Bytes, beobachtete Datensätze, Hashumfang, Sollvergleiche, letzte bestätigte Grenze und Beobachtungscodes bleiben nachvollziehbar. Ohne deklariertes Soll erscheint kein bestätigter Soll-Ist-Vergleich. Ein Präfixhash wird ausdrücklich als Präfix bezeichnet. Ein abgeschlossener Transport darf weiterhin fachliche Fehler enthalten.

Die Datei bleibt ausschließlich im Arbeitsspeicher des Browsers; kein Upload, Storage, neuer Netzabruf oder ERP-Schreibzugriff. Schließen und Neuladen beenden die Ansicht. Der Download gibt die unveränderte geöffnete Datei zurück. Keine Aktivierung der standardmäßig abgeschalteten Abruf-API.

Der Parser begrenzt Dateien auf 2 MiB, verlangt striktes UTF-8, verwirft doppelte JSON-Feldnamen und begrenzt Verschachtelung/Listen. Er prüft Ergebnislisten gegen Regelbewertungen, Zähler und Regel-/Quellbasis. Für bekannt adressierbare Profile werden Fundstellen auf gültige Quellzeilen beschränkt; fehlende Felder bleiben zulässig. Journal-IDs, Präfix-/Stream-Abgrenzung und der innere Journalhash werden geprüft. Lösungsschlüssel und rohe ERP-Payloads sind keine Regelberichte.

**Kein Echtheitsnachweis:** Ein passender Hash innerhalb derselben Datei beweist keinen unveränderten historischen Stand. Quellidentität, Profilautorität, tatsächliche Ausführung, Sender, Zeitstempel und Snapshot-Garantie sind nicht unabhängig bestätigt. Die Ansicht stellt gespeicherte Aussagen dar. Sie gewährt keine Freigabe und garantiert weder dauerhafte Speicherung noch Wiederaufnahme nach Stromausfall. Ein kontrollierter Bericht ist kein belegter SAP-/Odoo-Hosted-Abnahmetest.

## Validierung und Abhängigkeiten

Die Änderung kombiniert die bestehende mobile Archivansicht aus PR #67 mit dem Prüfkern/Transferweg aus PR #69 auf einem eigenen Arbeitszweig. Kein offener PR wurde zusammengeführt. Für die neue PR ist #69 die Basis; #67 ist als übernommene Archivansicht enthalten. Ein späterer Merge muss diese Überschneidung berücksichtigen.

Lokale Validierung:

- 287 mobile Node-Tests bestanden, 0 Fehler, 0 ausgelassen.
- 15 neue Gegenproben, einschließlich realer Engine-Ausgaben und eines tatsächlichen CLI-Dateilaufs bis zum Viewer-Parser. Ein zweiter Lauf mit fehlender Datei prüft den separaten Abbruchnachweis.
- Die vier zuvor fehlenden Fehlerklassen bleiben erhalten: Kopfsumme, Positionsbetrag, Währungsabweichung und Auftrag ohne Positionen.
- Gegenproben zu ausgelassenen Befunden, falschen Zählern/Basisangaben, verändertem Journalhash, falschem vollständigen Stream, blockiertem Lauf mit Finanzergebnis, vermeintlichen Autoritätsnachweisen, unbekanntem Profilhash, Quellzeilen außerhalb des Bereichs, ungültigem UTF-8/JSON, doppelten JSON-Feldern und Größen-/Tiefenlimits.
- Mobile TypeScript-Prüfung und Produktionsbuild.

Die kontrollierten Berichte im Viewer-Test sind explizit erfundene Envelope-Fixtures mit echtem Journal/Engine-Ergebnis; sie behaupten keinen Netzabruf. Die HTTPS-Gegenproben des Backends bleiben Bestandteil von PR #69/CI. Eine neue visuelle Browser- oder Handyabnahme sowie Online-Bereitstellung sind noch offen. Vercel ist für die lokale Entwicklung und diese Tests nicht erforderlich.
