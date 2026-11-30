# PetraPlan

**System- und Datenflüsse nachvollziehbar machen. Entscheidungen an Belege binden.**

PetraPlan ist mein Entwicklungsprojekt für eine prüfbare Brücke zwischen bestehenden Systemen, ihren Daten und den Entscheidungen, die daraus entstehen. Die Brücke erhält Quellfakten, macht Zuordnungen und Widersprüche sichtbar und trennt technische Prüfung, fachliche Bestätigung, Review und Freigabe.

Ein lesbares Feld ist noch keine belegte Bedeutung. Eine erfolgreiche Übertragung beweist noch keine Vollständigkeit. Genau diese Übergänge untersucht und dokumentiert PetraPlan.

**[Arbeitsproben und PDFs ansehen](https://entknotungs-check.schieskejulia.chatgpt.site/#arbeitsproben)** · [Dokumentation im Integrationszweig](https://github.com/schieskejulia-collab/petraplan/tree/integration/truth-chain-52-53-54/docs)

**Kontakt zu Julia Schieske:** [Website und Kontakt](https://entknotungs-check.schieskejulia.chatgpt.site/#kontakt) · [LinkedIn](https://de.linkedin.com/in/julia-schieske-9a6720402)

## Ein konkreter Fall

Ein öffentliches Rechnungsmuster zeigt **963,12 EUR im PDF und 963,11 EUR in der eingebetteten XML**. Die Untersuchung führt den Cent-Unterschied auf zwei nachvollziehbare Rundungsgruppierungen zurück. Die Erklärung korrigiert keinen Originalbetrag und erteilt keine Freigabe: Im geprüften PDF-/XML-Weg bleibt der Konflikt gesperrt.

[Prüfbericht mit Originalfundstellen, Dezimalrechnung und Produktgegenprobe](https://github.com/schieskejulia-collab/petraplan/blob/fbd0811626ca9f50d542cd9c7fa8baa4f314363a/docs/verification/2026-11-28-weclapp-rounding/README.md)

## Was in diesem Projekt steckt

| Bereich | Umsetzung und nachvollziehbarer Nachweis |
| --- | --- |
| **Quellen und Herkunft** | Quellwerte, Snapshots, Feldpfade und Prüfgrundlagen getrennt halten. Änderungen an Quelle, Regel oder Berechtigung müssen bei abhängigen Entscheidungen berücksichtigt werden. [Verifikationsgrenzen](https://github.com/schieskejulia-collab/petraplan/blob/fbd0811626ca9f50d542cd9c7fa8baa4f314363a/docs/semantic-evidence-verification-boundary.md) |
| **Bedeutung und Freigabe** | Vorgeschlagene Regeln durchlaufen Bestätigung oder Ablehnung. Neuvalidierung, Review und Freigabe bleiben eigene Schritte. Fehlende notwendige Belege lassen einen Vorgang gesperrt. [Regelprüfung](https://github.com/schieskejulia-collab/petraplan/blob/fbd0811626ca9f50d542cd9c7fa8baa4f314363a/docs/semantic-rule-candidate-review.md) |
| **Rechnungen: XML, PDF und OCR** | Szenariogebundene KoSIT-Prüfung, Vergleich mit dem sichtbaren Dokument und getrennte Behandlung unklarer PDF-Befunde. [Rechnungsvertrag](https://github.com/schieskejulia-collab/petraplan/blob/fbd0811626ca9f50d542cd9c7fa8baa4f314363a/docs/invoice-contract.md) |
| **Doppelrechnungen und veränderter Bestand** | Lesende Vergleichshinweise sowie eine separate verbindliche Dublettenentscheidung im Einzelprojekt-Piloten. Die Freigabe wird an aktuelle Snapshots und den verglichenen Bestand gebunden. [Implementierungsvertrag](https://github.com/schieskejulia-collab/petraplan/blob/fbd0811626ca9f50d542cd9c7fa8baa4f314363a/docs/invoice-duplicate-enforcement-design.md) |
| **Mobile Belegansicht** | Archivierte SAP-Läufe vom Gesamtbild bis zur Originalzeile aufschlüsseln. Der Dateiimport bleibt lokal im Browser und erzeugt keine neue Fachentscheidung. [Anzeigevertrag](https://github.com/schieskejulia-collab/petraplan/blob/ab3ad42bcd94f2573a45fec69648ff3c797730f4/docs/archived-sap-report-viewer.md) |
| **Übertragungs- und Verarbeitungsnachweise** | Empfang, Bytes, Hashes, Verarbeitung und Auftragsprüfung getrennt protokollieren; Abbruch und widersprüchliche Wiederholungen sichtbar halten. [Transfervertrag](https://github.com/schieskejulia-collab/petraplan/blob/cb79d1d0c110e40f49cd6e5cc0182e087fdf1a6a/docs/transfer-evidence.md) |
| **Kontrollierter HTTPS-Auftragsweg** | Begrenzte, serverseitig konfigurierte OData-v2-Abrufe mit Seitenbindung und erneuten Rechteprüfungen mit der Auftragsprüfung verbinden. Der Weg ist eine abschaltbare Test-API. [Testweg und Grenzen](https://github.com/schieskejulia-collab/petraplan/blob/cb79d1d0c110e40f49cd6e5cc0182e087fdf1a6a/docs/controlled-order-read.md) |

Die Quellsysteme werden lesend behandelt. Prüfbelege und Entscheidungen werden in einer eigenen Schicht verwaltet. KI-Werkzeuge unterstützen die Entwicklung; eine erzeugte Interpretation erhält dadurch keine fachliche Autorität.

## Wo welcher Stand liegt

**Der Standardzweig `main` enthält einen älteren Produktstand.** Die neueren Arbeiten liegen in getrennten Entwicklungszweigen. Diese README ist der öffentliche Wegweiser; sie führt diese Produktstände nicht zusammen.

| Quellstand | Inhalt |
| --- | --- |
| [`main`](https://github.com/schieskejulia-collab/petraplan/tree/main) | Öffentlicher Einstieg und früherer Brückenstand. |
| [`integration/truth-chain-52-53-54`](https://github.com/schieskejulia-collab/petraplan/tree/integration/truth-chain-52-53-54) | Rechnungsprüfung, Beleg- und Entscheidungsintegrität sowie verbindliche Dublettenprüfung. Für diese README eingesehen: `fbd0811626ca9f50d542cd9c7fa8baa4f314363a`. |
| [`feat/archived-sap-report-viewer-20261129`](https://github.com/schieskejulia-collab/petraplan/tree/feat/archived-sap-report-viewer-20261129) | Mobile Ansicht archivierter SAP-Prüfberichte. Eingesehen: `ab3ad42bcd94f2573a45fec69648ff3c797730f4`. |
| [`feat/transfer-evidence-20261129`](https://github.com/schieskejulia-collab/petraplan/tree/feat/transfer-evidence-20261129) | Transferjournal und kontrollierter lesender Auftrags-Testweg. Eingesehen: `cb79d1d0c110e40f49cd6e5cc0182e087fdf1a6a`. |

Der lokale SAP-Snapshot-Adapter mit **54 neuen SAP-Prüfungen und 217 bestehenden Brückentests** ist zusätzlich als [Arbeitsprobe mit archiviertem Testprotokoll](https://entknotungs-check.schieskejulia.chatgpt.site/nachweise/Julia_Schieske_Arbeitsprobe_SAP.pdf) dokumentiert. Diese 271 lokalen Prüfungen belegen weder eine Live-SAP-Anbindung noch, dass der Adapter in `main` enthalten ist.

## Prüfungen, die man nachlesen kann

- **Rechnungs- und Dublettenweg:** Der [Nachweis vom 28.11.2026](https://github.com/schieskejulia-collab/petraplan/blob/fbd0811626ca9f50d542cd9c7fa8baa4f314363a/docs/verification/2026-11-28-invoice-enforcement/README.md) dokumentiert lokale Tests und zehn zusätzliche Browserbedingungen. Die [CI-Zuordnung in PR #66](https://github.com/schieskejulia-collab/petraplan/pull/66) enthält die Prüfläufe zu API/Mobile, PostgreSQL mit getrennten Verbindungen sowie Rechnung und Worker-Container.
- **Mobile Berichtsnavigation:** [38 dokumentierte Bedienbedingungen](https://github.com/schieskejulia-collab/petraplan/blob/ab3ad42bcd94f2573a45fec69648ff3c797730f4/docs/verification/2026-11-29-archived-report-viewer/progressive-disclosure/README.md), unter anderem bei 390 × 844 und 320 × 740. Originalwerte, doppelte Köpfe und einzelne Fundstellen bleiben zugänglich.
- **Freigabe- und Berechtigungsgrenzen:** [Dokumentation zur Belegprüfung](https://github.com/schieskejulia-collab/petraplan/blob/fbd0811626ca9f50d542cd9c7fa8baa4f314363a/docs/semantic-evidence-verification-boundary.md) trennt erklärte Herkunft, verifizierte Originalbytes und fachlich geprüfte Bedeutung. Ein Hash bestätigt Byte-Identität, nicht automatisch Bedeutung oder Autorität.

Prüfzahlen gehören immer zum genannten Stand und Umfang. Sie werden hier nicht zu einer pauschalen Gesamtzahl oder Produktzertifizierung addiert. Die PDF-Arbeitsproben zeigen eingefrorene frühere Stände; für spätere Ergänzungen gelten die verlinkten Quellstände und Prüfberichte.

## Architektur und lokaler Einstieg

Der betrachtete Integrationsstand verwendet **TypeScript/Node.js**, **React/Vite**, **PostgreSQL/Supabase** und **Python** für Dokumenten- und Rechnungsprüfungen. KoSIT- und OCR-Ressourcen sind gesonderte Bestandteile des Rechnungs-Testwegs.

| Verzeichnis im Integrationszweig | Aufgabe |
| --- | --- |
| `api-server/` und `api/` | Backend-Dienste und API-Einstiege |
| `frontend/mobile-app/` | Mobile Oberfläche und Brückenmodule |
| `backend/` | Python-Prüfungen und Rechnungslogik |
| `supabase/` und `db/` | Datenbankverträge und Migrationen |
| `scripts/` | Abgegrenzte Auswertungen und Prüfwerkzeuge |
| `docs/verification/` | Prüfberichte und reproduzierbare Nachweise |
| `.github/workflows/` | Automatisierte Prüfabläufe |

Für die API-Grundtests im Integrationszweig, entsprechend dem Node-24-Stand der CI:

```sh
git clone https://github.com/schieskejulia-collab/petraplan.git
cd petraplan
git switch integration/truth-chain-52-53-54
npm ci
npm test
npm run test:decision-integrity
```

Für die Oberfläche anschließend in `frontend/mobile-app`: `npm ci`, `npm run typecheck` und `npm run build`. Die zusätzliche Kompilierung der Brückenmodule und ihre Node-Tests stehen in der [CI-Konfiguration dieses Stands](https://github.com/schieskejulia-collab/petraplan/blob/fbd0811626ca9f50d542cd9c7fa8baa4f314363a/.github/workflows/ci.yml).

Die vollständige Rechnungsstrecke braucht passende Testressourcen und ein dazugehöriges Datenbankschema. Dafür gilt das [Rechnungs-Test-Runbook](https://github.com/schieskejulia-collab/petraplan/blob/fbd0811626ca9f50d542cd9c7fa8baa4f314363a/docs/invoice-hosted-test-runbook.md); die obigen Befehle sind keine Betriebs- oder Migrationsanleitung.

## Entwicklungsgrenzen

PetraPlan ist ein Entwicklungsprojekt mit abgegrenzten Modul-, Integrations-, Browser- und Datenbanknachweisen. Die gehostete Gesamtabnahme mit echtem Login, installiertem Schema und bereitgestelltem Worker bleibt offen. Der Rechnungs-Pilot verwendet projektweite Rollen; Mandantentrennung ist dort noch nicht implementiert.

Auch ein vollständig empfangener Stream oder passender Seitenzähler beweist keine universelle ERP-Vollständigkeit. Das Transferjournal ist kein absturzfestes Audit-Log. Der kontrollierte HTTPS-Testweg ist keine produktiv abgenommene Kundenanbindung. Die jeweiligen offenen Voraussetzungen stehen bei den Modulen.

## Über die Entwicklung

Ich bin **Julia Schieske**, ausgebildete Sozialassistentin. Mein Weg in die Technik begann mit der Faszination dafür, wie Systeme funktionieren, und dem Willen, sie zu verstehen. Systemarchitektur, Automatisierung und Prozessanalyse habe ich mir durch eigene Projekte und technische Dokumentation erarbeitet. PetraPlan entsteht mit Unterstützung durch KI-Werkzeuge.

Mila und die frühe Legacy-Brückenidee gehören zur Entstehungsgeschichte dieses Repositorys. Der heutige Schwerpunkt von PetraPlan ist die nachvollziehbare Prüfung von Datenwegen und Entscheidungen.

## Kontakt

Für Fragen zu PetraPlan, Projektanfragen oder eine berufliche Zusammenarbeit erreichst du mich hier:

- **Website und Kontakt:** [Julia Schieske – System- und Datenflussanalyse](https://entknotungs-check.schieskejulia.chatgpt.site/#kontakt)
- **LinkedIn:** [Julia Schieske](https://de.linkedin.com/in/julia-schieske-9a6720402)
- **Arbeitsproben:** [PDFs und Prüfbelege](https://entknotungs-check.schieskejulia.chatgpt.site/#arbeitsproben)

> Jede Schicht darf nur das behaupten, wofür sie selbst Evidence besitzt.

Dokumentationsstand: 30.11.2026. Die verlinkten Nachweise behalten ihre eigenen Prüfzeitpunkte.
