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

## Abschluss der Untersuchung am vorhandenen Snapshot

Die Untersuchung der vorliegenden Konditionsantwort ist abgeschlossen;
die tatsächliche Rundungsursache bleibt **nicht belegbar**. Dies schließt
keinen fachlichen Fall frei und setzt keine technische Freigabegrenze herab.
Ein Fehler in SAP wurde ebenso wenig bewiesen wie die konkrete Preisfindung.

Die privaten Originalwerte lassen sich mit zwei ausdrücklich hypothetischen
Modellen reproduzieren: Ausgleich beim größten absoluten Einzelbetrag sowie
Ausgleich mit minimaler Summe absoluter Einzelabweichungen. Beide treffen
hier dieselbe Zeile. Eine konstruierte Gegenprobe ergibt jedoch verschiedene
Verteilungen. Die Übereinstimmung identifiziert deshalb weder Algorithmus
noch Steueranbieter. Das zweite Modell ist eine eigene mathematische
Hypothese, keine zertifizierte SAP-/Vertex-Nachimplementierung.

Mit exakter Dezimalrechnung wurden die Gesamt- und Einzelrundung, alle sechs
Ein-Cent-Zuweisungen und die unterscheidende Gegenprobe geprüft. Die
Originalantwort-Hashes blieben unverändert. Beträge und vollständige
Kandidaten stehen ausschließlich im privaten Abschlussbefund.

Die [SAP-Sandbox-Dokumentation](https://help.sap.com/docs/business-accelerator-hub/sap-business-accelerator-hub/trying-out-apis-in-sandbox-environment)
bezeichnet die Umgebung als API-Testumgebung mit Testdaten. Daraus folgt
weder ein bestimmter aktiver Steueranbieter noch der Nachweis, dass diese
konkrete Antwort ein statischer Mock sei. Ein erfolgreicher GET belegt
keine Ausführung eines Steuerlaufs zum Abrufzeitpunkt.

Die [allgemeine SAP-US-Steuerdokumentation](https://help.sap.com/docs/SAP_S4HANA_CLOUD/fd8427fa19d140c7b66d8457a70473a1/b5c65b6105574dda86ac20e226b2e8a3.html?locale=en-US)
beschreibt die Formelbindungen für externe Steuerberechnung. Die tatsächliche
Bindung dieses Auftrags ist nicht enthalten. Der
[Gruppenkonditions-Beitrag](https://community.sap.com/t5/enterprise-resource-planning-blog-posts-by-sap/common-issues-in-rounding-in-pricing-and-group-condition-rounding-issues/ba-p/12844414)
belegt einen Kopf-/Positionsausgleich mit Voraussetzungen, keine nachgewiesene
Ausgleichsgruppe zwischen den verschiedenen XR-Konditionsarten dieser Position.
[Vertex](https://developer.vertexinc.com/vertex-marketplaces/docs/calculation-api-fields)
beschreibt Rundungsebenen und einen Vergleich von Jurisdiktionsabweichungen;
das identifiziert weder unseren Anbieter noch die vollständige Implementierung.

Abschluss: keine automatische Betragskorrektur, keine pauschale Cent-Toleranz,
keine aktivierte Rundungsregel und keine Preisfreigabe. Die Untersuchung
wird erst bei neuen, an diesen Fall gebundenen Belegen wieder geöffnet:
Kalkulationsschema/Formelbindung, Steueranbieter und Version,
Rundungseinstellungen sowie Steuerrequest/-response oder Berechnungsprotokoll.
Gemeinsamer Datenstand und signierte Konditions-Coverage bleiben ungeklärt.

Der [öffentliche Abschlussnachweis](evidence/sap-xr1-investigation-conclusion-2026-12-04.json)
enthält ausschließlich den Geltungsbereich, feste Befundcodes und Prüfsummen.

## Mitgeführter Grundbereich

Das [Grundbereich-Inventar](sap-scope-inventory.md) ordnet Beobachtung,
technische Schutzregel, dokumentierte Quellenregeln, Rechenhypothesen und
Abschlussbefund einzeln zu. Jeder Eintrag ist versioniert und über `scopeRef`
an genau Fall, Quelle und erfassten Stand gebunden. Beobachtungszeit,
Metadaten-/Paketstand, Lesercode und unbekannte fachliche Gültigkeit bleiben
getrennt. Ein passender Inventareintrag aktiviert keine Preisregel.
