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

## Beobachteter Live-Lauf vom 4. Dezember 2026

[Lauf 47230840592](https://github.com/schieskejulia-collab/petraplan/actions/runs/47230840592)
war erfolgreich: ein Kopf, eine Position, elf Konditionszeilen auf einer Seite.
Drei Zeilen tragen das statistische Flag, acht nicht. Eltern- und eindeutige
Konditionsschlüssel wurden geprüft; kein Folgelink wurde geliefert.
Dies ist eine terminale Beobachtung innerhalb des konfigurierten Umfangs.

Das authentifiziert entschlüsselte Paket passt zum Hash im Workflow-Log.
Originalantworten, Zeilen und alle 517 Feldpointer wurden privat nachgeprüft.
Ein Replay aus den erfassten Antworten ergibt dieselben Zeilen und Fundstellen.
Die eingebettete Auftrags-Lesersignatur wurde gegen den im Log verankerten
Schlüsselfingerabdruck geprüft; sie deckt die späteren Konditionen nicht ab.
Der lauflokale Schlüssel ersetzt keine SAP-Quellensignatur oder unabhängige
Abnahme. Eine historische Signaturprüfung verlängert keine Laufzeitfreigabe.

Die private Dezimaldiagnostik zeigt, weshalb weder ungefiltertes Addieren noch
eine passende Teilsumme einen Preis bestätigen. Eine Prozent-/Rundungshypothese
bleibt wegen fehlender konkreter Regel ungeklärt; es folgt keine Korrektur.
Die Werte und vollständigen Fundstellen stehen ausschließlich im privaten
Ergebnisbericht. Öffentlich dokumentiert der
[Laufnachweis](evidence/sap-one-position-pricing-2026-12-04.json) nur Codes,
Anzahlen und Prüfsummen.

SAP beschreibt das statistische Flag als wertneutral und weist darauf hin,
dass diese API keine persistierten Zwischensummenzeilen liefert:
[Positionspreiselement, Sales Order A2X OData V2](https://help.sap.com/docs/SAP_S4HANA_ON-PREMISE/19d48293097f4a2589433856b034dfa5/e0dd44581efca007e10000000a441470.html?locale=de-DE).
Diese allgemeine Dokumentation belegt nicht das konkrete Sandbox-Kalkulationsschema.

Die [PetraPlan-CI 47230873933](https://github.com/schieskejulia-collab/petraplan/actions/runs/47230873933)
bestand für API und Mobile, einschließlich 28 Node-Transport-/CLI-/Konditionstests.
`amountComparison: not_comparable`, `pricingSignatureVerified: false` und alle
Freigabegrenzen bleiben bestehen. Nächster fachlicher Nachweis ist die konkrete
Konditions- und Rundungsregel für diese Position; kein Merge oder Deployment.
