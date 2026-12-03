# SAP-Sandbox: begrenzter authentifizierter Lesetransport

Stand: 03.12.2026. Dieser Schritt ergänzt den vorhandenen Belegleser um den
fehlenden Node-Transport für den persönlichen Sandbox-Schlüssel. Es wurde kein
Schlüssel erzeugt, hinterlegt oder aus einem anderen Projekt übernommen.
Der gezielte unauthentifizierte GET auf `$metadata` lieferte HTTP 401. Das ist
ein Zugangs-Befund, kein Nachweis über Metadaten oder Geschäftsdaten.

## Umfang

`scripts/sap-sandbox-transport.mjs` wird ausschließlich im vertrauenswürdigen
Node-Aufrufer verwendet. Es ist kein Mobile-/Browsermodul und keine App-Route.
Der Schlüssel wird vom Aufrufer übergeben und nur als `APIKey`-Request-Header
verwendet. Er gehört nicht in URL, Quellcode, Chat, Belege oder Logs.
Der Transport speichert keine Request-Header und protokolliert nichts.
Fehler sind feste Codes ohne Upstream-Fehlermeldungen oder Antworttext.
Rohantworten können trotzdem sensible Geschäftsinformationen enthalten und
müssen außerhalb des öffentlichen Repositorys aufbewahrt werden.

Die Quelle ist fest auf `sandbox.api.sap.com` und den Dienst
`/s4hanacloud/sap/opu/odata/sap/API_SALES_ORDER_SRV` begrenzt. Der Aufrufer legt
genau einen Auftrag fest. Erlaubt sind ausschließlich GET-Anfragen auf:

| Pfad | Begrenzung |
| --- | --- |
| `$metadata` | Exakter Dienst, ohne Query |
| `A_SalesOrder('ID')` | Exakt der festgelegte Auftrag |
| `A_SalesOrder('ID')/to_Item` | Vollständige Navigation ohne clientseitige Kürzung |
| `A_SalesOrder` | Nur exakter Auftragsfilter plus `$expand=to_Item`, entsprechend dem bestehenden Leser |
| `A_SalesOrderItem(SalesOrder='ID',SalesOrderItem='POSITION')/to_PricingElement` | Exakt derselbe Auftrag, numerischer Positionsschlüssel mit höchstens sechs Stellen |

Auf den beiden Navigationspfaden wird allein ein nicht leerer, vom Dienst
gelieferter `$skiptoken` als Query zugelassen. Es gibt keine automatische
Fortsetzung im Transport; der bestehende Belegleser kontrolliert Seitenanzahl,
Schleifen, Schlüssel, Counts und Abschluss für seine Positionssammlung.
Zusätzliche Filter, `$top`, `$skip`, breite Sammlungen, andere Aufträge und
andere Ziele werden vor dem Netzwerkaufruf zurückgewiesen. Redirects sind
verboten; Antwortadresse, Status und Content-Type werden geprüft.

Grenzen je Aufruf: 15 Sekunden, zehn Millionen Body-Bytes, verlustfreie
UTF-8-Dekodierung einschließlich BOM. Der bestehende Leser begrenzt zusätzlich
die gesamte Positions-Belegkette. Der Transport akzeptiert keine Auswahl von
Credential-Headern als vermeintlichen Snapshot-Nachweis.

## Einbindung

Nach strikter Kompilierung des SAP-Adapters gemäß `npm run test:sap` kann ein
vertrauenswürdiger Node-Aufrufer den Transport so verwenden (Importpfade sind
an den Speicherort des Aufrufers anzupassen):

```js
const transport = createSapSandboxTransport({
  apiKey: process.env.SAP_SANDBOX_API_KEY,
  order: selectedOrder,
});
const metadataObservation = await captureSapSandboxMetadata(transport);
// Beobachtung privat sichern und Metadaten fachlich prüfen.
// Dies registriert oder genehmigt noch kein Dienstprofil.

const read = createSapEvidenceReader(
  approvedProfile, readerKeyId, readerPrivateKey, transport,
);
const capture = await read(selectedOrder, 'separate');
const verified = await verifySapCoverageEvidence(
  capture.batch, capture.evidence, serverOwnedTrust,
);
```

`SAP_SANDBOX_API_KEY` ist eine serverseitige Umgebungsvariable, keine
`VITE_`-Variable. Die sichere Bereitstellung sowie der getrennte
Ed25519-Leserschlüssel und die akzeptierte Vertrauenskonfiguration sind nicht
automatisch eingerichtet. Ein neuer Schlüssel oder selbst erzeugtes Profil
wird nicht stillschweigend als vertrauenswürdig registriert.

`captureSapSandboxMetadata` bindet den unveränderten Antworttext an SHA-256,
Request, Response, Status und Empfangszeit. Die Beobachtung ist weder signiert
noch ein Parser oder Annahmeverfahren für EDMX. Sie bleibt ausdrücklich
`profileApproval: unproven`, `consistency: unproven`, `releaseAuthority: none`.
Ein Hashvergleich allein beweist weder kompatible Navigation noch fachliche
Bedeutung, Dienstkonformität oder zeitliche Konsistenz.

## Konditionen: vorbereiteter Pfad, noch kein Preisverfahren

Die Freigabe des eng begrenzten Konditionspfads im Transport bedeutet nur,
dass ein bestätigter Aufrufer dort einen GET senden kann. Sie belegt nicht,
dass dieser konkrete Sandbox-Dienst den Pfad unterstützt oder alle Konditionen
liefert. Vor dem ersten Konditionsabruf müssen dessen Entity-Typ, Schlüssel und
Navigation anhand der tatsächlich empfangenen Metadaten geprüft werden.

Der bestehende Belegleser rekonstruiert und signiert derzeit nur Kopf und
Positionen, keine Konditionssammlungen. Es gibt weder eine automatische
Konditionsabfrage noch einen Konditions-Abschlussbeleg oder eine
`sap-pricing-procedure-v1`-Implementierung. Für diese Erweiterung sind eigene
Herkunfts-, Paging-, Schlüssel- und Datenstandbelege erforderlich.

Die SAP-Dokumentation erklärt außerdem, dass die V2-Positions-Konditions-API
Konditionen mit Konditionsarten liefert, keine persistierten Zwischensummenzeilen.
Aus einer Liste gelieferter Beträge darf daher nicht ungeprüft eine vollständige
unabhängige Preisfindung abgeleitet werden. Der konkrete Dienst und seine
Version bleiben maßgeblich.

## Prüfungen und nächster belegbarer Schritt

```sh
node --test scripts/tests/sap-sandbox-transport.test.mjs
cd frontend/mobile-app
npm run test:sap
```

Die Transporttests verwenden ausschließlich erfundene Schlüssel und injizierte
Fetch-Antworten. Die zusätzliche Integrationsgegenprobe durchläuft authentifizierten
Transport, Seitenfortsetzung, signierten Belegleser, Verifikation und Adapter
mit konstruierten Antworten. Trotz geschlossener Kette bleibt bei ungeklärtem
Datenstand `retrieval_closed`, der Betragsvergleich `not_comparable` und die
Schreibberechtigung `forbidden`. Das ist keine neue Live-Abnahme.

Lokal bestanden: 15 Transporttests und die zusätzliche Integrationsgegenprobe;
der vollständige mobile Brückentestlauf auf dieser separaten Basis umfasst
306 bestandene Tests. `test:sap` umfasst hier 89 bestandene Tests. Der Branch
basiert auf `main` nach PR #73; die 33 Positionsprüfungen aus dem eigenständigen
PR #74 sind deshalb nicht Teil dieser Zählung und wurden nicht entfernt.

Als Nächstes: persönlichen Sandbox-Schlüssel sicher im Node-Aufrufer
bereitstellen, Metadaten empfangen und prüfen, ein bestätigtes Dienstprofil
und den Leserschlüssel getrennt einrichten, genau einen Auftrag lesen.
Erst danach den tatsächlich belegbaren Konditionsfall auswählen.

## GitHub-Secret und erster Metadaten-Prüflauf

Der persönliche Schlüssel wird als Repository-Secret `SAP_SANDBOX_API_KEY`
bereitgestellt. Der Workflow `SAP Sandbox Metadata Preflight` liest dieses
Secret ausschließlich im betreffenden Node-Schritt. Er läuft bei Änderungen
der drei Metadaten-Prüfdateien auf `feat/sap-sandbox-read-transport`; später
kann er nach Registrierung im Standardbranch auch manuell gestartet werden.
Es gibt keinen `pull_request_target`-Trigger und keine Übergabe des Secrets
an die Testläufe, den XML-Parser oder fremde Aktionen.

Dieser Vorabtest sendet exakt einen GET auf `$metadata`. Er lädt keine
Auftrags-, Positions- oder Konditionsdaten und erzeugt keine Freigabe.
Der öffentliche Bericht enthält SHA-256, HTTP-Status, Empfangszeit und eine
feste Auswahl bekannter Strukturmerkmale (Typen, Schlüssel, Eigenschaften
und Navigationsziele). Freie XML-Attribute, Annotationen und Parserfehler
werden nicht veröffentlicht. Der SHA-Vergleich mit dem kompilierten Katalog
ist ein Bytevergleich und keine automatische Profilannahme.

Die Rohantwort bleibt nur im Speicher des Runners und wird weder als Artefakt
noch im Repository oder im Log gespeichert (`rawBodyArchived: false`). Der
Bericht ist deshalb eine vorläufige Zugang-/Strukturbeobachtung, kein lückenlos
archivierter Metadatenbeleg. Vor einer abschließenden Live-Abnahme muss die
vollständige Rohantwort in einem privaten Belegspeicher gesichert werden.
Ein erfolgreicher Metadaten-Prüflauf ersetzt weder diese Archivierung noch
Dienstprofil, Datenstandbindung, Leserschlüssel oder einen echten Auftragsabruf.

## Beobachteter erster authentifizierter Lauf

Der [Metadatenlauf 47176139381](https://github.com/schieskejulia-collab/petraplan/actions/runs/47176139381)
auf Code-Commit `484ac1d1d078f0b73a1c79a91acd8365d289b8a8` wurde erfolgreich
abgeschlossen. Empfang: 03.12.2026, 18:38:57 UTC, HTTP 200.
Der [erlaubte Berichts-Auszug](evidence/sap-sandbox-metadata-preflight-2026-12-03.json)
bindet den Befund an Lauf, Job und Commit; er ist keine Kopie der Rohmetadaten.

- Beobachtete Metadaten-SHA-256: `8806ce73bb22dfa48b305a122fc305bb5d16098723278e61be085278046ddf2d`.
- Die Bytes unterscheiden sich vom bisherigen Katalog. Bei den ausgewählten
  bekannten Kopf-/Positionseigenschaften wurden in Typ, Nullable und den
  ausgegebenen Längen-/Dezimalattributen keine Unterschiede festgestellt.
  Das ersetzt keinen vollständigen Strukturvergleich und erklärt die Byteabweichung nicht.
- Die Metadaten deklarieren `A_SalesOrderType.to_Item` mit Ziel
  `A_SalesOrderItemType` und dessen `to_PricingElement` mit Ziel
  `A_SalesOrderItemPrElementType`. Das beschreibt die Navigation, belegt aber
  noch keinen erfolgreichen Konditions-Datenabruf.
- Der Konditionstyp besitzt die vier Schlüssel Auftrag, Position,
  `PricingProcedureStep`, `PricingProcedureCounter`. Beobachtet wurden u.a.
  Konditionsart, Berechnungsart, Basis, Satz, Betrag, Inaktivitätsgrund und
  Statistikkennzeichen. Daraus werden noch keine Geschäftsregeln abgeleitet.
- `NetPriceAmount`, `NetPriceQuantity` und `NetPriceQuantityUnit` sind im
  beobachteten Positionstyp nicht deklariert. Der synthetische einfache
  Preisvertrag wird deshalb nicht auf diese Live-Quelle übertragen.
- `ConditionRateValue` und `ConditionBaseValue` deklarieren neun,
  `ConditionAmount` drei Nachkommastellen. Die Metadaten rechtfertigen keine
  pauschale Rundung auf zwei Nachkommastellen.

Der Zugang funktioniert damit für diesen einen Metadaten-GET. Der Schlüsselwert
war nur im Runner verfügbar und wurde von uns nicht ausgelesen. Ein kompletter
privater Metadatenbeleg, das akzeptierte Dienstprofil und ein gezielter echter
Auftragsabruf bleiben offen. Es wurde kein Auftrag gelesen oder freigegeben.

## Ergänzung: privater vollständiger Metadatenvergleich

Für die Untersuchung der Byteabweichung wird die vollständige nächste
Metadatenbeobachtung unmittelbar im Runner mit AES-256-GCM verschlüsselt.
Der zufällige AES-Schlüssel wird mit RSA-OAEP/SHA-256 für den gesonderten
Vergleichsempfänger verpackt. Nur dessen öffentlicher Empfängerschlüssel liegt
im Repository; der private Schlüssel bleibt außerhalb von Repository,
GitHub und Logs. Dies ist ein Verschlüsselungsschlüssel, kein Lesersignierschlüssel
und keine neue Freigabeautorität.

Der Workflow lädt ausschließlich `sap-metadata-capture.encrypted.json` als
Artefakt mit sieben Tagen Aufbewahrung hoch. Es enthält keine unverschlüsselte
Metadatenantwort. `encryptedCaptureWritten` meldet das Schreiben der verschlüsselten
Datei; die erfolgreiche Artefaktablage ist separat im Workflow nachzuweisen.
`rawBodyArchived: false` im öffentlichen Vorabbericht bleibt die Aussage über
eine fehlende Klartextablage dort, nicht über die verschlüsselte Zusatzdatei.

Für die private Auswertung werden Empfängerbindung, GCM-Authentisierung und
Body-SHA-256 geprüft. Der danach rekonstruierte vollständige Antworttext und
sein Empfangskontext müssen privat erhalten werden. Der Umschlag allein
authentifiziert weder SAP noch den Ersteller, weil jeder mit dem öffentlichen
Schlüssel verschlüsseln kann; Lauf-/Commitbindung und der Vergleich zur
sichtbaren Prüfsumme bleiben eigene Herkunftsbelege. Der ursprüngliche
Vorabbericht ohne Rohantwort wird nicht rückwirkend aufgewertet.

Die ursprüngliche EDMX-Datei wurde im bereitgestellten Datenpaket vom
28.11.2026 wiedergefunden und lokal auf die im Katalog eingefrorene SHA-256
`b2a17db8231e999dd3ef937db6a55d5f4966987eb1678b81051d5678f5594c31`
geprüft. Erst der vollständige Vergleich beider Dateien erlaubt eine Aussage
über die Ursache der Byteabweichung.

## Quellen

- [SAP: Sandbox ausprobieren und persönlicher API-Key](https://help.sap.com/docs/business-accelerator-hub/sap-business-accelerator-hub/trying-out-apis-in-sandbox-environment)
- [SAP: API-Codebeispiele und APIKey-Header](https://help.sap.com/docs/business-accelerator-hub/sap-business-accelerator-hub/consume-content?q=API+key)
- [SAP: Sales Order V2 Item Pricing Element](https://help.sap.com/docs/SAP_S4HANA_ON-PREMISE/19d48293097f4a2589433856b034dfa5/e0dd44581efca007e10000000a441470.html)


## Ergebnis des vollständigen privaten Vergleichs

Die alte EDMX wurde aus dem bereitgestellten Datenpaket extrahiert und auf die
im Katalog eingefrorene SHA-256 geprüft. Der zweite authentifizierte
[Metadatenlauf](https://github.com/schieskejulia-collab/petraplan/actions/runs/47178726727)
erfasste die neue vollständige Antwort, die verschlüsselt übertragen und nach
Prüfung von Artefakt-Hash, Empfängerbindung, GCM-Authentisierung, Body-Hash und
Lauf-/Commitbindung privat rekonstruiert und dauerhaft gesichert wurde.

Der [öffentliche Vergleichsauszug](evidence/sap-metadata-comparison-summary-2026-12-03.json)
enthält keine Rohantwort und keine Namen der zusätzlichen privaten Felder.
Festgestellt wurden genau zwei zusätzliche Positions-Property-Deklarationen
und 13 Pfadpräfixänderungen: elf Vokabularreferenzen sowie zwei Metadatenlinks.
Die bestehenden Elemente, Schlüssel, Eigenschaften und Navigationsbeziehungen
wurden darüber hinaus nicht verändert oder entfernt. Namespacebindungen und
die Reihenfolge bestehender Geschwister sind unverändert.

Die Bytes sind vollständig erklärt: 100 + 91 Bytes für die zwei zusätzlichen
Felddeklarationen und 13 × 12 Bytes für den Präfix `/s4hanacloud` ergeben exakt
347 Bytes. Nach ausschließlich diesen Rücknahmen an einer Vergleichskopie
entsteht wieder die byteidentische alte Datei mit der eingefrorenen Prüfsumme.
Die empfangenen Originaldateien bleiben unverändert erhalten.

Das ist eine abgegrenzte Schemaerweiterung plus geänderte Linkpfade. Es ist
kein Nachweis von Datenverlust und keine automatische Freigabe der Quelle.
Die Inhalte oder Erreichbarkeit der referenzierten Vokabulare wurden nicht
verglichen. Die fachliche Verwendung der Zusatzfelder bleibt offen; sie
werden nicht automatisch in den bisherigen Katalog übernommen oder ignoriert.
Dieser Katalog behält seine ursprüngliche Identität und seinen ursprünglichen
Hash. Die Live-Fassung braucht eine eigene geprüfte Profilbindung.

Reproduktion im privaten Aufrufer:

```sh
python3 scripts/compare-sap-metadata.py ORIGINAL.edmx LIVE.edmx --out PRIVATE_REPORT.json
python3 scripts/tests/test_compare_sap_metadata.py
```

Der vollständige Vergleichsbericht enthält XML-Fragmente und gehört in einen
privaten Belegspeicher. Der Prüfer vergleicht Elemente anhand stabiler
Mitgliedsidentitäten, sämtliche Attribute, bedeutungstragende Texte und Tails,
Reihenfolge und Namespacebindungen. Der separate Raw-Tokenvergleich erfasst
alle Bytes; die spezifische Byte-Gegenprobe erklärt die beobachtete Abweichung
vollständig. Kommentare, PIs und Deklarationen sind kein Bestandteil des
Elementbaumvergleichs, wohl aber der separaten Bytebetrachtung. Allgemeine
XML-/OData-Gleichwertigkeit oder eine fachliche Bewertung leitet er nicht ab.
