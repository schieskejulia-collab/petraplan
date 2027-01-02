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
| Branchenprofile und lokaler Tabellenprüfpfad | [Gemeinsamer Eingang](docs/industry-tabular-intake.md) |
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
zugänglich. Am 01.01.2027 wurden nach Sicherung und Restore-Probe die zehn
geprüften Migrationen angewendet; alle zehn Historieneinträge am Original
wurden im Supabase-Dashboard unabhängig bestätigt. Persistente APIs bleiben
bis zur Rollen- und Laufzeitabnahme gesperrt. Der Docker-Rechnungsworker ist
für ein eigenständiges Image vorbereitet; sein Live-Betrieb ist noch nicht
nachgewiesen. [Sicherungs- und Migrationsnachweis](https://github.com/schieskejulia-collab/petraplan/pull/79#issuecomment-8258007876).

Kein Vercel-Upgrade erforderlich für diese Hostingstrecke. Die ursprüngliche
Supabase-Datenbank bleibt erhalten. Der alte Projektentwurf ist als
[historischer Projektentwurf](docs/history/initial-project-idea.md) archiviert,
nicht Beschreibung des heutigen Funktionsstands.
