# Erster einzelner SAP-Auftrag: begrenzte Beobachtung

Dieser Schritt bindet den Leser an die vollständig verglichene Live-Metadatenfassung
`8806ce73bb22dfa48b305a122fc305bb5d16098723278e61be085278046ddf2d`.
Der bisherige Katalog behält seine ursprüngliche Identität und Prüfsumme.
Der öffentliche Metadatenvergleich wird zusätzlich per SHA-256 im Laufprofil
gebunden. Die Erweiterungspolitik lautet ausdrücklich:
`preserve_unmodelled_block_canonical`. Zusatzfelder bleiben mit Originalwerten
und Fundstellen erhalten; sie werden nicht fachlich interpretiert oder freigegeben.

## Exakter Umfang

`scripts/sap-one-order-read.mjs` prüft zuerst per GET die aktuellen Metadaten.
Bei abweichender Prüfsumme entsteht `REVIEWED_METADATA_CHANGED`; es folgt kein
Auftragsabruf. Bei passender Fassung wird ausschließlich Auftrag `1` über seine
Einzeladresse mit `$expand=to_Item` gelesen. Keine breite Sammlung, zusätzliche
Preisabfrage, Massensuche, Änderung oder automatische Alternative wird ausgeführt.

Der bestehende Belegleser erhält dafür den Modus `expanded_single`. Die originale
Antwort unter `/d` bleibt im Empfangsbeleg erhalten. Eine abgeleitete Kopfsammlung
wird für den Adapter gebildet, mit den beleggebundenen Originaladressen `/d` und
`/d/to_Item/results/i`. Werte werden nicht geändert. Falscher Auftrag, doppelte
Positionsschlüssel, falscher Elternschlüssel, widersprüchlicher Count,
eingebettete Folgeseite und uneindeutige Antwortformen ergeben keinen signierten
Erfolg. Es gibt keine stille Ersetzung einer früheren eingebetteten Liste.

Der neue Modus besitzt bewusst keine akzeptierte Datenstandgarantie. Selbst
eine frühere `atomic_expansion`- oder Snapshot-Header-Konfiguration öffnet für
diesen Modus noch keinen Betragsvergleich. Die bestehenden beiden Modi behalten
ihre bisherige Prüfsemantik. Das Laufprofil nutzt `consistency: unproven`.
Ein erfolgreicher abgeschlossener Abruf bleibt damit `retrieval_closed` und
`amountComparison: not_comparable`.

## Herkunft und Grenzen der Signatur

Der kontrollierte Runner erzeugt einen nicht exportierbaren Ed25519-Schlüssel
für diesen einen Lauf. Seine öffentliche Hälfte und das im Quellcode konfigurierte
Profil werden innerhalb desselben Jobs für eine Verifikations-Gegenprüfung
registriert. Hochgeladene Keys oder Profile werden nicht als vertrauenswürdig
angenommen. Die Metadatenbindung ist eine vor dem Lesen geprüfte Voraussetzung
des vertrauenswürdigen Aufrufers; die Metadaten und ihr Hash bleiben zusätzlich
im privaten Paket. Das ist keine neue automatische Metadatenprüfung im generischen
Belegverifizierer.

Die Signatur und Gegenprüfung heißen ausdrücklich `run_local_self_check`.
Sie sind keine SAP-Signatur, keine unabhängige Abnahme und kein produktiv
bereitgestellter dauerhaft akzeptierter Leserschlüssel. Der öffentliche
Schlüsselfingerprint im sichtbaren Laufbericht ist separat mit dem verschlüsselten
Paket zu vergleichen; ein beigelegter öffentlicher Schlüssel wird beim späteren
Import nicht automatisch zu einer Freigabeautorität.

Die Belegfrische beträgt fünf Minuten. Eine spätere historische Prüfung kann
Signatur und Hashbindungen kontrollieren; sie erzeugt daraus kein frisches
Laufzeit-Handle und keinen dauerhaft gültigen Vollständigkeitsnachweis.

## Private Erfassung und sichtbarer Bericht

Das verschlüsselte Paket enthält Metadaten, Empfangsantworten, Profil,
öffentlichen Leserschlüssel, signierten Capture, Adapterbeobachtungen und Status.
Es nutzt einen eigenen Verschlüsselungszweck `private_sap_order_capture_v1`;
Metadaten- und Auftragspakete können nicht verwechselt werden. Der private
Empfängerschlüssel bleibt außerhalb von Repository und GitHub. Das entschlüsselte
Paket muss anschließend privat gesichert werden. Das serialisierte private Paket
ist auf 14 MB begrenzt; ein größeres Ergebnis wird mit `PRIVATE_CAPTURE_LIMIT`
abgebrochen und nicht stillschweigend gekürzt.

Der öffentliche Bericht enthält nur Status, feste Fehlercodes, Anzahlen,
Prüfsummen und Grenzen. Es werden keine Kundendaten, Beträge, Mengen,
Zusatzfeldnamen oder deren Werte veröffentlicht. Erfolgreich empfangene
Rohantworten bleiben bei einem blockierten Prüfresultat ebenfalls verschlüsselt
erhalten. Strukturfehler führen zu `SOURCE_STRUCTURE_BLOCKED`, nicht zu einer
Freigabe. Unbekannte Felder bleiben als Kataloggrenze erkennbar.

`semanticMapping: UNRESOLVED`, `canonicalUseBlocked: true`,
`releaseAuthority: none`, `writePolicy: forbidden` bleiben bestehen.
Ein grüner Beobachtungslauf bestätigt eine erfolgreiche technische Erfassung
und die angegebenen Gegenprüfungen, keine fachliche Richtigkeit des Auftrags.

Der GitHub-Workflow ist auf den Arbeitsbranch und die zwei expliziten Startdateien
begrenzt; das Secret wird nur im lesenden Node-Schritt verwendet. Kompilierung
und Artefaktübertragung erhalten keinen SAP-Key. Keine Integration nach `main`
oder gehostete Bereitstellung ist für diesen begrenzten Prüflauf erforderlich.

## Prüfen

```sh
cd frontend/mobile-app
npm run test:sap
```

Die neuen Gegenproben prüfen Originaladressen, Zusatzfelderhaltung, unveränderte
Freigabegrenzen, eine nicht übertragbare alte Atomizitätsannahme, Folgeseiten,
falschen Auftrag, doppelte Positionsschlüssel und Metadatenänderung vor dem
ersten Auftragsrequest. Alle lokalen Antworten sind konstruiert. Ein echter
Lauf ist separat mit Commit, Job, Artefakt und privaten Originalen festzuhalten.

## Beobachteter erster Lauf

Der [gezielte Sandbox-Lauf](https://github.com/schieskejulia-collab/petraplan/actions/runs/47201186600)
auf Code-Commit `2444e7009726a6b0f6e4e9f80cb802e256d4801b` war erfolgreich.
Es gab genau zwei erfolgreiche HTTP-Antworten: Metadaten und Einzelauftrag mit
eingebetteten Positionen. Beobachtet wurden ein Kopf und eine Position. Die
geprüfte Metadatenfassung passte; Strukturprüfung und Originalerhaltung bestanden.
Es wurden keine weitere Aufträge oder Preisbedingungen gelesen.

Der [öffentliche Befund](evidence/sap-one-order-observation-2026-12-03.json) enthält
keine Mengen, Beträge, Kundendaten oder Zusatzfeldwerte. Der vollständige private
Beleg und Ergebnisbericht sind gesichert. Nach der privaten Entschlüsselung wurden
Artefakthash, Empfängerbindung, GCM-Authentisierung, Gesamtpakethash, der separat
veröffentlichte öffentliche Leserschlüsselfingerprint, Signatur und Antwort-Hashes
nachgeprüft. Auftrag/Elternschlüssel und die unveränderten Originalwerte der Position
wurden ebenfalls nachgeprüft. Das ist eine historische Gegenprüfung desselben
Belegpakets, keine neue frische Grant-Erteilung oder unabhängige Blindabnahme.

Vier Adaptermeldungen bleiben: einmal `SEMANTIC_MAPPING_UNCONFIRMED`, zweimal
`FIELD_ABSENT_FROM_CATALOGUE` und einmal `SNAPSHOT_CONSISTENCY_UNPROVEN`.
Sie sind keine vier nachgewiesenen Geschäftsfehler. Zwei Zusatzfeldbeobachtungen
bleiben mit Originalwerten erhalten. Die Freigabegrenzen gelten unverändert:
`retrieval_closed`, `not_comparable`, `UNRESOLVED`, `none`, `forbidden`.

Der Abruf hat keinen unabhängigen Sollbestand oder eine physische Liefermenge
bewiesen. Das beobachtete Fehlen eines Folgelinks unter dem konfigurierten
OData-Vertrag ist kein Nachweis unsichtbarer Datensätze im gesamten Backend.
Die offene Datenstandregel wird nicht aus der einen Antwort oder einem Kopf-ETag
erfunden. Der nächste fachliche Schritt sind gesonderte Konditionsbelege für die
beobachtete Position und die ausdrückliche Prüfung der Preisregeln.
