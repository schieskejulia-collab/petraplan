# PetraPlan – Projektlandkarte

Stand 31.12.2026 · Gemeinsame Hostingbasis: `deployment/petraplan-standalone`.
Der folgende Bestand unterscheidet ausführbare Oberfläche, eingebundene Module,
historisch getestete Entwicklungsstände und private Nachweise. Ein historischer
Test ist keine Freigabe zur Produktion.

## Einstieg ohne Branch-Kenntnis

| Arbeitsbereich | Zugang | Geltungsbereich |
| --- | --- | --- |
| Übersicht | [PetraPlan](https://petraplan-bridge.netlify.app/) | Einstiege in die vorhandenen Anwendungen |
| Auftragsübersetzung | [/translator](https://petraplan-bridge.netlify.app/translator) | Eingebetteter Northwind-Snapshot/Manuell; kein fremder Live-ERP-Zugriff |
| Fälle/Rechnungen | [/cases](https://petraplan-bridge.netlify.app/cases) | Login und persistente API erst nach Schema-/Rollenabnahme freischalten |
| SAP-Archivbericht | [/reports](https://petraplan-bridge.netlify.app/reports) | Lokales JSON, keine externe SAP-Verbindung |
| Regel-/Abrufbericht | [/reports/orders](https://petraplan-bridge.netlify.app/reports/orders) | Lokales JSON |
| Quellen/Adressschicht | [/sources](https://petraplan-bridge.netlify.app/sources), [/address](https://petraplan-bridge.netlify.app/address) | Quellmetadaten und geschützte Adress-API |

## Prüfmotoren und Belegketten

| Modul | Kanonischer Code-/Nachweiseinstieg | Aufnahme in gemeinsame Basis |
| --- | --- | --- |
| Kern: Adressierung, Claims, Review, Revision, Freigabe | [Services](../api-server/src/services/), [DB-Migrationen](../supabase/migrations/), [Integritätstests](../tests/decision-integrity/) | Bereits vorhanden; API-Sperre bleibt erhalten |
| Northwind-Massentest | [Reader](../api-server/src/services/pinnedNorthwind.ts), [Nachweis](evidence/external-northwind-mass-proof/README.md) | Live HTTP-Lesepfad geprüft (830 Aufträge, 2.155 Positionen, 91 Kunden) |
| E-Rechnung UBL/CII, ZUGFeRD, KoSIT, OCR | [Vertrag](invoice-contract.md), [Worker](../scripts/invoice-worker/), [Abnahmestrecke](invoice-hosted-test-runbook.md) | Hauptlogik enthalten, Worker und DB-Gates noch gesperrt |
| Dubletten und PDF-Ausnahmen | [Dubletten](invoice-duplicate-enforcement-design.md), [Ausnahmen](invoice-pdf-exception-implementation.md) | Code und Tests enthalten; kein Live-Freigabenachweis |
| Peppol-Regeln | [R051-Prüfskript](../tests/decision-integrity/peppol-r051-proof.py) | Separater Regelbeweis, keine Peppol-Transportzusage |
| Henoch/TEI | [Adapter](tei-snapshot-adapter.md), [Schema-Lauf](verification/2026-12-04-henoch-runtime-v2.md), [historische Datenbankübernahme](verification/2026-12-04-henoch-database-persistence.md) | Originaler PR #78 als konfliktfreier Merge integriert; Testquelle ausschließlich nichtkommerzieller Testbereich, keine neue öffentliche Textansicht, kein Web-Import |
| SAP: eingebettete Positionen, Transport, Belegkette, Preisfindung | [PR #77](https://github.com/schieskejulia-collab/petraplan/pull/77), [PR #74](https://github.com/schieskejulia-collab/petraplan/pull/74) | Code- und Testzweige noch abzugleichen; archivierte Anzeige bereits vorhanden |
| StinoDino/EDIFACT, mehrere Mengen, Cross-Format | [Prüfzweig](https://github.com/schieskejulia-collab/petraplan/tree/test/stinodino-math-evidence-gates-20261020) | Umfangreicher isolierter Beweis; Regelkonflikte mit neuerer Kernlogik erst prüfen |
| N64-Ingestion/AI-Auswertung | [Prüfzweig](https://github.com/schieskejulia-collab/petraplan/tree/test/n64-openai-proof-exec) | Älterer Entwicklungsstand; keine Wiederaktivierung ungesicherter Schnittstellen |
| Mapping-Engine/Entknotung | [Mapping](https://github.com/schieskejulia-collab/petraplan/tree/feature/bridge-v0-1-mapping-engine), [Entknotungsmodell](https://github.com/schieskejulia-collab/petraplan/tree/work/entknotungs-pipeline) | Kandidaten gegen heutige Kernverträge prüfen |
| Rechnungs-Holdout | [PR #63](https://github.com/schieskejulia-collab/petraplan/pull/63) | Historischer separater Nachweis, nicht in Live-Abnahme umdeuten |

## Branch-Inventur (vor der Zusammenführung)

Vergleichsanker: `609576a2634425c10c5eb4c93a4c9456f92341fd`. 41 Branch-Namen, 32 unterschiedliche HEADs.
12 Namen lagen identisch oder in der Abstammung des Vergleichsankers. In den
übrigen Zweigen wurden die im Compare aufgeführten Dateipfade zusätzlich nach
Git-Blob-Hash abgeglichen. "Geändert" bezeichnet unterschiedliche Bytes und
beweist keinen funktionalen Unterschied. "Fehlend" bedeutet, dass der Pfad
am Vergleichsanker nicht existiert; die Funktion kann unter anderem Pfad
weiterentwickelt worden sein. Das ist keine Lösch- oder Freigabeliste.

| Zweig(e) – gepinnte Historie | Stand | Ahead / Behind | Identisch / fehlt / anders |
| --- | --- | ---: | ---: |
| [`chinch64-live-runtime-instrumentation`](https://github.com/schieskejulia-collab/petraplan/tree/6add7e12080084e3b3808fc287630a11266898c3) | diverged | 1 / 213 | 1 / 0 / 0 |
| [`chore/schema-replica-workflow`](https://github.com/schieskejulia-collab/petraplan/tree/1b46608abc733ad3ded437b2bfef724da5969e78) | diverged | 1 / 123 | 0 / 1 / 0 |
| [`chore/test-db-transfer-preflight`](https://github.com/schieskejulia-collab/petraplan/tree/5fa5118863c379705ef8712038fd7e761346a9ec) | diverged | 1 / 123 | 0 / 1 / 0 |
| [`demo-report-clarity`](https://github.com/schieskejulia-collab/petraplan/tree/be089403be1b4599bb6cee690a72adf06a156aec) | diverged | 4 / 360 | 0 / 1 / 2 |
| [`deployment/petraplan-standalone`](https://github.com/schieskejulia-collab/petraplan/tree/609576a2634425c10c5eb4c93a4c9456f92341fd) | identical | 0 / 0 | 0 / 0 / 0 |
| [`external-northwind-mass-proof`](https://github.com/schieskejulia-collab/petraplan/tree/a7ea1ce8b1ef7459bf99688dc88ad491fbce74ae) | diverged | 8 / 363 | 0 / 0 / 4 |
| [`feat/archived-sap-report-viewer-20261129`](https://github.com/schieskejulia-collab/petraplan/tree/814c2e970867259f8f3b15ae31dccc6202bf5f36) | diverged | 3 / 17 | 8 / 0 / 4 |
| [`feat/henoch-tei-snapshot-adapter`](https://github.com/schieskejulia-collab/petraplan/tree/dcc004b21b83e630f0d25473df13b5e46ec0ca7b) | In diesem Merge übernommen – vorher diverged | 8 / 3 | 0 / 20 / 0 |
| [`feat/sap-one-order-observation`](https://github.com/schieskejulia-collab/petraplan/tree/ad7f6f8e9c488722369f751234a264094d8def02) | diverged | 11 / 123 | 0 / 36 / 3 |
| [`feat/sap-one-position-pricing`](https://github.com/schieskejulia-collab/petraplan/tree/238ba5035a088c84e8e480b39c350c4abc8e2915) | diverged | 15 / 123 | 0 / 46 / 3 |
| [`feat/sap-position-reverse-check`](https://github.com/schieskejulia-collab/petraplan/tree/22d84ffbe0aac9bd7dfc53a0c7aab5604149db49) | diverged | 5 / 123 | 0 / 18 / 3 |
| [`feat/sap-sandbox-read-transport`](https://github.com/schieskejulia-collab/petraplan/tree/a1ddb8c23b4351e475235e5374149abb639c4b9a) | diverged | 9 / 123 | 0 / 31 / 3 |
| [`feature/bridge-v0-1-mapping-engine`](https://github.com/schieskejulia-collab/petraplan/tree/15dba88c8d2385c04ca78a4fc08b9c3cebdfb6fa) | diverged | 2 / 535 | 0 / 2 / 0 |
| [`feature/n64-ingestion-core`](https://github.com/schieskejulia-collab/petraplan/tree/23d5fa5a2199dc584ff887fc7edf1e2b4a5410de)<br>[`test/n64-openai-live-proof`](https://github.com/schieskejulia-collab/petraplan/tree/23d5fa5a2199dc584ff887fc7edf1e2b4a5410de)<br>[`test/n64-openai-live-proof-2`](https://github.com/schieskejulia-collab/petraplan/tree/23d5fa5a2199dc584ff887fc7edf1e2b4a5410de)<br>[`test/n64-openai-live-proof-final`](https://github.com/schieskejulia-collab/petraplan/tree/23d5fa5a2199dc584ff887fc7edf1e2b4a5410de)<br>[`test/n64-openai-live-proof-run`](https://github.com/schieskejulia-collab/petraplan/tree/23d5fa5a2199dc584ff887fc7edf1e2b4a5410de) | diverged | 27 / 651 | 0 / 13 / 6 |
| [`feature/n64-ingestion-dashboard`](https://github.com/schieskejulia-collab/petraplan/tree/4c9cdba11f3422cdb6467aabc486d2a86ca5b77b) | diverged | 2 / 650 | 0 / 1 / 1 |
| [`feature/reference-case-a10027`](https://github.com/schieskejulia-collab/petraplan/tree/597a3c836c94cab1a53096608d73fbc18d84d6a6) | diverged | 7 / 535 | 0 / 0 / 3 |
| [`fix/revalidation-semantic-evidence-gate`](https://github.com/schieskejulia-collab/petraplan/tree/26f7261e15fe676f8520c6ebe1ff58606cda668b) | behind | 0 / 64 | 0 / 0 / 0 |
| [`governance-proof-story-redesign`](https://github.com/schieskejulia-collab/petraplan/tree/1ba2365582fefe2d5c1260e859c9b4464b6e9adf) | diverged | 1 / 353 | 0 / 0 / 1 |
| [`integration/truth-chain-52-53-54`](https://github.com/schieskejulia-collab/petraplan/tree/e9c10290e3c50e88d48ce87e55415eefeedd834a) | behind | 0 / 3 | 0 / 0 / 0 |
| [`main`](https://github.com/schieskejulia-collab/petraplan/tree/147a8c1d182e3b1da6005c661e985394c6d94476) | diverged | 4 / 123 | 0 / 15 / 3 |
| [`noop-check`](https://github.com/schieskejulia-collab/petraplan/tree/ffaa24901aa7fad2fcc50055bd799c720ae4fdd1) | behind | 0 / 241 | 0 / 0 / 0 |
| [`northwind-mass-run-proof`](https://github.com/schieskejulia-collab/petraplan/tree/c251c6ad0def02dc02d60233a2b366edd9512537) | diverged | 7 / 363 | 0 / 2 / 4 |
| [`redeploy-context-completeness`](https://github.com/schieskejulia-collab/petraplan/tree/ccdf739e26931e7d76a98fc7b61d9b4e1283cb10) | behind | 0 / 577 | 0 / 0 / 0 |
| [`security-case-auth-review`](https://github.com/schieskejulia-collab/petraplan/tree/e52cfa1e92c9f0ddb5ac58be3aa1a756a42fea36)<br>[`stop`](https://github.com/schieskejulia-collab/petraplan/tree/e52cfa1e92c9f0ddb5ac58be3aa1a756a42fea36)<br>[`temp-ignore`](https://github.com/schieskejulia-collab/petraplan/tree/e52cfa1e92c9f0ddb5ac58be3aa1a756a42fea36) | behind | 0 / 240 | 0 / 0 / 0 |
| [`test/certificate-timestamp-tie-20261013`](https://github.com/schieskejulia-collab/petraplan/tree/0c702f5844afd78fded74d434a13478a543fb6bf) | diverged | 21 / 117 | 0 / 0 / 7 |
| [`test/edifact-orders-proof`](https://github.com/schieskejulia-collab/petraplan/tree/8df8b77d718a8b5257330832d11ae1b5b153bb1a) | diverged | 8 / 123 | 0 / 4 / 0 |
| [`test/invoice-heldout-03`](https://github.com/schieskejulia-collab/petraplan/tree/9e19da0101f16f6065e44b1a45a0390c9a7eaf92) | diverged | 2 / 33 | 0 / 10 / 0 |
| [`test/n64-openai-proof-exec`](https://github.com/schieskejulia-collab/petraplan/tree/f1f71c67ef02d2dee208857342c224a906b1a7dd) | diverged | 38 / 651 | 0 / 18 / 6 |
| [`test/release-terminal-regression-20261013`](https://github.com/schieskejulia-collab/petraplan/tree/b4737d0afa18f80b07947ec847e3bcbee62f6337) | diverged | 2 / 117 | 0 / 0 / 2 |
| [`test/stinodino-math-evidence-gates-20261020`](https://github.com/schieskejulia-collab/petraplan/tree/e845de5fb13bfee445aee05d146a9de4168ccb51) | diverged | 74 / 123 | 0 / 42 / 2 |
| [`work/entknotungs-pipeline`](https://github.com/schieskejulia-collab/petraplan/tree/c2b570d749f52da2fe8ee90dff5e97dca61d9ab8) | diverged | 2 / 535 | 0 / 2 / 0 |
| [`work/entknotungs-pipeline-v2`](https://github.com/schieskejulia-collab/petraplan/tree/d980e162663615b611c3aa45820341264a007a10)<br>[`work/entknotungs-pipeline-v3`](https://github.com/schieskejulia-collab/petraplan/tree/d980e162663615b611c3aa45820341264a007a10)<br>[`work/entknotungs-pipeline-v4`](https://github.com/schieskejulia-collab/petraplan/tree/d980e162663615b611c3aa45820341264a007a10)<br>[`work/entknotungs-pipeline-v5`](https://github.com/schieskejulia-collab/petraplan/tree/d980e162663615b611c3aa45820341264a007a10) | behind | 0 / 535 | 0 / 0 / 0 |

## Integrationsregeln

1. Keine bestehenden Branches löschen, keine pauschalen Resets oder Force-Pushes.
2. Bestehende getestete Module in die gemeinsame Basis übernehmen, nicht neu
   implementieren; abweichende Dateien erhalten die jeweils neueren
   Sicherheits- und Fachregeln bis ein expliziter Vergleich erfolgt.
3. Der erste Merge übernimmt die 20 zusätzlichen Originaldateien von
   `dcc004b21b83e630f0d25473df13b5e46ec0ca7b` mit Git-Identitäten; keine Kern-Datei wird durch den
   TEI-Zweig überschrieben. Dessen ursprüngliche CI-Prüfung war erfolgreich:
   [TEI-Lauf](https://github.com/schieskejulia-collab/petraplan/actions/runs/47395537099).
   Erneute CI des gemeinsamen Stands ist nötig. Die TEI-Testdatei enthält
   Lizenzbedingungen; sie ist ausdrücklich kein Produktions-Asset.
4. SAP-Transport-/Preiszweige und die separate Rückrechnung nach fachlichen
   Verträgen zusammenführen. Keine privaten SAP-Rohantworten, Schlüssel,
   Dossiers oder Studienunterlagen in das öffentliche Repository übernehmen.
5. EDIFACT/N64 und ältere Sicherheitszweige auf aktuelle Verträge testen.
6. Original-Supabase behalten; keine Schema-Replik, keine Migration oder
   Freigabe allein wegen der Strukturzusammenführung.
7. Live-Betrieb und E2E-Abnahme getrennt vom lokalen Teststatus dokumentieren.

Die privaten Bestands- und Originalnachweise werden außerhalb des öffentlichen
Repositorys geführt. Die Landkarte veröffentlicht keine dieser Dateien.
