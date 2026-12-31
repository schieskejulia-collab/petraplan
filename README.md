# PetraPlan – Die eigenständige Legacy-Brücke

PetraPlan ist die Prüf- und Übersetzungsbrücke zwischen Systemen: Daten
werden nachvollziehbar gelesen, ihre Herkunft und Widersprüche geprüft,
und Entscheidungen an Belege, Fassungen und menschliche Freigaben gebunden.
Die ursprüngliche Datenbank bleibt bestehen. Dieses Repository ist nicht
die separate Mila-Finanzassistent-App.

## Wo finde ich was?

| Bereich | Einstieg |
| --- | --- |
| Bestehende Benutzeroberfläche | [Frontend](frontend/mobile-app/) |
| API und fachliche Prüfungen | [API](api/) · [Services](api-server/src/services/) |
| Nachvollziehbare Datenbankregeln | [Migrationen](supabase/migrations/) |
| Originaler Northwind-Beweis | [Pinned Reader](api-server/src/services/pinnedNorthwind.ts) |
| Rechnungsprüfungen (XML/PDF, KoSIT, OCR) | [Vertrag](docs/invoice-contract.md) · [Worker](scripts/invoice-worker/) |
| Abnahme, Freigaben und Dubletten | [Rechnungsteststrecke](docs/invoice-hosted-test-runbook.md) · [Dubletten](docs/invoice-duplicate-enforcement-design.md) |
| Eigenständiges Hosting | [Deployment-Stand und offene Abnahme](docs/standalone-hosting.md) |
| Wiederholbare Tests | [.github/workflows](.github/workflows/) |

**Stand 31.12.2026:** Die maßgebliche Basis ist
`integration/truth-chain-52-53-54`. Der eigenständige Hosting-Zweig
`deployment/petraplan-standalone` verwendet dieselben API-Handler.
Der originale Supabase-Bestand ist erreichbar; fehlende spätere
Datenbankfunktionen, ein dauerhaft erreichbarer Rechnungsworker und
die echte Live-End-to-End-Abnahme sind noch offen. SAP, Henoch und
weitere offene PRs sind getrennte Entwicklungsstände, keine bereits
bereitgestellten Funktionen.

## Historische Projektidee (unverändert zur Einordnung)

Mila – Die Legacy‑Brücke (MVP)

„Die ‚Mila – Legacy‑Brücke‘ soll die Lücke schließen, indem sie eine intelligente Schnittstelle zwischen alten und neuen Welten schafft.“

---

📌 Überblick

Mila ist eine KI‑gestützte Middleware, die Daten aus stabilen Legacy‑Systemen analysiert, strukturiert und automatisch in mobile Mini‑Apps überführt.
Ziel: Legacy nutzen, ohne Legacy anfassen zu müssen.

Viele KMU arbeiten mit Systemen, die zuverlässig laufen, aber:

• nicht mobil zugänglich sind
• schwer integrierbar sind
• kaum noch Entwickler haben
• wertvolle Daten in Silos einschließen


Mila erschließt diesen verborgenen Wert und macht ihn mobil nutzbar.

---

✨ Features (MVP)

🔍 Daten-Ingestion & Interpretation

• Upload von CSV, Excel, Textdateien oder Screenshots
• KI erkennt Spalten, Muster, Beziehungen
• Automatische Schema‑Erstellung
• Kontext‑Erkennung (z. B. Schichtplan, Inventar, Kundenliste)


📱 Mobile‑First App‑Generierung


✏️ Einfache Daten‑Interaktion (MVP‑Erweiterung)

• Basis‑Dateneingabe in der mobilen App
• Speicherung in einer Zwischenschicht
• Manueller CSV‑Export zurück ins Legacy‑System


---

🧠 Architektur

Legacy-Daten → KI-Analyse → Datenmodell → Mobile Mini-App


Frontend

• No‑Code/Low‑Code (Jotform Apps)


Backend / Middleware

• KI‑Services (OpenAI)
• Integrationsplattform (Pipedream, Make, Zapier)


Temporäre Datenbank

• Airtable oder Google Sheets


---

💼 Use Cases

• Außendienst: Schichtpläne mobil einsehen
• Lager: Bestände prüfen
• Kundenservice: Kundendaten unterwegs abrufen
• KMU: Alte Systeme mobil nutzbar machen, ohne Migration


---

💰 Monetarisierung (MVP‑Phase)

• Kostenlose Analyse: Upload + Potenzialbericht
• Einmalzahlung: Synchronisation, mehrere Apps, erweiterte Automatisierungen, slles gesteuert mit einem Genehmigungs-hebel für volle kontrolle


---

📈 Vorteile

• Keine Änderungen am Legacy‑System
• Schnell einsatzbereit
• Kosteneffizient
• Zukunftssicher erweiterbar

📂 Projektstruktur

/mila-legacy-bridge
│
├── /docs
│   └── mvp-konzept.pdf
│
├── /backend
│   └── ingestion/
│   └── interpretation/
│
├── /frontend
│   └── mobile-app/
│
├── /examples
│   └── legacy-datasets/
│
└── README.md


📚 Quellen

„Die KI-Engine analysiert die hochgeladenen Daten, erkennt Muster, identifiziert Spaltenüberschriften…“
„Basierend auf der KI-Interpretation generiert die ‚Mila – Legacy-Brücke‘ automatisch eine mobile App…“

(Alle Referenzen stammen aus dem Originaldokument.)


