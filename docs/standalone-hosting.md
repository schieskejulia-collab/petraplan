# PetraPlan — eigenständige gehostete Brücke (31.12.2026)

Diese Strecke gehört ausschließlich zum Repository **petraplan**. Mila bleibt
unverändert. Ausgangspunkt: `integration/truth-chain-52-53-54` bei
`e9c10290e3c50e88d48ce87e55415eefeedd834a`. Die separaten SAP-, Henoch-
und Rechnungs-Holdout-PRs werden nicht ungeprüft zusammengeführt.

## Deployment

- Netlify: eigenes Projekt (kein vorhandenes Mila-Projekt umhängen),
  Repository petraplan, Branch `deployment/petraplan-standalone`, Root als
  Base. `netlify.toml` baut das bestehende Frontend. Die Function bindet die
  bestehenden API-Dateien ein; keine fachliche Logik dupliziert.
- Standardmodus: **gesperrte Datenbank-API**. Ausschließlich der im Code
  gepinnte Northwind-Snapshot und dessen Source-Metadaten sind öffentlich
  lesbar. Keine Kundendaten, keine Freigaben. `/api/hosting/readiness`
  meldet Konfiguration, nie eine erfolgreiche E2E-Abnahme.
- Nicht vor geprüfter Schema-, Rechte- und Laufzeitabnahme setzen:
  `PETRAPLAN_HOSTED_DB_MODE=pilot`, `PETRAPLAN_HOSTED_ORIGIN` = exakte stabile
  HTTPS-Site-Origin; `PETRAPLAN_HOSTED_PILOT_UIDS` = explizit erlaubte
  vorhandene Nutzer-UUIDs. Anwendung prüft aktiven Bridge-Role-Eintrag,
  Project-URL, Origin und Pilotliste vor Übergabe an die bestehenden Gates.
  Kein Mandantentrennungsversprechen. Keine Kundendaten in dieser Pilotphase.
- `SUPABASE_URL=https://yxhllviostywckxoehgf.supabase.co` und existierenden
  Server-Key ausschließlich in geschützten Runtime-Variablen konfigurieren.
  Keine Schlüssel in Git, Build-Logs oder Frontend. Die stabile Netlify-
  Origin plus `/translator` explizit in Supabase Auth freigeben, bestehende
  Rücksprungadresse bis zur tatsächlichen Ablösung erhalten; keine Wildcards.
- Der originale Rechnungsworker bleibt das Docker-Image aus
  `scripts/invoice-worker/Dockerfile`. Das bestehende Runbook
  `docs/invoice-hosted-test-runbook.md` beschreibt gepinnte KoSIT-Ressourcen,
  OCR, Token, HTTPS, Testfälle. Supabase Compute ist für das Originalprojekt
  am Stichtag nicht zugänglich. Netlify Functions ersetzen weder Java/Python
  noch dauerhafte Dateisystem-Checkpoints. Der Docker-Build enthält die manifestgeprüften Regeln ohne externes Volume.
  Die getrennte Laufzeit ist noch zu wählen; keine temporäre Tunnel-Lösung
  als Produktion. Der CI-Test mit 512 MiB RAM und Warm-Request-Zeitbudget
  beweist keine tatsächliche Cloud-Kapazität oder Cold-Start-Zeit.
  Netlify-Request-/Response- und Zeitschranken am realen Worker messen.
  Die Transport-Schicht begrenzt JSON auf etwa 4 MiB (ca. 3 MiB Original);
  für größere oder langlaufende Prüfungen ist vor Freigabe ein geeigneter
  persistenter Worker/API-Transport nötig.
- Die Dateisystem-Checkpoint-Pfade der kontrollierten Order-Reads nicht auf
  flüchtigem Funktionsspeicher aktivieren. Vor Freigabe dauerhafte Speicherung
  nachweisen. Alle Produktiv-/Testschalter bleiben standardmäßig aus.

## Originaldatenbank, Ist-Befund

Projekt petraplan `yxhllviostywckxoehgf`: Healthy, Region West EU, Free.
Im read-only Dashboard am 31.12.2026: 41 öffentliche Tabellen/Views,
38 angewandte Migrationen, letzte `20261006145130 claim_check_requirements`.
Kein Datensatz und keine Auth-Rolle verändert. Das Dashboard zeigte keine
Backups. Von den 13 Tabellen/RLS-Prüfpunkten des ursprünglichen
Rechnungs-Preflights sind 10 vorhanden mit RLS, drei fehlen bzw. sind nicht
als vorhanden mit RLS nachgewiesen. Von 17 erwarteten Invoice-/Review-RPC-
Namen sind drei vorhanden (claims_after_validation, claims_basis,
release_case), 14 nicht vorhanden. Gleicher Name beweist keine
Definitionsgleichheit. Governance-/Prüfplanmigrationen haben drei
abweichende historische Versionsnummern; keine Wiederholung der Gesamt-
Migrationshistorie.

`scripts/verification/hosted-schema-manifest.json` bindet zehn spätere
Migrationskandidaten an die originalen Git-Blobs. Es ist **keine
Ausführungsfreigabe**. `hosted-petraplan-readiness.sql` inventarisiert
zusätzliche Evidence-/Dublettenobjekte, fehlende RLS, Trigger und
Ausführungsrechte nur über den Katalog. Vor DDL: Definitionsvergleich
inklusive Signaturen und historischer Namen, reproduzierbare Probe auf
isoliertem Schema mit fiktiven Fällen, Sicherung und ausdrückliche
Freigabe für den Originalbestand. Keine Bestandsdatenbank klonen.
Die zwei umbenannten inneren Dublettenfunktionen dürfen auch für
service_role nicht direkt ausführbar sein.

## Nachtrag am 01.01.2027

Die zehn gepinnten Migrationen sind nach verschlüsselter Sicherung und
isoliertem Restore-Test laut Ausführungsbericht in einer gemeinsamen
Transaktion angewendet worden. Das Dashboard bestätigte alle zehn Versionen
und Namen unabhängig. Laut Ausführungsbericht blieben 3.994 Datenzeilen
erhalten (41 → 49 public-Tabellen, 38 → 48 Historieneinträge). Der
[Nachweis im PR #79](https://github.com/schieskejulia-collab/petraplan/pull/79#issuecomment-8258007876)
unterscheidet Bericht und direkte Verifikation. Keine Freigabe zur Produktion.

## Abnahme (offen, nicht als bestanden behaupten)

1. Build und tatsächliche HTTPS-URL, Northwind 830/2155/91,
   Detailpfad und Sperrstatus der DB-API prüfen.
2. Versioniertes Migrationspaket gegen Zielkatalog bewerten; nur notwendige
   Änderungen nach vorgenanntem Verfahren durchführen.
3. Separaten Worker mit gepinnten Ressourcen betreiben und echte XML/PDF
   vollständig prüfen. Fehler, Timeout und geänderte Bytes dürfen keine
   falsche Freigabe erzeugen.
4. Anmeldung, fremde/fehlende Rolle, fiktive Fall-IDs, Review, Freigabe,
   alte Fassung, Widerruf, Ausnahme und Dublette anhand des Original-
   Runbooks testen. SAP/Henoch erst auf explizit geprüftem Branch.
5. Commit, Regelstand, Hash, Snapshot, Validierung, Akteur und Entscheidung
   sichern. Erst dann alte Vercel-Integration entfernen; keine voreilige
   Ablösung von bestehenden URLs oder Daten.
