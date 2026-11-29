# Archivierte SAP-Prüfberichte ansehen

Die mobile App besitzt unter `/reports` eine lesende Ansicht für bereits erzeugte
lokale SAP-Adapterläufe. Einstieg: **Fälle → Prüfberichte → Prüfbericht öffnen**.
Die Ansicht verwendet die bestehende monochrome App-Oberfläche und benötigt für
den lokalen Dateiinhalt weder API-Zugang noch Anmeldung.

## Ergebnis und Grenzen

Der Benutzer wählt die JSON-Berichtsdatei, beispielsweise
`frozen-adapter-result.json` aus einem gesicherten Erstlauf. Die Datei wird nur im
Arbeitsspeicher dieser Browserseite gelesen. Kein Upload, keine Speicherung in
localStorage/IndexedDB und keine neue Prüfung, Review- oder Freigabeentscheidung
werden durch die Ansicht ausgelöst. Schließen und Neuladen entfernen den geladenen
Bericht. Ein Download erhält die Originalbytes der geöffneten Datei.

Das ist eine Anzeige archivierter Adapterausgaben. Es ist kein neuer SAP-Adapter,
keine vollständige Geschäftsregelprüfung und keine Erweiterung der bisherigen
Freigabeautorität. Kontrollauswertungen, Lösungsschlüssel und alleinige
OData-Quelldateien werden nicht als Laufberichte angenommen. Der bekannte
synthetische Datensatz wird nicht mit der App oder ihren öffentlichen Assets
veröffentlicht.

## Sichtbare Informationen

- Zahl der beobachteten Kopf- und Positionszeilen sowie der Adaptermeldungen.
  Meldungszahlen werden aus den enthaltenen Arrays abgeleitet; sie sind keine
  Zahl bestätigter Geschäftsfehler.
- Jeder Auftragskopf bleibt eine eigene Quellzeile. Doppelte Schlüssel werden
  weder entfernt noch automatisch zu einer bevorzugten Fassung zusammengeführt.
- Originalwerte und JSON-Fundstellen, einschließlich Unterscheidung zwischen
  einem fehlenden Feld, `null`, leerem String, `false`, Null und Textzahlen.
- Gleichlautende Auftragskennungen gruppieren Positionen ausschließlich für die
  Anzeige. Die Kandidatenzuordnung des Adapters wird nicht verändert oder als
  bestätigt ausgegeben. Verwaiste Positionen bleiben über **Alle Meldungen**
  erreichbar.
- Gespeicherter Ladezustand, Abdeckung und Betragsvergleich. `not_comparable`
  heißt **Nicht verglichen**; beobachtete Gleichheit wird nicht zur fachlichen
  Freigabe. Das Fehlen einer Meldung wird nicht als bestandene Gesamtprüfung
  ausgegeben.
- Sämtliche Meldungen mit Bereichs-/Codefilter und Fundstelle. Übergreifende
  Collection- und Bedeutungsbefunde sind zusätzlich separat zugänglich.
- SHA-256 der tatsächlich geladenen Datei. Eingabe-/Codeprüfsummen,
  Implementierungscommit und Zeitpunkt sind ausdrücklich Angaben des Berichts.
  Die Anzeige prüft keine Signatur, externen Beleg, unabhängige Herkunft oder
  unabhängigen Zeitstempel.

## Unterstützter Datei-Vertrag

`bridge-archived-report.ts` akzeptiert den strukturierten Bericht eines
`sap-order-snapshot-v1`-Laufs mit `runId`, `completedAt`, `runType`, dokumentiertem
Implementierungscommit, Code-/Eingabeprüfsummen und `result`. In `result` müssen
Quellsnapshots mit OData-Collections, Zeilenbeobachtungen, Auftragsbeobachtungen
und Meldungen vorhanden sein. Der Umfang ist auf 2 MiB pro Datei begrenzt.

Der Parser prüft Typen, Grenzen, Zeilenindizes, JSON-Pointer, Bezug beobachteter
Zeilen auf die enthaltenen Originaldaten, Kandidatenreferenzen und vorhandene
Summenzähler. JSON-Objektreihenfolge ist keine Inhaltsabweichung. Nicht als Zeile
adaptierte ungültige Originaleinträge dürfen ihre eigenen Meldungen behalten.
JSON-Pointer greifen ausschließlich auf eigene Eigenschaften zu.

Dieser bewusst begrenzte erste Vertrag erwartet einen Quellsnapshot mit
Collection-Arrays und die konservativen Konstanten des gespeicherten Moduls:
`canonicalRecord: null`, `semanticMapping: UNRESOLVED`,
`sourceIdentityVerified: false`, `releaseAuthority: none`,
`writePolicy: forbidden`. Frühabbrüche ohne diesen Snapshot und zukünftige
Adapterversionen brauchen einen eigenen Anzeigevertrag. Sie werden nicht
stillschweigend als kompatibel behandelt.

## Prüfung

- `npm run typecheck` und `npm run build` in `frontend/mobile-app`.
- CI kompiliert das Anzeigemodul zusätzlich in `.bridge-test-build` und führt
  `tests/bridge-archived-report.test.mjs` mit den bestehenden mobilen Tests aus.
- Zehn neue Node-Prüfungen decken die Abgrenzung von Kontrollauswertung und
  Lösungsschlüssel, widersprüchliche Quellen/Zähler/Referenzen, JSON-Pointer,
  den Erhalt doppelter Köpfe und unterschiedlicher Originalwerttypen sowie die
  fehlende Freigabeautorität ab.
- Die neuen Prüfungen verwenden kleine erfundene Anzeige-Envelope-Daten,
  keinen nachträglich als unbekannt bezeichneten Fremddatensatz.

Ein lokaler Browserlauf mit dem separat gespeicherten echten Archivbericht ist
zusätzlich zu dokumentieren. Ein lokaler Build und lokale Tests belegen keine
gehostete Bereitstellung, keinen Login und keine produktive Gesamtabnahme.
