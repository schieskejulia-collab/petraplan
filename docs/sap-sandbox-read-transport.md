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

Quellen:

- [SAP: Sandbox ausprobieren und persönlicher API-Key](https://help.sap.com/docs/business-accelerator-hub/sap-business-accelerator-hub/trying-out-apis-in-sandbox-environment)
- [SAP: API-Codebeispiele und APIKey-Header](https://help.sap.com/docs/business-accelerator-hub/sap-business-accelerator-hub/consume-content?q=API+key)
- [SAP: Sales Order V2 Item Pricing Element](https://help.sap.com/docs/SAP_S4HANA_ON-PREMISE/19d48293097f4a2589433856b034dfa5/e0dd44581efca007e10000000a441470.html)
