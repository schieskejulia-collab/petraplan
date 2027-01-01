# SAP-Positionsprüfung: F-19 und die Grenze der Rückwärtsrechnung

Diese lokale, optionale Prüfung setzt den ersten Arbeitsblock um: Eine bekannte
synthetische Position wird mit Originalwerten, Fundstellen und ausdrücklich
ausgewählter Preisregel geprüft. Sie ist noch keine SAP-Live-Anbindung,
unabhängige Mengenbestätigung oder Freigabe eines Auftrags.

## Kontrollfragen für die drei Kreise

| Kreis | Erste Kontrollfrage | Nötiger Beleg / Grenze |
| --- | --- | --- |
| A: Quelle und Identität | Welche Originalposition prüfen wir? | Quellreferenz, Quellbereich, JSON-Pointer und Auftrags-/Positionsschlüssel. Eine deklarierte Referenz authentifiziert die Quelle nicht. |
| B: Bedeutung und Regeln | Dürfen genau diese Felder mit dieser Preisbasis und Einheit verrechnet werden? | Ausdrücklicher Regelvertrag für den Quellbereich; Preisbasis und gleiche Einheiten müssen vorliegen. Eine Rundungsregel benötigt eine eigene Referenz. |
| C: Rechnung | Passt der Betrag unter diesen Regeln, und ist die Rückrechnung eindeutig? | Exakte Dezimalrechnung, getrennte Betrags- und Mengenbeobachtung; keine automatische Mengenänderung. |

Der Positionsprüfer bearbeitet Kreis C unter den deklarierten Voraussetzungen
aus B. Die vorhandenen Identitäts-, Katalog-, Vollständigkeits- und
Datenstandprüfungen bleiben eigene Bedingungen. Ein passender Betrag hebt
deren Sperren nicht auf.

## Regelvertrag

Unterstützt wird ausschließlich das einfache Modell

```text
Betrag = Menge × Preis / Preisbasis
```

Der Aufrufer muss `id: "quantity-times-price-over-basis-v1"`, eine nicht leere
Regelreferenz und den exakt passenden `sourceScope` übergeben. Ohne diese
Auswahl ergibt sich `POSITION_RULE_UNCONFIRMED`. Die Regel ist ausdrücklich
`caller_declared_not_authenticated`; die Referenz wird nicht extern geprüft.
Der aktuelle SAP-Katalog wird dadurch nicht um zusätzliche Preisfelder ergänzt.

Der begrenzte Eingabevertrag verlangt Zeichenketten: nicht negative Menge mit
höchstens drei Nachkommastellen, Preis und Betrag mit genau zwei
Nachkommastellen, positive ganzzahlige Preisbasis, identische Mengen- und
Preisbasiseinheiten sowie einen Währungscode aus drei Großbuchstaben.
Fehlende Preisbasis wird nie durch `1` ersetzt. Negative Preise/Beträge bleiben
wegen undokumentierter Geschäftssemantik ungeklärt. Rabatte, Zuschläge,
Steuern, Währungs- oder Einheitenumrechnungen sind nicht Teil dieses Modells.
Andere SAP-Preisformate benötigen einen eigenen bestätigten Vertrag.

Alle Rechenschritte verwenden `BigInt`-Brüche und skalierte Ganzzahlen.
Wenn das Ergebnis Bruchteile eines Cents enthält und keine Rundungsregel
deklariert ist, bleiben Betrags- und Rückwärtsprüfung `unproven` mit
`U_ROUNDING_UNDEFINED`. Ein vorhandenes exaktes Ergebnis allein entscheidet
nicht über die zulässige Rundung.

Optional wird ausschließlich `half_up` auf zwei Nachkommastellen mit eigener
nicht leerer Referenz unterstützt. Modus, Skala und Referenz bleiben im Ergebnis
als `roundingRule` erhalten. Andere oder unvollständige Regeln werden abgewiesen.
Diese Testoption behauptet keine tatsächliche SAP-Rundungskonfiguration.

## Festgelegte Gegenproben

F-19 liegt in `tests/fixtures/sap/synthetic-A-SalesOrderItem.json` unter
`/d/results/27`: Auftrag `9000000014`, Position `000010`.
SHA-256 der unveränderten Fixture:
`3d517d17da58994750bb4431dad20ca437938d18469395bd1fc724a26afbe873`.
Die Herkunft ist der bekannte synthetische A-Datensatz mit README-Regel R4
und Lösungsschlüssel F-19. Der Test fixiert diese Bytes und Erwartungen;
der Prüfer authentifiziert keine vom Aufrufer übergebene Hash-Referenz.

| Fall | Eingabe | Erwartung |
| --- | --- | --- |
| Exakt | 70 Stück × 1,20 EUR / 1 = 84,00 EUR | Betrag passt; Rückrechnung 70. Dies bleibt eine Gegenrechnung aus denselben Feldern. |
| F-19 ohne Rundungsregel | 7,000 Stück × 1,00 EUR / 3; beobachtet 2,33 EUR | Exakt 7/3 EUR; `U_ROUNDING_UNDEFINED`. Keine Menge 6,990 als Korrektur. |
| F-19 mit ausdrücklich konstruierter Half-up-Regel | Dieselben Werte | Betrag passt; auf dem 0,001-Raster passen 30 Mengen von 6,975 bis 7,004. Rückrechnung `not_unique`. |
| Untere Grenze | 6,974 / 6,975 Stück bei F-19-Preis | 2,32 / 2,33 EUR unter der konstruierten Regel. |
| Obere Grenze | 7,004 / 7,005 Stück bei F-19-Preis | 2,33 / 2,34 EUR unter der konstruierten Regel. |
| Preisbasis fehlt | Fehlend, null oder leer | `MISSING_FIELD` an der Preisbasis; Betrag ungeklärt. |
| Widerspruch | 70 × 1,20 / 1; beobachtet 99,99 EUR | Erwartet 84,00 EUR; `ITEM_AMOUNT_MISMATCH` mit Fundstelle. |
| Andere Einheiten | KG gegenüber G | `U_UNIT_CONVERSION`; kein geratener Umrechnungsfaktor. |
| Preis null | Preis und Betrag 0,00 EUR | Betrag passt, aber keine eindeutige Rückrechnung. |

Für positive Preise gilt unter der deklarierten Rundung:
`N − 0,005 ≤ Q × P / B < N + 0,005` (N und P in EUR).
Der Prüfer schneidet dieses Intervall mit dem nicht negativen 0,001-Mengenraster.
Ein eindeutiger Rasterkandidat ist weiterhin kein unabhängiger Mengenbeleg.

## Einbindung und Grenzen

```ts
const observation = adaptSapOrderSnapshots(batch, {
  positionRule: {
    id: "quantity-times-price-over-basis-v1",
    reference: "synthetic-A-README:R4",
    sourceScope: batch.items!.sourceScope,
    // F-19 absichtlich OHNE Rundungsregel.
  },
});
// observation.positionChecks: separate lokale Rechenbeobachtungen
```

Ohne `positionRule` bleibt `positionChecks` leer. Das Original und seine
Feldfundstellen werden unverändert erhalten; das Ergebnis enthält eigene
Kopien der Prüfeingaben. `suggestedQuantity` bleibt immer `null`,
`releaseAuthority: "none"`, `writePolicy: "forbidden"`.
Die Einbindung ändert weder bestehende `issues` noch Auftragsentscheidungen:
`semanticMapping` bleibt `UNRESOLVED`, `canonicalRecord` bleibt `null`.
Eine Rechenbeobachtung kann auch für eine strukturell gesperrte Position
entstehen; sie ist dann weiterhin keine fachlich freigegebene Position.

Die Tests sind bekannte Regressionen und konstruierte Grenzfälle. Sie ersetzen
weder die unabhängige Abnahme mit neuem Sollbestand noch den echten lesenden
SAP-Abruf. Der historische 9-von-13-Lauf wird nicht neu bewertet oder geändert.

## Ausführen

Im Verzeichnis `frontend/mobile-app`:

```sh
npm run test:sap
npm run typecheck
npm run build
```

`test:sap` kompiliert den Adapter einschließlich Positionsprüfer strikt und
führt alle `bridge-sap-*.test.mjs` aus. Die allgemeine mobile CI kompiliert den
Prüfer über seinen Adapterimport und nimmt seine Tests über `tests/*.test.mjs`
mit auf.

Lokaler Prüflauf am 03.12.2026: 121 SAP-Tests bestanden (88 bestehende und
33 neue), insgesamt 338 mobile Brückentests bestanden. Strikte SAP-Kompilierung,
Frontend-Typecheck und Frontend-Build bestanden ebenfalls. Die acht bestehenden
Tests des Veröffentlichungs-Auditwerkzeugs bestanden; ein neuer Scan gegen eine
private SAP-Antwort war nicht Gegenstand dieses rein synthetischen Arbeitsblocks.
