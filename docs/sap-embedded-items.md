# SAP-Snapshot-Adapter v3: eingebettete Positionen und Belegprüfung

Ein GET-Abruf aus der SAP-Sandbox am 01.12.2026 lieferte `to_Item.results`
direkt im Auftragskopf. Der archivierte v1-Adapter sperrte diese Antwort mit
`EMBEDDED_ITEMS_UNSUPPORTED`. v2 liest sie ohne vorgeschaltete Eingabeprojektion.
Die Eingabe und der vollständige Quellsnapshot bleiben unverändert.

## Herkunft und Umfang

Der bisherige SAP-Adapter war nicht in `main` enthalten. Diese Änderung bringt
den Adapter und den unveränderten kompilierten Katalog aus dem gelieferten
Erstlaufpaket vom 29.11.2026 ins Repository und erweitert die Adapterversion auf
`sap-order-snapshot-v3`. v2 ergänzte eingebettete Positionen, v3 den optionalen
Belegprüfer. Sie verbindet den lokalen Adapter noch nicht mit einer
App-Seite, einer Live-API oder der persistierten Freigabekette.

Archivierter v1-Adapter: SHA-256
`c8f883dc80b72d8caa1e6f19b2f077079dfe3c46969a332269848cde2913532e`.
Die Quelldateien im ursprünglichen Paket bleiben als historische Referenz erhalten.

## Eingabevertrag

`adaptSapOrderSnapshots({ headers, items? })` liest wahlweise:

- getrennte Kopf- und Positionssammlungen im bisherigen `d.results`-Format;
- Positionen in `headers.payload.d.results[h].to_Item.results[i]`.

Eine gleichzeitig gelieferte separate Positionsquelle und eine eingebettete
Positionssammlung werden mit `MIXED_ITEM_SOURCES` gesperrt. Es gibt keine
stillschweigende Zusammenführung, Vorrangregel oder Dublettenbereinigung.
Eine `__deferred`-Navigation bleibt ohne separate Positionsantwort `deferred`;
sie ist keine leere Sammlung. Ein Objekt mit sowohl `results` als auch
`__deferred` ist widersprüchlich und wird gesperrt.

## Herkunft der Beobachtungen

Jede Zeile enthält `source`, `reference`, `sourceScope`, `path` und `fieldPaths`.
Bei eingebetteten Positionen bezeichnet `source: "headers"` den tatsächlichen
Empfangsbeleg; die Position wird trotzdem gegen den Positionskatalog geprüft.
Beispiel: `/d/results/0/to_Item/results/0/NetAmount` bleibt die Fundstelle des
Originalfeldes. `index` bezeichnet für eingebettete Zeilen den Index in der
zusammengefassten `items`-Beobachtungsliste; der JSON-Pointer bleibt unverändert.

Der eigene `SalesOrder`-Schlüssel einer Position muss zum umgebenden Kopf passen.
Eine falsch eingebettete Position wird auch dann nicht einem anderen Kopf als
Kandidat zugeordnet, wenn dessen Schlüssel zu ihrem Feldwert passt. Doppelte
Schlüssel bleiben mehrdeutig; Originalzeilen und Fundstellen bleiben erhalten.

## Vollständigkeit und Entscheidungen

`__next` und `__count` werden je eingebetteter Sammlung ausgewertet. Fehlende
oder leere Folgeseitenmarker werden nicht als Vollständigkeitsbeleg behandelt:
Schon die Anwesenheit von `__next` führt zu `partial`. Ein höherer Count als
gelieferte Zeilen ergibt ebenfalls `partial`; ungültige Counts sperren die
Sammlung. Fehler oder Paging eines Auftrags verändern nicht den Status der
Sammlung eines anderen Auftrags.

Ohne verifizierten Beleg ergibt eine leere Sammlung `none_observed`, nicht den fachlichen Fehler
„keine Positionen“. Auch ein zur Zeilenzahl passender Count erzeugt keine
bestätigte Vollständigkeit. Eingebettete Sammlungen bleiben ohne verifizierten
Beleg `unproven` und Betragsvergleiche `not_comparable`. Eine
Vollständigkeitserklärung der Kopfsammlung gilt nicht automatisch für deren
Positionen. Die bisherige ausdrückliche Vollständigkeitserklärung bei getrennten
Positionsquellen bleibt als `caller_declared_complete` erkennbar.

Das ist eine Grenze des aktuellen Adapters, keine Behauptung, OData verlange
immer einen Count. Der [Positions-Belegvertrag](sap-item-coverage-contract.md)
trennt optionalen Count, Abschluss einer Paging-Kette, bestätigtes Dienstprofil
und Datenstandbindung. Der [Implementierungsstand v3](sap-coverage-proof-implementation.md) beschreibt den
ausführbaren lokalen Prüfer und seine weiterhin offenen Live-Grenzen. Das
[Bereinigungsverfahren](sap-publication-audit.md) dokumentiert den separaten
Prüfumfang vor einer möglichen Veröffentlichung.

Das Limit von 10.000 eingebetteten Positionen gilt insgesamt über alle Köpfe.
Unbekannte Felder bleiben erhalten und werden als Kataloggrenze gemeldet.
Es werden keine Preise, Umrechnungen, Geschäftsregeln oder Fachbedeutungen
ergänzt. `semanticMapping` bleibt `UNRESOLVED`, `canonicalRecord` bleibt `null`,
`releaseAuthority` bleibt `none` und `writePolicy` bleibt `forbidden`.

## Prüfung

Die optionale [Positions-Rechenprüfung](sap-position-arithmetic-check.md)
ergänzt inzwischen den bekannten F-19-Rundungsfall und eigene Gegenproben.
Sie verändert die hier beschriebenen Katalog- und Freigabegrenzen nicht.

Im Verzeichnis `frontend/mobile-app`:

```sh
npm ci
npm run test:sap
npm run typecheck
npm run build
```

`test:sap` kompiliert den SAP-Adapter mit strenger TypeScript-Prüfung und führt
die SAP-Tests aus. Der historische v3-Lauf vor Ergänzung der Positionsprüfung
umfasste 88 SAP-Tests. Der damalige vollständige mobile Brückentestlauf nach Kompilierung wie in
`.github/workflows/ci.yml` enthält 305 bestandene Tests: 217 bestehende und 88
SAP-Tests. Hinzu kommen acht Tests des Bereinigungswerkzeugs. Typecheck und Frontend-Build bestanden lokal ebenfalls.

Die bekannten synthetischen A-Dateien reproduzieren ihre 304 Meldungen und 18
gesperrten Aufträge. Diese Meldungen sind weiterhin keine 304 Geschäftsfehler.
Der HTTP-Abruf aus der SAP-Sandbox wurde separat lokal geprüft und wird nicht
im öffentlichen Repository abgelegt. Das öffentliche minimale Beispiel wurde
ausdrücklich künstlich konstruiert. Alle Gegenproben wurden nach Kenntnis des
Formats erstellt; es handelt sich nicht um einen neuen Blindtest oder den Nachweis
einer produktiven SAP-Anbindung.
