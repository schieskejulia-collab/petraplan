# Übertragungs- und Verarbeitungsnachweise

## Umfang und Grenze

Der profilgebundene CLI-Prüflauf protokolliert jetzt den tatsächlich ausgeführten
Weg von lokalen Eingabedateien bis zur Auftragsauswertung. Ein wiederverwendbares
Node-Modul kann auch Byte-Streams eines künftigen API-Readers beobachten. Ein
ERP-Connector oder eine vollständige Live-Pagination entsteht dadurch noch nicht.
Die vorhandene App-Ansicht und die Freigabewege werden nicht geändert.

Die CLI erzeugt zusätzlich zum neuen Prüfbericht eine separate Datei:

    node scripts/profiled-order-review.mjs --headers heads.json --items items.json --scope scope.json --output review.json

Das schreibt review.json, review.json.transfer.json und inzwischen zusätzlich
review.json.checkpoints.ndjson. Die während des lokalen Laufs geschriebenen
Speicherpunkte und deren Grenzen beschreibt [Lokale Wiederherstellung](transfer-checkpoint-recovery.md).
Der optionale Parameter
--trace-output legt einen anderen Pfad für den separaten Nachweis fest. Beide
Ausgaben verwenden exklusive Dateierstellung. Die Trace-Datei wird vor dem Lesen
reserviert, damit auch fehlende Dateien, beschädigtes UTF-8, JSON-Fehler oder
abweichende Archivhashes einen Nachweis hinterlassen können. Ein ungültiger
Aufruf oder eine nicht reservierbare Trace-Datei bricht davor ab.

## Was tatsächlich gemessen wird

transfer-journal-v1 bindet eine Vorgangs-ID, eine benannte Quelle, den Umfang,
geplante Ressourcen und einzelne Empfangsversuche. Ressourcenkennungen sind
begrenzt und enthalten keine URLs, Dateiinhalte, Zugangsdaten oder Header.
Die CLI verwendet archive oder headers/items/retrieval.

Jeder Versuch enthält Beginn/Ende nach der lokalen UTC-Uhr und eine Dauer nach
der monotonen Prozessuhr. Empfang, Verarbeitung und die zusätzliche Stufe
order_validation haben getrennte Ergebnisse und Zeiten. Die Empfangsdauer misst
den gesamten Stream-Reader einschließlich Öffnen und Warten; sie ist keine
isolierte Netzlaufzeit und keine Aufschlüsselung nach DNS/TLS/Serverrechenzeit.

Empfang protokolliert beobachtete und zurückbehaltene Bytes, SHA-256 und das Ende
des Streams. Ein abgebrochener Versuch enthält einen Hash nur für den behaltenen
Präfix. Beim Größenlimit können mehr Bytes beobachtet als gespeichert/gehasht
worden sein; diese Zahlen und hashScope bleiben getrennt. Standard: 2 MiB,
30 Sekunden pro Empfang; konfigurierbar bis 16 MiB und 300 Sekunden.

Ein Reader erhält ein AbortSignal. Die Beobachtung endet auch, wenn der Reader
es ignoriert; dessen zugrunde liegende Operation kann dann weiterlaufen. Ein
künftiger Connector muss Cancellation selbst korrekt unterstützen. Ein Timeout
beweist keinen Datenverlust. Eine HTTP-503-Beobachtung beweist keine Ursache
hinter dem Status. rootCause bleibt unknown; rohe Fehlermeldungen werden nicht
gespeichert.

## Erwartet, empfangen und verarbeitet

Eine geplante Ressource kann deklarierte Bytezahl, SHA-256 und Datensatzanzahl
mit einer Referenz enthalten. Das Modul prüft die Form dieser Angaben und
vergleicht sie mit Beobachtungen. Die Referenz ist eine Aufruferdeklaration,
keine authentifizierte Senderbestätigung. Fehlende Vergleichswerte bleiben
not_available; ein selbst berechneter Hash beweist allein keine unveränderte
Übertragung vom ursprünglichen ERP.

Eine Byte-/Hashabweichung verhindert die Verarbeitung. Ein reguläres Streamende
bedeutet nur: dieser Reader ist zu Ende. Es beweist keine vollständige
ERP-Collection, keine Snapshot-Konsistenz und keine fachliche Richtigkeit.

Verarbeitung ist separat. Die CLI bestätigt damit strikte UTF-8-Dekodierung und
JSON-Einlesen. Datensatzanzahl wird bei d.results als Zeilenzahl einschließlich
Dubletten ermittelt. Eine erwartete, aber nicht ermittelte Anzahl bleibt
unbestätigt. Abweichende ermittelte Anzahl erzeugt einen Verarbeitungsfehler.
Die Auftragsregeln werden anschließend in order_validation ausgeführt. Ein
vollendeter Prüflauf kann fachliche Fehler finden; completed bedeutet niemals
fehlerfreie Geschäftsunterlagen. Vertragsprobleme markieren diese Stufe restricted.

Mehrere Versuche für dieselbe logische Ressource bleiben erhalten. Identische
Bytefolgen werden als duplicate markiert und nur einmal als angenommene
Ressource gezählt. Andere Bytes unter derselben Ressourcenkennung sind ein
Konflikt, auch wenn der erste Versuch bereits verarbeitet war. Historische
Verarbeitung wird nicht gelöscht; der Gesamtzustand sperrt die positive Aussage.
Datensätze innerhalb einer Datei werden niemals dedupliziert. Andere Ressourcen-
IDs zählen getrennt, auch wenn ihr Inhalt gleich ist. Der Reader muss eine
Ressourcenkennung an einen stabilen Umfang und Snapshot binden.

Pro Ressource sind 20 Empfangsversuche unterstützt. Automatische Netzwerk-Retries,
Verarbeitungs-Retries und neue Quellzustände sind kein Teil dieses Moduls.
Bei einer Änderung des gewollten Snapshots ist ein neuer Vorgang erforderlich.

## Frühere ERP-Abrufe bleiben frühere ERP-Abrufe

declaredUpstream bindet die gelieferten Collection-Hashes und zeigt gemeldete
Gesamtzahl, gelieferte Zeilen, rechnerische Lücke, Fortsetzungsmarker und die
vorhandene bedingte Abdeckungsentscheidung. Die Requests und HTTP-Status stammen
aus dem mitgelieferten Abrufprotokoll. Zeiten bleiben null/not_observed, auch
wenn die lokale Wiederholung gerade gemessen wurde.

Beispiel: 36 gemeldet, 31 geliefert, HTTP 503 auf dem Folgeabruf. Der Bericht
zeigt eine gemeldete Lücke von fünf Zeilen. Er behauptet weder, diese Daten
seien dauerhaft verloren, noch, er kenne ihre Aufträge oder die technische
Ursache. Keine aktuellen Dateizeiten ersetzen historische Netzwerkzeiten.

## Ausgabe und Beweisgrenzen

Der Prüfbericht enthält executionTrace mit SHA-256. Der separate Nachweis
enthält dieselbe Messung sowie die gesonderte Dateischreibbestätigung für den
Prüfbericht einschließlich Dauer und SHA-256. Ein aufgelöstes Dateischreiben ist
keine fsync-/Backup-/dauerhafte Speicherbestätigung. Ein Berichtschreibfehler
ändert nicht nachträglich einen bereits ausgeführten Prüfschritt.

Die finale Trace-Datei kann ihre eigene dauerhafte Speicherung nicht bestätigen. Bei
Prozessabbruch kann eine reservierte Datei leer oder unvollständig sein. Dieses
erste Modul ist kein absturzfestes Audit-Log. Es hat keinen unabhängigen
Zeitstempel, keine Signatur, keine Quellenauthentifizierung, keine Schreib- oder
Freigabeautorität. Eine Hashprüfung braucht eine separat vertrauenswürdig
aufbewahrte Referenz, um nachträgliches Umschreiben zu erkennen.

Der lokale CLI-Weg besitzt jetzt zusätzlich ein getrenntes, während des Laufs
geschriebenes Checkpoint-Log. Es erlaubt das lesende Wiederherstellen eines
vollständigen protokollierten Stands. Es hebt die Grenzen zu physischem
Stromausfall, Manipulationsschutz und automatischer Fortsetzung nicht auf.

Auch auf Fehlerpfaden bleiben Eingaben und vorhandene Ausgaben unverändert.
Ein Dateifehler/Einlesefehler ergibt Exitcode 1, Vertragsprobleme im erzeugten
Prüfbericht Exitcode 2. Fehler vor oder beim Schreiben des Nachweises können
nur auf stderr gemeldet werden; ein vollständig gespeicherter Nachweis wird
in diesem Fall nicht behauptet.

## Prüfung

Node-Tests benutzen echte Byte-Streams, Node-crypto, temporäre Dateien und CLI-
Unterprozesse. Sie decken Präfixabbruch, Timeout und verspätete Antworten,
Größenlimit, Hash-/Byte-/Zeilenabweichungen, identische und widersprüchliche
Wiederholungen, getrennte Verarbeitungsfehler, unbekannte frühere Abrufzeiten,
gesperrte Überschreibungen und TypeScript-Verbraucher ab. Die ursprünglichen
Auftragstests laufen unverändert weiter. A/B und echte Kundenquellen werden
nicht als öffentliche Testdaten hinzugefügt.

## Verbundener HTTPS-Testweg

Der separate [kontrollierte Auftrags-Testweg](controlled-order-read.md) nutzt
dieses Journal nun für tatsächlich beobachtete HTTPS-Antwortseiten und bindet
sie an die Auftragsauswertung. Der lokale Dateiweg bleibt separat verfügbar.
Die Grenzen dieses Journals zu unabhängigen Zeitstempeln, Aufbewahrung und
Quellenauthentifizierung werden dadurch nicht aufgehoben.
