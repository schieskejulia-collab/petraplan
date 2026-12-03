# Konditionsbeobachtung für genau eine SAP-Sandbox-Position

Dieser Schritt baut auf dem metadatengebundenen Einzelauftragsabruf aus #76 auf.
Der Auftrag wird erneut gelesen; bei geänderten Metadaten oder einer anderen
Positionsanzahl als eins folgt kein Konditionsabruf. Der Positionsschlüssel wird
aus der Originalantwort übernommen, nicht aus einer früheren Antwort geraten.

Die Konditionsnavigation wird ausschließlich für Auftrag 1 und diese Position
gelesen. Jede Originalantwort bleibt mit Request, Empfangszeit, SHA-256 und
JSON-Pointern erhalten. Geprüft werden Elternschlüssel, der vierteilige
Konditionsschlüssel, Dubletten, Counts soweit vorhanden sowie Folgeseiten.
Continuation ist nur mit nicht leerem `$skiptoken` auf exakt demselben Pfad
erlaubt. Grenzen: 100 Seiten, 10.000 Zeilen und 10 MB Konditionsantworten.
Eine leere Sammlung ist eine Beobachtung, kein automatisch festgestellter Fehler.

Die Konditionsbeobachtung ist ausdrücklich nicht Teil der bisherigen signierten
Positions-Belegkette (`pricingSignatureVerified: false`). Ein beobachtetes
Terminal ist kein allgemeiner Vollständigkeitsnachweis. Ein gemeinsamer
Datenstand von Kopf, Position und späteren Konditionen ist ungeklärt.
`amountComparison: not_comparable`, `releaseAuthority: none` und
`writePolicy: forbidden` bleiben bestehen.

Es wird kein `sap-pricing-procedure-v1` behauptet. Welche Konditionen aktiv,
statistisch, netto- oder steuerwirksam sind und welche Berechnungsart,
Preisbasis, Staffel und Rundung gelten, muss gesondert belegt werden. Eine
gleiche Summe allein bestätigt keine vollständige Preisfindung.

Der vollständige neue Auftragssnapshot und sämtliche Konditionsantworten
werden ausschließlich verschlüsselt übertragen und danach privat gesichert.
Öffentlich erscheinen nur feste Statuscodes, Anzahlen und Prüfsummen. Bei
blockierten Konditionen bleiben erfolgreich empfangene Antworten im privaten
Paket erhalten. Der Lauf ändert keine SAP-Daten und erteilt keine Freigabe.

Lokale Gegenproben: Zeilenerhaltung und Pointer, fremder Elternschlüssel,
doppelter Konditionsschlüssel, fremde Folgelinkquelle, mehrere Seiten und
widersprüchliche Counts. Alle lokalen Antworten sind konstruiert.
