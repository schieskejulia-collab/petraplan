# Branchenübergreifender Eingang (02.01.2027)

## Wiederverwendung und Grenzen

Die zehn Branchenprofile kommen unverändert aus
`python-backend/app/industry.py` (Mila-Altbestand im PetraPlan-Repository).
`scripts/verification/generate-industry-catalog.py` erzeugt daraus die
versionierte UI-/CLI-Projektion; CI prüft die exakte Übereinstimmung. Die
typischen Schnittstellen sind **Hinweise**, keine verbundenen Systeme.
Auswahl ist ausdrücklicher Benutzerkontext, keine Erkennung von Fachlogik,
kein Mandant, kein Berechtigungsnachweis. Dieselben Daten benutzen in jeder
Branche denselben Adapter und dieselbe gesperrte Beobachtungsgrenze.

Die bestehende Seite /sources zeigt jetzt den Branchenkontext und die
wirklichen Datenwege mit deren Grenzen. Sie benutzt die unveränderten
SAP-/EDIFACT-Adapter, Northwind/Auftragsübersetzer und den bereits vorhandenen
geschützten Rechnungseingang. Keine neue Route oder Serverzuordnung,
kein automatischer Aufruf von /api/industry, kein Upload durch die Auswahl,
keine persistente Branchenzuordnung. CSV/TXT/XLSX waren in diesem ersten Schritt ausdrücklich als lokale Entwicklerprüfung markiert. Der nachfolgende Abschnitt beschreibt die browserfähige Weiterführung.

Der ursprüngliche lokale Einstieg `backend/ingestion_main.py` war nicht
ausführbar: `load_excel.py` hatte eine ungültige Funktionsdefinition,
benutzte wie load_text den CSV-Leser; die alten Premium-/Approval-Module
enthalten lediglich Platzhalter. Die vorhandenen drei Ladepfade werden
repariert und bleiben an **einem** Einstieg. Es gibt keinen zweiten
Branchen-Importer. CSV und tabellarischer TXT benutzen denselben
Python-Standardbibliothek-Leser, XLSX verwendet gepinntes OpenPyXL.
Weder der alte N64-Service-Role-Log-Endpunkt noch KI-Analyse oder
generierte SQL-Befehle wurden reaktiviert. Das alte nicht lauffähige
DataFrame-Schema/Preview-Vertragsformat wird bewusst durch einen
Beobachtungsbericht ersetzt; kein aktiver API-Consumer angebunden.
Premium-Anforderung bleibt gesperrt mit approval_required=true.

## Lokal mit synthetischen Testdateien

```sh
python3 -m pip install -r backend/ingestion/requirements-tabular.txt
python3 scripts/verification/generate-industry-catalog.py --check
python3 -m backend.ingestion_main example.csv --industry handwerk --delimiter semicolon
python3 -m backend.ingestion_main example.xlsx --industry retail
python3 -m unittest backend.tests.test_tabular_ingestion -v
```

Dateien werden einmal begrenzt gelesen, SHA-256 auf Originalbytes.
Kein automatischer Header, keine NA-/Zahlen-/Datumsumwandlung für CSV,
kein Raten des Trennzeichens (Default Komma bzw. Tab für TXT).
Die Vorschau enthält physische Zeilen-/Spaltenpositionen, auch doppelte
Überschriften, leere Werte und unterschiedliche Zeilenbreiten.
XLSX wird als beschränkte ZIP/XML-Struktur vorgeprüft, dann gelesen.
Formeln bleiben Texte; numerische/Datum-Werte sind explizite
Parserbeobachtungen mit Formatcode, keine Zusicherung lexikalisch exakter
XML-Werte oder gerenderter Anzeige. Kein Nachrechnen, kein externes
Abrufen, kein Schreiben von Dateien, keine Veröffentlichung von
Kundenmaterial. .xls/.xlsm, aktive Inhalte, externe Beziehungen und
DTD/ENTITY werden abgelehnt. Kein vollständiger OOXML-Validator.
Grenzen: 1 MiB Datei, 8 MiB expandiertes XLSX, 256 Teile, 16 Tabellen,
2.000 Zeilen je Tabelle, 128 Spalten und 50.000 Zellen insgesamt;
Vorschau maximal 20 Zeilen pro Tabelle, Gesamtzählung bleibt sichtbar.
UTF-8 CSV/TXT; alte Encodings benötigen eine explizite spätere
verlustfreie Transferregel.

Alle Quellenidentitäts-, Fall-, Claim-, Entscheidungs- und Freigabe-
Flags bleiben geschlossen. Ein separater Cross-Language-Test vergleicht
in jedem Branchenprofil den CLI-Befund mit den **tatsächlichen** vorhandenen
SAP-/EDIFACT-Aufnahmegrenzen. Er erzeugt keine positive Autorität.
Die bestehenden CI-, Browser- und Datenbank-Gegenproben bleiben aktiv;
nur der einmalige SAP-Live-Lauf beim Erstellen des Integrationsbranches
ist nicht erneut auszuführen.

## Zweiter Schritt: dieselbe Python-Implementierung im Browser

Die vorhandene Quellenkarte nutzt jetzt eine dritte Formatwahl
CSV / TXT / XLSX. Die Branchenwahl wird als unverbindlicher Kontext
an denselben lokalen Python-Importer übergeben. Neue Branche, Leeren,
Abbrechen oder Verlassen des Panels beenden den Worker und löschen die
angezeigte Beobachtung. Kein serverseitiger Upload, kein API-Aufruf für
die Datei und keine lokale dauerhafte Ablage.

Der Build legt eine **gehashte, selbst gehostete Laufzeit** in
`frontend/mobile-app/public/tabular-runtime/314.0.8/` ab:
- gepinntes Pyodide 314.0.8 über separate npm-Lockdatei; gepinnte
  OpenPyXL- und et-xmlfile-Wheels mit SHA-256 im bestehenden
  Requirements-Vertrag;
- exakt die sechs bestehenden Projektdateien aus dem Importpfad
  (Einstieg, vier Module und generierter Branchenkatalog) und die
  zwei unveränderten Wheel-Inhalte in einem ZIP; Build-Manifest
  listet die Dateihashes. Keine Kopie von Server- oder KI-Code,
  keine Schlüssel, keine Original- oder Kundendaten.
- der Interpreter wird erst bei ausdrücklichem Start geladen
  (rund 14 MB statische Laufzeitdaten). Nur dieser Code wird von
  der eigenen App heruntergeladen; ausgewählte Datei und Kontext
  gehen ausschließlich in einen eigenen lokalen Web Worker.
  Die Python-Datei existiert nur im flüchtigen Worker-Dateisystem.
  Nach Abschluss/Abbruch wird der Worker beendet.
- SHA-256 der Eingangsbytes wird zusätzlich im Browser unabhängig
  berechnet; angezeigte Ergebnisdaten müssen exakt dieselbe
  Prüfsumme, Dateigröße, Format, Kontext und gesperrte Flags enthalten.

Kein zweiter CSV- oder Excel-Parser. Eine gemeinsame zusätzliche
Vorschaugrenze von 64 KiB JSON pro Blatt schützt beide Laufzeiten
auch vor stark expandierenden/breit formatierten Zellen. Vollständige
Zeilen-/Zellzählung bleibt im Bericht; nur Vorschau darf auslaufen.
Die Browseranzeige blättert die Spalten und begrenzt die sichtbaren
Feldtexte. Kein fachlich interpretierter Preis, kein Formelausführen,
keine bestätigte Quellenidentität; alte .xls/.xlsm weiterhin abgelehnt.

```sh
npm ci --prefix frontend/mobile-app
npm run build --prefix frontend/mobile-app
# oder npm run dev --prefix frontend/mobile-app (gleiche Build-Vorbereitung)
python -m tests.browser.test_tabular_worker
python tests/browser/test_local_source_intake.py
```

Der Browser-Gegenversuch vergleicht den **vollständigen** nativen
Python-Bericht mit dem tatsächlichen WebAssembly-Ausgang für CSV,
TXT und XLSX; prüft Originalbytes/Asset-Hashes, blockierte Dateien
und ausschließlich same-origin GET der Laufzeitressourcen.
Die mobile Browserprüfung übt die vorhandene React-Seite einschließlich
Branchenwechsel, Tabellenwahl, Abbruch, ausbleibende Fallanlage und
schmalen Ansichten aus. Dies ist ein Test in Chromium, keine Abnahme
auf einem physischen iPhone bzw. Safari, keine vollständige
Endpoint-/Browser-Sicherheitsauditierung. Die statischen Komponenten
sind bei einer späteren Webbereitstellung als App-Code für die Clients
abrufbar; sie enthalten keine privaten Testbelege oder Servergeheimnisse.
Keine Netzverbindung zu Kundenquellen, Freischaltung persistenter
APIs, Migration, Produktionsbereitstellung oder neue Hostingkosten.
