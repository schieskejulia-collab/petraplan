# SAP-Belegprüfer v3: implementierter Umfang

Der ergänzende [Sandbox-Lesetransport](sap-sandbox-read-transport.md) beschreibt
die spätere APIKey-Übergabe, Metadatenbeobachtung und weiterhin offene
Live-Einrichtung. Er verleiht diesem Prüfer keine zusätzliche Freigabeautorität.

Stand: 01.12.2026. Der lokale Leser und Prüfer sind implementiert und an
`adaptSapOrderSnapshots` angeschlossen. Es ist kein akzeptiertes SAP-Live-Profil
und kein produktiver Leserschlüssel vorinstalliert. Die positiven Testprofile
und Antworten sind ausdrücklich konstruiert. Diese Änderung macht aus einem
Browserdownload keinen verifizierten Live-Beleg.

## Vertrauensgrenze

`createSapEvidenceReader` wird ausschließlich mit serverseitig kontrolliertem
Dienstprofil, privatem Ed25519-Schlüssel und privilegiertem Transport eingerichtet.
Der Transport darf Zugangsdaten außerhalb der Belege verwenden; der Standard-
Transport liefert keine SAP-Zugangsdaten mit. Credentials werden nicht in die
Belege übernommen. Es gibt keine automatische Registrierung hochgeladener Keys
oder Profile und keine fest eingebauten Produktionsschlüssel.

`verifySapCoverageEvidence` erhält akzeptierte öffentliche Leserschlüssel,
erlaubte Profile je Schlüssel und Dienstprofile aus einer getrennten, vertrauens-
würdigen Konfiguration. Diese Konfiguration darf nicht aus dem Upload stammen.
Ein Profil bindet unter anderem Zielquelle, Dienstpfad, Quellumfang,
kompilierten Metadatenkatalog, dokumentierten Vertrag, Zeit-/Seitenlimits und
eine explizite Konsistenzregel. Ein Hash oder ein frei ausgefülltes Vertragsfeld
ersetzt die fachliche Prüfung dieses konfigurierten Dienstprofils nicht.

Die Signatur authentifiziert die Aussage des eingerichteten Lesers. Sie ist
weder eine SAP-Signatur noch ein unabhängiger Zeitstempel oder ein allgemeiner
Nachweis, dass der Leser oder seine Konfiguration fehlerfrei sind. Entsprechend
bleibt die allgemeine `sourceIdentityVerified`-Aussage des Adapters `false`.

## Erfassung und Verifikation

Erfasst werden GET-Request, Antwortadresse, HTTP-Status, Content-Type,
Empfangszeit, JSON-Body, SHA-256 und gegebenenfalls der ausdrücklich konfigurierte
Snapshot-Header. Der Standardtransport verbietet Redirects. Bodies werden als
verlustfrei dekodierbare UTF-8-HTTP-Repräsentation gebunden; komprimierte
Netzwerkpakete werden nicht protokolliert. Rohantworten und Belege sind potentiell
vertraulich und gehören nicht als Live-Fixtures in das öffentliche Repository.

Der Prüfer kontrolliert Signatur, Schlüsselberechtigung, Profilbindung,
Antwort-Hashes, Ablaufzeiten, exakten Auftrag, Request-/Antwortpfade,
Paging-Kette, Counts soweit vorhanden und eindeutige Positionsschlüssel.
Anschließend rekonstruiert er den zulässigen Batch und vergleicht ihn mit dem
übergebenen Batch. Änderungen an Feldern, Belegen, Herkunft oder Quellumfang
brechen diese Bindung. Ein gültiger Beleg für einen anderen Batch wird nicht
übernommen.

## Unterstützte Abrufe

1. **Expansion:** Eine exakt nach Auftrag gefilterte Kopfsammlung mit
   `to_Item.results`, ohne eingebettete Folgeseite. Für eine solche Folgeseite
   ist ein neuer, ausdrücklicher separater Abruf erforderlich. Es wird keine
   frühere Expansion stillschweigend ersetzt.
2. **Getrennte Antworten:** Einzelner Kopf und seine `to_Item`-Navigation;
   sämtliche vom Dienst gelieferten Positions-Folgeseiten werden gelesen.
   Unterstützt ist hier ausschließlich `$skiptoken` auf demselben Navigationspfad.
   Andere Paging-Dialekte, wechselnde Pfade, zusätzliche Filter oder Limits in
   einer Fortsetzung werden gesperrt und benötigen eine eigene Erweiterung.

Der erste Positionsrequest besitzt keine clientseitige `$top`-/`$skip`-Kürzung.
Ungültige/leere Next-Links, Schleifen, Fehler, unerlaubte Ziele und überschrittene
Limits erzeugen keinen erfolgreich signierten Abschluss. Der Leser hat ein
Gesamtlimit von 20 MB Text, höchstens 10 MB je Body, maximal 100 Positionsseiten
und 10.000 Positionen. Redirects werden nicht zur Übertragung von Zugangsdaten
auf andere Ziele verwendet.

Fehlender Count ist zulässig; widersprüchliche vorhandene Counts sind es nicht.
Doppelte Positionen werden nicht bereinigt, um einen Count passend zu machen.

## Abrufabschluss und Datenstand

Mit unbekannter Konsistenz kann eine vollständig gebundene Kette nur
`retrieval_closed` ergeben. Der abschließende Betragsvergleich bleibt
`not_comparable` und `SNAPSHOT_CONSISTENCY_UNPROVEN` wird gemeldet.

`verified_complete` setzt zusätzlich eine serverseitig konfigurierte und
außerhalb des Uploads begründete Konsistenzregel voraus: dokumentierte atomare
Expansion in einer Antwort oder ein dokumentierter gemeinsamer Snapshot-Header
über Kopf und alle Positionsseiten. Unterschiedliche oder fehlende Tokens
ergeben keinen gemeinsamen Datenstand. Es wird keine generische SAP-Garantie
oder ein globaler Snapshot aus einem Kopf-ETag abgeleitet.

Erst bei ausreichendem Beleg und gültigen Feldern/Währungen kann der Adapter
`observed_equal` oder `observed_different` feststellen. Eine Differenz benötigt
weiterhin eine Geschäftsregel zur Bewertung. Es entstehen keine kanonischen
Datensätze oder Freigaben; `semanticMapping=UNRESOLVED`, `releaseAuthority=none`
und `writePolicy=forbidden` bleiben bestehen.

Die historische Option `caller_declared_complete` ist weiterhin eine deutlich
bezeichnete Aufrufererklärung für getrennte Listen. Sie wird nicht als
verifizierter Beleg umetikettiert. Ihre bisherigen beobachtenden Vergleiche
erteilen ebenfalls keine Freigabe.

## Herkunft und Neustart

Bei paginierten Quellen behält jede Position die Referenz ihrer tatsächlichen
Antwort und ihren ursprünglichen JSON-Pointer. Eine Kopfantwort als einzelnes
`d`-Objekt behält Fundstellen unter `/d`, auch wenn der Adapter eine abgeleitete
Kopfsammlung erhält. Die Rohantworten bleiben im Quellsnapshot erhalten.

Der signierte Envelope ist serialisierbar. Ein neuer Prozess kann ihn mit den
akzeptierten Schlüsseln und Profilen innerhalb seiner Gültigkeit erneut prüfen.
Nur das daraus erzeugte Laufzeit-Handle ist kurzlebig und nicht über JSON
fälschbar. Bei Verwendung werden Ablauf, Batchbindung und Widerruf von Schlüssel
oder Profil erneut geprüft. Persistiert werden müssen die Belege und die
kontrollierte Vertrauenskonfiguration, nicht das Handle.

Die Prozessneustart-Gegenprobe startet einen echten neuen Node-Prozess mit
serialisierten konstruierten Belegen und öffentlichem Testschlüssel. Das ist
kein Test einer produktiv eingerichteten Datenbank, Schlüsselverwaltung oder
Disaster-Recovery-Kette. Eine automatische Datenbankablage und eine App-/API-
Route werden durch diese Änderung nicht eingerichtet.

## Verwendung im vertrauenswürdigen Aufrufer

```ts
const read = createSapEvidenceReader(approvedProfile, readerKeyId, privateKey, transport);
const { batch, evidence } = await read(order, "separate");
// Store batch and signed evidence privately if persistence is needed.
const checked = await verifySapCoverageEvidence(batch, evidence, serverOwnedTrust);
if (checked.status !== "verified") throw new Error(checked.reason);
const observations = adaptSapOrderSnapshots(batch, { coverage: checked.proof });
```

`approvedProfile`, Schlüssel und `serverOwnedTrust` sind hier bewusst keine
Uploadparameter und keine mitgelieferten Produktivdefaults. Ein abgelehnter
Verifikationslauf darf nicht durch selbst erzeugte Bestätigungsflags ersetzt werden.

## Abnahme und verbleibende Grenze

Die Tests erfassen unter anderem Manipulation, falschen Auftrag, abgelaufene
Belege, unbekannte/entzogene Schlüssel und Profile, Seitenlücken/-limits,
unpassende Counts, fremde Folgelinks, doppelte Schlüssel, Snapshotwechsel,
rekonstruierte Herkunft und erneute Verifikation nach Prozessneustart.

Für eine Live-Abnahme fehlen weiterhin ein für die konkrete Quelle bestätigtes
Dienstprofil, die Einrichtung des vertrauenswürdigen Transportes/Leserschlüssels
und ein Abruf, der dessen Anforderungen erfüllt. Ein HTTP-200-Browserbeispiel
allein schließt diese Lücke nicht. Die konkrete private Live-Beobachtung wird
getrennt vom öffentlichen Code protokolliert.
