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
keine persistente Branchenzuordnung. CSV/TXT/XLSX sind dort ausdrücklich
als lokale Entwicklerprüfung markiert, nicht als Browserimport.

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

Nächste Voraussetzung für Browser-CSV/XLSX: geprüfter lokaler/isolierter
Ausführungspfad, ohne neue Tabellenparser im Client. Keine Freischaltung
persistenter APIs, Migration, Produktionsbereitstellung oder Zusatzkosten.
