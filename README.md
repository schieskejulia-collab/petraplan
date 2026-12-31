# PetraPlan – Die eigenständige Legacy-Brücke

PetraPlan liest Daten aus unterschiedlichen Systemen, hält Originale und
Zuordnungen auseinander, prüft Belege und Regeln und bindet Änderungen bzw.
Freigaben an nachvollziehbare Entscheidungen. PetraPlan ist **nicht Mila**.

## Start

- **[PetraPlan öffnen](https://petraplan-bridge.netlify.app/)** – alle vorhandenen Oberflächen an einem Einstieg.
- **[Projektlandkarte](docs/projektlandkarte.md)** – Module, Nachweise, Entwicklungszweige und Integrationsstand.
- [Hosting und sichere Abnahme](docs/standalone-hosting.md) – Originaldatenbank, Worker, Rollen und Live-Tests.

## Was gehört wohin?

| Bereich | Einstieg |
| --- | --- |
| App, Aufträge, Fälle, Prüfberichte | [Frontend](frontend/mobile-app/) |
| API, Herkunft, Prüf-/Freigabelogik | [API](api/) · [Services](api-server/src/services/) |
| Quellen und Formatadapter | [Backend-Ingestion](backend/ingestion/) |
| Referenzdaten | [Northwind](api-server/src/services/pinnedNorthwind.ts) |
| E-Rechnung, KoSIT, PDF, OCR | [Rechnungsvertrag](docs/invoice-contract.md) · [Worker](scripts/invoice-worker/) |
| Dubletten, Ausnahme, Freigabe | [Rechnungsteststrecke](docs/invoice-hosted-test-runbook.md) · [Dubletten](docs/invoice-duplicate-enforcement-design.md) |
| TEI/XML, Quellenanker, Export | [Henoch-Adapter](docs/tei-snapshot-adapter.md) |
| SAP, EDIFACT, N64, weitere Beweise | [Projektlandkarte](docs/projektlandkarte.md) |
| Datenbankregeln | [Migrationen](supabase/migrations/) |
| Wiederholbare Prüfungen | [Tests](tests/) · [Workflows](.github/workflows/) |

## Aktueller Betrieb

Eigenständiges Hosting auf Netlify über `deployment/petraplan-standalone`.
Die vorherige Integrationsbasis ist `integration/truth-chain-52-53-54`.
Die öffentliche Northwind-Referenz sowie lokale Berichtsansichten sind
zugänglich. Persistente APIs bleiben bis zur Schema- und Rollenabnahme
gesperrt. Der Docker-Rechnungsworker ist noch nicht im Live-Betrieb.

Kein Vercel-Upgrade erforderlich für diese Hostingstrecke. Die ursprüngliche
Supabase-Datenbank bleibt erhalten. Der alte Projektentwurf ist als
[historischer Projektentwurf](docs/history/initial-project-idea.md) archiviert,
nicht Beschreibung des heutigen Funktionsstands.
