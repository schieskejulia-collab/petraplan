# Grundbereich der SAP-Belege und Regelkandidaten

Das [versionierte Inventar](evidence/sap-scope-inventory-v1.json) führt für den
erfassten Einzelpositionsfall acht Einträge. Es ist ein historischer Belegindex,
kein genehmigter fachlicher Regelkatalog. Es ersetzt weder die bestehende
[Kandidatenprüfung](semantic-rule-candidate-review.md) noch Reader-, Review-
oder Release-Gates. Es ist nicht in die produktive Preisprüfung eingebunden.

## Was vorhanden ist

| Eintrag | Art | Stand für den erfassten Fall |
|---|---|---|
| Originalantworten und Fundstellen | Beobachtung | Für genau den gespeicherten Beleg nachgeprüft |
| Originalwerte erhalten | Technische Schutzregel | Für den verwendeten Lesercode implementiert |
| Unabhängige Einzelrundung | Rechenhypothese | Reproduziert nicht alle gelieferten Beträge; keine SAP-Geltung belegt |
| Ausgleich beim größten Betrag | Rechenhypothese | Reproduziert den Beleg; tatsächliche Anwendung unbewiesen |
| Minimum der absoluten Abweichungen | Rechenhypothese | Reproduziert den Beleg; tatsächliche Anwendung unbewiesen |
| SAP-Gruppenkonditionsregel | Dokumentierte Quellenregel | Voraussetzungen und Anwendung auf diesen Fall unbewiesen |
| Vertex-Rundungsbeschreibung | Dokumentierte Quellenregel | Anbieter, Version und Anwendung auf diesen Fall unbewiesen |
| Abschlussbefund | Schlussfolgerung | Untersuchung am Beleg beendet, tatsächliche Ursache nicht belegbar |

## Jeder Eintrag trägt einen Grundbereich

`id` und `version` identifizieren den Eintrag. `scopeRef` verweist auf einen
vollständigen Kontext: Fall-ID, Quellen-ID, konkrete Herkunft und Dienstpfad,
Sandbox-Umgebung, Workflow-Lauf, Lesercode-Commit, Metadatenhash, Belegpakethash
und Anfang/Ende des Beobachtungsfensters. Fall- und Positionsschlüssel aus den
Geschäftsdaten verbleiben im privaten Bericht; die öffentliche Fall-ID ist opak.

Zusätzlich stehen Aussage, Art, Belegstatus, tatsächliche Anwendbarkeit,
fachlicher Regelbereich, Belegverweise und fehlende Nachweise am Eintrag.
Die Herkunftsadresse bezeichnet die konfigurierte Quelle und ist keine
unabhängige Bescheinigung der Quellsystemidentität.

Die unterschiedlichen Bedeutungen von „Stand“ bleiben getrennt:

- Beobachtungszeit: wann der Leser die Antworten erhalten hat, in UTC.
- Belegstand: exakt welches gespeicherte Paket und welche Metadaten erfasst wurden.
- Lesercode: welcher Programmstand den Abruf ausgeführt hat.
- Quellsystemversion und fachlicher Gültigkeitszeitraum: hier unbekannt (`null`).
- Gemeinsamer SAP-Datenstand: weiterhin `unproven`.

Eine Abrufzeit wird nicht zum fachlichen Gültigkeitsdatum umgedeutet. Ein
SHA-256 bindet die Bytes, beweist aber keine Transaktionskonsistenz. Bei externen
Dokumentationsquellen ist keine archivierte Byteversion erfasst; ihr Link ist
kein stillschweigender Versions- oder Geltungsnachweis für diesen Auftrag.

## Prüfung der Zuordnung

`node scripts/sap-scope-inventory.mjs` prüft das Inventar und gibt nur Anzahlen
und feste Statuswerte aus. `findScopedEntry` erfordert ID, Version und den
vollständigen angefragten Kontext. Fehlt oder ändert sich ein Bindungsfeld,
folgt `SCOPE_NOT_MATCHED`. Es gibt keinen Rückfall auf ähnliche Fälle,
Platzhalter oder die neueste verfügbare Version. Ein Treffer heißt ausdrücklich
`MATCHED_CAPTURE_FOR_INVENTORY`, nicht „fachlich genehmigt“.
Auch unbekannte Versions-/Gültigkeitsangaben und die Konsistenzgrenzen müssen
vollständig mitgeführt werden; sie dürfen nicht als bekannt ausgegeben werden.

Ein passender Grundbereich macht eine Hypothese nicht zur bewiesenen Regel.
Alle Einträge behalten `automaticPriceDecisionPermitted: false`,
`releaseAuthority: none` und `writePolicy: forbidden`. Änderungen an
Grundbereich, Aussage oder Nachweisen benötigen einen neuen versionierten
Inventarstand; frühere Commit-Stände bleiben im Git-Verlauf erhalten.

Vier Gegenproben prüfen fehlende/geänderte Bindungsfelder, falsche Versionen,
versuchte Aufwertung zu einer Genehmigung und doppelte Eintragsversionen.
Der Validator ist auf die hier ausdrücklich ungeklärten Geltungsgrenzen der
Version 1 beschränkt; eine spätere Erweiterung ist gesondert zu prüfen.
