# Profilgebundene Auftragsprüfung: begrenzter Testkern

Der SAP-Snapshot-Adapter v1 bleibt unverändert. Seine fest eingebauten Feld- und
Metadatenregeln werden nicht abgeschaltet oder passend umgeschrieben. Der neue,
separate Node-Prüfkern liest unveränderte JSON-Collections mit einem ausdrücklich
gewählten Auftragsvertrag und eigenen Regelinstanzen. Die App-Ansicht aus PR #67,
E-Rechnungsweg, Datenbankentscheidungen und Freigaben werden nicht verändert.

## Drei getrennte Grundlagen

1. Ein Quellprofil benennt Collections, Schlüssel, Feldtypen, Pflichtfelder und
   die zu prüfende technische Beziehung. Es erklärt keine Statusbedeutung.
2. Regelinstanzen wählen aus einem endlichen Operatorumfang: Eindeutigkeit,
   Elternreferenz, Mindestzahl von Positionen, Preisrechnung, Kopfsumme,
   Währungsvergleich und ungeklärte Zulässigkeit negativer Beträge.
3. Ein Abrufprotokoll beschreibt den beobachteten Ausschnitt. Seine Zeilenanzahl,
   Gesamtanzahl, Folgeseite, Collection, Servicepfad, Filter und Sortierung werden
   mit den gelieferten Collections abgeglichen.

Feldnamen sind Konfiguration, nicht im Prüfkern festgelegte SAP-Namen. Die
Gegenprobe benennt Service, Collections, Schlüssel, Geld-, Mengen- und
Einheitenfelder um und führt dieselben Operatoren mit einem zweiten Profil aus.
Das ist eine Gegenprobe mit erfundenen Daten, kein Odoo-/ERP-Live-Nachweis.

## Profilwahl und Autorität

Die Registry wird durch Anwendungscode erzeugt und intern kopiert, validiert
und eingefroren. Die Anfrage darf nur eine vorhandene Profil-ID auswählen.
Inline-Profile und Regeln aus der Anfrage, unbekannte Profile und abweichende
Services führen zum Abbruch. Leere Regelkonfigurationen, unbekannte Operatoren
und unbrauchbare Profile werden nicht installiert. Es gibt keine dynamische
Codeauswertung, keine automatische Profilermittlung und keine Schema-Reparatur.

Diese erste Version akzeptiert ausschließlich Profile mit purpose=test-only.
Die synthetische Profildefinition liegt getrennt in profiles.mjs. Eine
Produktionsbestätigung, organisatorische Vollmacht oder Mandantentrennung wird
dadurch nicht behauptet. Für einen Produktweg müssen die vorhandenen
Authority-/Review-/Release-Bedingungen später ausdrücklich angeschlossen werden.
Eine bloße Profil-ID oder Evidence-Referenz verleiht keine fachliche Befugnis.

Profil-ID, Version, SHA-256 der kanonischen Profildefinition und SHA-256 der
tatsächlich gelesenen UTF-8-Eingaben stehen im Bericht und an jedem Einzelbefund.
Geänderte Regeln ändern den Hash auch bei versehentlich gleicher Versionsnummer.
Die Auswertung erzeugt keinen kanonischen Datensatz und besitzt weder Schreib-
noch Freigabeautorität. Null Befunde bedeutet lediglich null Befunde innerhalb
des gewählten Testprofils, keine vollständige fachliche Richtigkeit.

## Abdeckung bleibt bedingt

Die konsistente Snapshot-Sicht, ungefilterte Vollständigkeit und Bedeutung der
ASCII-Sortierung sind ausdrücklich im Testvertrag deklarierte Voraussetzungen.
Die Software prüft dazu passende Request- und Payloadmerkmale, hat aber keinen
authentifizierten Live-Abruf beobachtet. Daher tragen Collection- und
Auftragsabdeckung stets conditionalOnDeclaredCapture=true und
independentlyVerified=false; sourceIdentityVerified bleibt false.

Unter diesen Voraussetzungen gilt für eine vollständig gelieferte Collection:
gelieferte Zeilen einschließlich Dubletten gleich Gesamtanzahl, kein
Folgeseitenfeld, passendes ungefiltertes Abrufprotokoll. Für eine aufsteigend
sortierte erste Positionsseite bleibt die höchste gelieferte Auftragskennung
unvollständig; kleinere Kennungen sind im deklarierten Ausschnitt vollständig.
Größere Kennungen bleiben unbekannt. Keine fehlende Position wird daraus erfunden.

Sortierwiderspruch, Filter/Select, falsche Zähler, falscher Servicepfad, fehlende
Annahmen oder nicht eingeschlossene erfolgreiche Folgeseiten entziehen diese
Grundlage. Ein Aufrufer-Flag complete:true ändert daran nichts. Ungültige
Elternschlüssel oder Referenzen verhindern Folgebehauptungen zu Vollständigkeit
und Waisen. Der bisherige Einseitenvertrag wertet mehrere erfolgreiche Seiten weiterhin
nicht stillschweigend als vollständig. Der kontrollierte HTTPS-Testweg besitzt
dafür einen eigenen, bytegebundenen Seitenverbund: Originalseiten, Requests,
Hashes, Fortsetzungen und Gesamtzeilen werden gegen die Zusammenstellung geprüft.
Details stehen in [controlled-order-read.md](controlled-order-read.md). Die
eigentliche Pagination- und Snapshot-Garantie der Quelle bleibt separat zu belegen.

## Rechen- und Befundregeln

Dezimalwerte bleiben Originalstrings. Rechnen erfolgt mit BigInt-Brüchen, ohne
binäre Fließkommarechnung, Rundung, Wechselkurs oder implizite Einheitenumrechnung.
Eine Preisbasis 100 oder 1000 wird berücksichtigt. Verschiedene Einheiten sowie
ein Ergebnis mit nicht festgelegter Rundung bleiben jeweils unentscheidbar.
Geldwerte verschiedener Währungen werden nicht addiert. Kopfsummen verwenden
die gelieferten Positionsbeträge und nicht korrigierte Resultate der Preisprüfung.

Ungültige oder fehlende beteiligte Felder unterdrücken abhängige Prüfungen.
not_evaluated, undecidable, error und passed bleiben getrennte Zustände.
Doppelte Schlüssel werden weder dedupliziert noch anhand eines passenden
Betrags aufgelöst. Originalfelder einschließlich unbekannter Felder, null,
leerer Strings, Zahlen und Texte bleiben erhalten. Doppelte JSON-Objektmember
einschließlich unterschiedlich escapeter gleicher Namen werden vor Auswertung
zurückgewiesen, damit JSON.parse keine Daten still überschreibt.

## Interpretation des bekannten A-Vertrags, Version 2

Der Original-Erstlauf, A und B werden nicht geändert. Dieses Testprofil hält die
bereits diskutierten Klarstellungen ausdrücklich als neue Interpretation fest:

- R12: ein Befund pro Regel und Ort. R3 und R5 werden bei drei unvollständigen
  Aufträgen getrennt gezählt; das ergibt 26 statt 23 Einträge.
- R8: alle deklarierten Feldformate einschließlich OData-Datum werden geprüft.
- R3: Das Testprofil behält complete_scope_only bei, auch wenn an der höchsten
  gelieferten Nummer bereits eine Position beobachtet wurde. Der alternative
  Operatorparameter witness_suffices wird separat geprüft; er wird nicht
  stillschweigend zum ursprünglichen Testvertrag gemacht.
- Fundstellen: Geldbetrags- und Währungsbefunde nennen das betroffene Feld;
  Schlüsselkonflikte nennen alle beteiligten Zeilen. Genauere Feldadressen
  sind kein zusätzlicher Befund gegenüber einem Befund auf Datensatzebene.

A ist seit dem ersten Test bekannt. Jede Wiederholung ist eine Regression.
Die Operator- und Profilgegenproben sind ebenfalls keine blinde Fremdabnahme.

## CLI ohne Änderung am alten Bericht

Direkte Originaldateien:

    node scripts/profiled-order-review.mjs --headers heads.json --items items.json --scope scope.json --output new-review.json

Oder der gesicherte Erstbericht:

    node scripts/profiled-order-review.mjs --report frozen-adapter-result.json --expected-report-sha 4525a00f4cab9bfb6936e53989913d29dd211a20651fd55c474338a8fc9cdabf --output new-review.json

Im Archivmodus müssen die rekonstruierten drei JSON-Dateien exakt zu den
eingebetteten ursprünglichen Eingabeprüfsummen passen; andernfalls sind die
Originaldateien erforderlich. Die eingebetteten Prüfsummen allein beweisen
keine unabhängige Herkunft. Der optionale erwartete Archivhash ist eine
gesonderte Referenz, kein unabhängiger Zeitstempel.

Die CLI liest nur, dekodiert UTF-8 strikt und schreibt einen neuen Bericht mit
wx. Eingaben und vorhandene Berichte werden nicht überschrieben. Sie führt
keine Netzwerkabfrage und keine produktive Datenbankänderung aus. Bei
Vertragsproblemen ist der neue Bericht eingeschränkt und der Exitcode 2;
Datei-/Integritätsfehler brechen mit Exitcode 1 ab.

Die neue Berichtsversion ist bewusst kein archivierter SAP-v1-Adapterbericht.
Die bestehende App-Ansicht nimmt sie nicht still als kompatibel an. Anschluss
an die App, echten Eingang und authentifizierte Belegkette bleibt ein eigener
Schritt.

## Prüfung

Node-Tests importieren den tatsächlichen Prüfkern und verwenden Node-crypto
und URL. Sie prüfen die vier zuvor fehlenden Prüfklassen, Bedingungen gegen
falsche Entwarnungen, exakte Rechenfälle, ein umbenanntes Profil sowie die CLI
mit neuen temporären Dateien. Vorhandene mobile Tests laufen im selben
CI-Testschritt weiter. Originale SAP-Dateien, A und B werden nicht als öffentliche
Fixtures oder App-Assets hinzugefügt.

## Übertragung und Verarbeitung beobachten

Die CLI enthält nun tatsächliche lokale Empfangs- und Verarbeitungsnachweise
und schreibt zusätzlich einen separaten Transferbericht. Historische ERP-
Abrufzeiten bleiben unbewiesen. Vertrag, Fehlerpfade und Grenzen stehen in
[transfer-evidence.md](transfer-evidence.md).
