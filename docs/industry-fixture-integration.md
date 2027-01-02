# Existing industry adapters — joint fixture acceptance (2027-01-01)

Branch is based on the shared-runtime PetraPlan candidate. This restores 26
existing files, byte-identical to their archived Git objects. No production route,
new ERP client, source write, authenticated source, database schema, tenant scope
or release behavior is added. Only the common local fixture harness and an
additional negative boundary test are new. No API credentials, real customer
invoices or production data used.

- SAP: original catalogue, read-only snapshot adapter, coverage/receipt proof,
  existing opt-in position reverse check and constructed/synthetic fixtures.
  The position-check branch's exact snapshot adapter already contained the
  additional opt-in field. Using main's earlier adapter failed the original
  regression. Restored the matching existing version, not a new calculation.
- EDIFACT: StinoDino's original limited ORDERS D96A inspector, handoff,
  hash-addressed proof bundle, and real claim-draft negative boundary test.
  The broader historical checkpoint/cross-format/revision set remains on its
  original branch; the restored README refers to that older full set.
- Both sources now run in one local test suite against PetraPlan's existing
  adapter contract and source-observation policy. An unauthenticated fixture
  hash is not source identity, a candidate is not confirmed, and catalogue
  metadata is not semantic evidence. No canonical record, fabricated
  source_address_id, automatic arithmetic release or production claim.

Run with Node 24:
```sh
node scripts/verification/run-industry-fixture-proof.mjs
```
Observed: 142 tests passed, zero failures, including the actual existing
claim builder rejecting StinoDino's unconfirmed candidate. This invokes the
real original runtime code via Node's TypeScript stripping, not a full
TypeScript application compile; run normal repo typecheck/build separately.
Generated .bridge-test-build stays ignored and is not another source.

Next gate: independently verifiable source identity and authorized immutable
snapshot/address creation; apply existing confirmation gates. SAP sandbox
transport/pricing and extended EDIFACT checkpoint/revision proof remain in
their original branches and have not yet been connected to the hosted UI.
The invoice worker CI and these fixture checks are different evidence.

| Restored original path | Source commit (prefix) | Blob (prefix) |
| --- | --- | --- |
| `frontend/mobile-app/src/lib/bridge-sap-catalogue-v1.ts` | `147a8c1d182e` | `390b581ad952` |
| `frontend/mobile-app/src/lib/bridge-sap-coverage-proof.ts` | `147a8c1d182e` | `10bd862e6f72` |
| `frontend/mobile-app/src/lib/bridge-sap-snapshot-adapter.ts` | `22d84ffbe0aa` | `967cd29e89e6` |
| `frontend/mobile-app/tests/bridge-sap-coverage-proof.test.mjs` | `147a8c1d182e` | `ac14bddd6d41` |
| `frontend/mobile-app/tests/bridge-sap-snapshot-adapter.test.mjs` | `147a8c1d182e` | `5b0929f3e722` |
| `frontend/mobile-app/tests/fixtures/sap/README.md` | `147a8c1d182e` | `c469b0386f17` |
| `frontend/mobile-app/tests/fixtures/sap/constructed-expanded-order.json` | `147a8c1d182e` | `69aef63b8960` |
| `frontend/mobile-app/tests/fixtures/sap/synthetic-A-SalesOrder.json` | `147a8c1d182e` | `e043b534f800` |
| `frontend/mobile-app/tests/fixtures/sap/synthetic-A-SalesOrderItem.json` | `147a8c1d182e` | `3f998b393dfb` |
| `docs/sap-coverage-proof-implementation.md` | `147a8c1d182e` | `f881971197bc` |
| `docs/sap-item-coverage-contract.md` | `147a8c1d182e` | `6f009128f80f` |
| `docs/sap-embedded-items.md` | `147a8c1d182e` | `46ec9532d8e4` |
| `frontend/mobile-app/src/lib/bridge-sap-position-check.ts` | `22d84ffbe0aa` | `44f0c675d1b8` |
| `frontend/mobile-app/tests/bridge-sap-position-check.test.mjs` | `22d84ffbe0aa` | `787c623bbb83` |
| `docs/sap-position-arithmetic-check.md` | `22d84ffbe0aa` | `220709e30a98` |
| `tests/edifact/README.md` | `e845de5fb13b` | `7d44867e204c` |
| `tests/edifact/CLAIM_EVIDENCE_BOUNDARY.md` | `e845de5fb13b` | `a9dc67865612` |
| `tests/edifact/stinodino-entry.mjs` | `e845de5fb13b` | `1101965dabf5` |
| `tests/edifact/stinodino-entry.test.mjs` | `e845de5fb13b` | `cfade27de2a5` |
| `tests/edifact/stinodino-bridge-handoff.mjs` | `e845de5fb13b` | `51a0fdc6ef13` |
| `tests/edifact/stinodino-bridge-handoff.test.mjs` | `e845de5fb13b` | `5f546fcaaaed` |
| `tests/edifact/stinodino-math-evidence-gates.test.mjs` | `e845de5fb13b` | `ed315138e347` |
| `tests/edifact/fixtures/orders-d96a-synthetic.edi` | `e845de5fb13b` | `ab2e11f56906` |
| `tests/edifact/stinodino-proof-bundle.mjs` | `e845de5fb13b` | `30e57e5ede3f` |
| `tests/edifact/stinodino-proof-bundle.test.mjs` | `e845de5fb13b` | `4e7897490bc0` |
| `api-server/src/services/stinodinoClaimBoundary.test.ts` | `e845de5fb13b` | `d713faa126a2` |

## 02.01.2027 — gemeinsamer lokaler Eingang im bestehenden Quellenbereich

Die vorhandene Seite /sources kann jetzt optional lokale SAP-OData-V2-
Testexporte (Kopf und optional separate Positionen) oder die begrenzte
EDIFACT-ORDERS-D96A-Testnachricht lesen. Kein Upload, kein neuer Serverpfad,
keine Datenbankanlage. Northwind, die vorhandene Ansicht archivierter
SAP-Berichte und sämtliche Rechnungsfunktionen bleiben unverändert.

Der neue kleine Eingangsadapter bindet die *exakten* ausgewählten Bytes
mit WebCrypto SHA-256 an die vorhandenen Fundstellen. Er ruft den
bestehenden SAP-v3-Adapter und den originalen StinoDino-Handoff auf.
Letzterer und dessen Parser sind byte-identisch aus den alten Testpfaden
in den geteilten Browser-Quellordner verschoben; Kompatibilitätsreexports
erhalten alle historischen Tests. Keine zweite Implementierung.
Die bestehende Quellstruktur- und Adaptervertragsprüfung liefert dieselben
offenen Herkunfts-/Introspektionsbedingungen. Keine im Dateiinhalt
behauptete Identität, Coverage oder Freigabe wird übernommen.
Die lokale Sicht erzeugt keine UUID, kanonischen Wert, Claim, Entscheidung
oder Fallakte; der echte bestehende Claim-Builder weist beide Kandidaten ab.

Grenzen: 1 MiB je SAP-Datei, 256 KiB EDIFACT, gültiges UTF-8, begrenzte
JSON-Tiefe/Elementzahl, keine unsicher darstellbaren Ganzzahlen;
Anzeige der ersten 40 Beobachtungen/Befunde (Anzahl bleibt vollständig).
JSON wird mit dem Standardparser gelesen: keine separate Prüfung auf
doppelte JSON-Property-Namen und keine Behauptung lexikalisch identischer
Wertdarstellung. Der Dateihash identifiziert die exakten Bytes, nicht ihre
Herkunft oder Semantik. Kein vollständiger EDIFACT-/SAP-Live-Validator.
Nur Testdateien; keine persistente Browserablage, Netzübertragung,
geprüfte Quellenidentität oder automatische Fallanlage.

Lesende Katalogprüfung am Originalprojekt am 02.01.: 49 öffentliche
Tabellen, 48 Migrationen (letzte 20261128051000), alle 18 erwarteten
RLS-Tabellen, 21 Funktions-ACLs und 15 Schutztrigger vorhanden/korrekt
(54/54). Neue Hybrid-PDF-Spalte, RPC und Migrationshistorie noch nicht
vorhanden (erwartet). Keine fachlichen Zeilen gelesen, kein Schema geändert.
Dieser Katalogbefund ist keine vollständige DB- oder Live-Abnahme.

## 02.01.2027 — Transport, Quellenidentität und formatübergreifende Nachweise

Die älteren Branches waren nicht leer. Der echte SAP-Sandbox-Abruf und
Konditionsleser (historische öffentliche Nachweise 47201186600 und
47230840592) stammen aus `feat/sap-one-position-pricing`
(`238ba5035a088c84e8e480b39c350c4abc8e2915`). Der bestehende Leser,
Metadatenvergleich, verschlüsselte Erfassung, Konditionsbeobachtung,
Publikations-/Scope-Audit und deren Tests werden übernommen. Die alte
Deckungsprüfung besitzt genau die zusätzliche Variante `expanded_single`;
die vorhandene v3-Snapshot-/Positions-Rechenprüfung wird nicht ersetzt.
Keine neue API, kein zweiter SAP-Client, keine automatische Preisregel.
Der v3-Adapter bleibt byte-identisch zur zuletzt integrierten Fassung;
die aktualisierte Deckungsprüfung ist byte-identisch zum archivierten
Transportbranch.

Das bisher ausschließlich im lokalen Dateieingang verwendete
`assessAdapterContract`-Ergebnis und die gesperrte Fall-/Claim-Grenze sind
in `bridge-source-admission.ts` als gemeinsame unverifizierte Aufnahme
extrahiert. Der ursprüngliche Sandbox-Leser ruft sie direkt über seine
tatsächlichen Antwort-Hashes auf. Selbst ein gültiger lauflokaler
Ed25519-Nachweis und geschlossener Abruf sind keine unabhängige
Geschäftsquellenidentität; `caseCreationAllowed=false`,
`claimDraft=not_created`, `releaseAllowed=false`. Keine unbewiesene
Datenstandgarantie, kein Betragsvergleich, keine Konditionssignatur.
Die private Erfassung enthält den gemeinsamen Befund; die öffentliche
Zusammenfassung enthält ausschließlich feste Statusfelder und Anzahlen/
Hashes. Historische private Pakete werden weder neu erzeugt noch verändert.

Alle vorhandenen EDIFACT-/Northwind-Checkpoint-, Adress-, Provenienz-,
Revisions- und semantischen Drift-Gegenproben aus
`e845de5fb13bfee445aee05d146a9de4168ccb51` wurden wieder angeschlossen.
Die ursprüngliche Northwind-Positionsbeobachtungsfunktion ist eine rein
additive Erweiterung des bestehenden Address-Layer-Moduls; bisherige
persistente Projektion bleibt unverändert. Physische Indexpositionen
sind keine stabilen IDs, Mengen/Einheiten und Qualifier keine
bestätigte Bedeutung. Geänderte Quelle blockiert Wiederverwendung des
alten Belegs; daraus folgt keine tatsächlich erfolgte Live-Widerrufung.
Die historischen Tests nutzen weiterhin nur fiktive Daten.

Ein einmaliger CI-Sandbox-Lauf ist an die erste Erstellung dieses
Integrationszweigs und den Erfolg aller Offline-Gates gebunden.
Vorhandene `SAP_SANDBOX_API_KEY`-Konfiguration und derselbe gepinnte
öffentliche Empfängerschlüssel; kein neuer Schlüsselzugriff oder
Export in den Client. Nur bekannte Sandbox-Metadaten, Auftrag 1 und
dessen einzige beobachtete Position, GET-only, verschlüsselte Capture-
Datei, höchstens sieben Tage Artefaktaufbewahrung. Im Fehlerfall keine
unbegrenzte Alternative, keine neuen produktiven Quellen oder
Datenbankänderung. Bei Metadatenabweichung erfolgt keine Auftragsabfrage.
Die automatische CI liest keine Quelle bei Pull Requests oder
späteren Pushes; die historischen Live-Workflows bleiben in ihren
Ursprungsbranches.

Lokale Gegenprüfung: 276 Node-Tests, 22 Python-Gegenproben, ohne Fehler.
Der echte Sandbox-Read ist davon getrennt und muss anhand seines
separaten Jobbefunds bewertet werden.
