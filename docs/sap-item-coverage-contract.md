# Positionsvollständigkeit: Belegvertrag, Entwurf 1

Stand: 01.12.2026. Dieser ursprüngliche Vertragsentwurf wird durch die
[lokale Implementierung v3](sap-coverage-proof-implementation.md) konkretisiert.
Der v3-Prüfer kann konfigurierte signierte Belege auswerten. Ein akzeptiertes
SAP-Live-Profil ist damit nicht belegt; ohne passenden Beleg bleibt der Vergleich
gesperrt. Geschäftsregeln und Freigabeautorität werden nicht ergänzt.

## 1. Was der Beleg aussagen darf

Der spätere Prüfer muss zwei Aussagen trennen:

1. **Abruf geschlossen:** Die abgefragte Positionssammlung wurde im festgelegten,
   autorisierten Quellumfang nach dem bestätigten Dienstvertrag ausgeschöpft.
2. **Vergleich zeitlich zulässig:** Kopf und Positionen gehören nachweislich zu
   einem für diesen Vergleich zulässigen Datenstand.

Eine geschlossene Paging-Kette beweist keine zeitliche Konsistenz. Vollständigkeit
bezieht sich auf den dokumentierten Dienst- und Berechtigungsumfang, nicht auf
unsichtbare Positionen im gesamten Backend. Gleiche Geldbeträge ersetzen keinen
dieser Nachweise.

## 2. Protokollgrundlage und Dienstprofil

Die folgenden allgemeinen Regeln ersetzen keine Prüfung des konkreten Dienstes:

- OData V2 kann Teilantworten durch `__next` kennzeichnen. Ein Count gehört zu
  der mit dem Request adressierten Sammlung. [OData JSON, Abschnitt 6][json]
- `$inlinecount=allpages` bezieht sich auf den Ressourcenpfad nach Anwendung
  des Filters; ein Count einer Kopfabfrage ist kein Positionscount. [URI 4.9][uri]
- Beim Durchlaufen mehrerer Antworten garantiert die allgemeine OData-V2-
  Beschreibung keine Stabilität des Datenbestands. [Operations 2.1][ops]
- Die SAP-Cloud-SDK-Dokumentation unterscheidet Server-Paging von clientseitigem
  `$top`/`$skip` und nennt Risiken bei Änderungen zwischen Einzelabfragen. Ihre
  Aussagen zu konsistenten SDK-Ergebnissen werden nicht ungeprüft auf einen
  beliebigen Dienst oder den Browserabruf übertragen. [SAP SDK][sdk]

Insbesondere ist `__count` optional. Seine Abwesenheit beweist keinen fehlerhaften
Abruf. Das Fehlen von `__next` darf bei einem bestätigten, protokollkonformen
Dienst für den Abschluss der korrekt adressierten Sammlung relevant sein. Es
beweist allein weder Authentizität, Dienstkonformität noch einen gemeinsamen
Datenstand. v2 sperrt hier wegen seiner noch fehlenden Beleganbindung, nicht weil
OData zwingend für jede expandierte Sammlung einen Count verlangt.

Für eine spätere Annahme wird ein versioniertes Dienstprofil benötigt: Dienst-
und Metadatenbindung, Positions-/Navigationspfad, Filterwirkung, Paging-Verhalten,
Terminalbedingung, Berechtigungsumfang und belegte Konsistenzgarantien. Solange
eine dafür erforderliche Eigenschaft ungeklärt ist, bleibt der Befund ungeklärt.

## 3. Bevorzugter Abruf und erforderliche Belege

Vorgesehen ist ein gezielter Abruf der Positionen eines Auftrags, etwa über die
im API-Tester angebotene `to_Item`-Navigation oder die nach Auftrag gefilterte
Positionssammlung. Tatsächliche Unterstützung und Verhalten der ausgewählten
Sandbox-Operation sind vor dem nächsten Abnahmelauf zu prüfen. Es wurde für diesen
Vertrag keine neue API-Abfrage durchgeführt.

| Beleg | Was der künftige Prüfer kontrollieren muss |
|---|---|
| Dienstprofil | Passende Version, Quelle und dokumentierter Geltungsbereich |
| Auftragsumfang | Exakter Auftrag; keine unbegründete Einschränkung auf einige Positionen |
| Request-Belege | Methode, erlaubte Zielquelle, vollständiger Request, Empfangsstatus und Zuordnung zum Abruf |
| Antwort-Belege | Unveränderte empfangene Bytes, Hash, Fundstellen und vom vertrauenswürdigen Leser festgehaltener Empfang |
| Paging-Kette | Jede tatsächlich gelieferte Folgeseite erfolgreich abgerufen, keine Lücke, Schleife oder stille Kürzung |
| Terminalbeleg | Letzte Antwort erfüllt die vom Dienstprofil belegte Abschlussbedingung |
| Counts, falls vorhanden | Richtige Positionssammlung, gültiger Wert, keine Widersprüche zur tatsächlich gelieferten eindeutigen Menge |
| Schlüssel und Eltern | Keine Doppelzählung; jede Position gehört zum abgefragten Auftrag |
| Datenstand | Nachweis für zulässige Kombination mit dem konkreten Kopf; kein erfundener globaler Snapshot aus einem Kopf-ETag |
| Herkunft der Belege | Interner vertrauenswürdiger Empfang, keine selbst bestätigte Upload-Behauptung |

Der erste Positionsrequest darf die zu beweisende Menge nicht durch `$top`,
`$skip` oder einen zusätzlichen Positionsfilter verkürzen. Serverseitig gelieferte
Continuation-Links werden nach Prüfung der erlaubten Quelle unverändert als
Fortsetzung behandelt; Tokens werden nicht selbst erfunden. Ein separater Count
allein ist kein Nachweis: Gleiche Anzahl kann bei veränderten oder falschen
Schlüsseln trotzdem zu einer anderen Menge gehören.

Ein Hash bindet Bytes an eine Referenz; er authentifiziert keinen Server und
beweist keine Vollständigkeit. Ein JSON-Flag `complete: true` oder eine frei
wählbare `evidenceReference` darf deshalb nicht als verifizierter Beleg gelten.
Die bisherige v2-Option für getrennte Listen bleibt ausdrücklich eine
**Aufrufererklärung** (`caller_declared_complete`), keine geprüfte Belegkette.

## 4. Eingebettete Positionen

Für `to_Item.results` ist ein späterer zweiter Annahmeweg möglich, wenn das
Dienstprofil die Expansion und ihren Abschluss für diesen Auftrag bestätigt.
Die ursprünglichen verschachtelten Fundstellen müssen dabei erhalten bleiben.
Ein nachträglicher separater Abruf ist eine neue Beobachtung. Er darf nicht ohne
belegte Gleichheit beziehungsweise gemeinsame Datenstandbindung als Ersatz für
die frühere eingebettete Liste ausgegeben werden.

Der bekannte Abruf enthielt in der eingebetteten Sammlung nur `results`. Für ihn
fehlen ein bestätigtes Dienstprofil, eine authentisierte auswertbare Abrufkette
im Adapter und ein akzeptierter Nachweis für den relevanten Datenstand. **Es ist
keine nachweislich fehlgeschlagene Folgeseite bekannt.** Ob ein neuer gezielter
Abruf den Beleg liefern kann, ist noch offen.

## 5. Vorgesehene Entscheidung

- Widersprüchliche, unlesbare oder falsch zugeordnete Belege: ungültig, kein Vergleich.
- Nicht geschlossene Kette oder ungeklärtes Dienstprofil: Vollständigkeit unbewiesen.
- Kette geschlossen, Datenstand ungeklärt: Abrufabschluss separat festhalten;
  kein zeitlich unbegründeter abschließender Kopf-/Positionsvergleich.
- Beleg ausreichend und Felder/Währungen prüfbar: beobachteten Geldbetragvergleich
  zulassen. Fachliche Bewertung einer Differenz braucht weiterhin einen eigenen
  Regelvertrag; Gleichheit erteilt keine Freigabe.

Ein vollständig belegter leerer Positionsabruf darf als leer im festgehaltenen
Quellumfang bezeichnet werden. Ob Leere ein Geschäftsfehler ist, entscheidet
eine gesondert bestätigte Geschäftsregel.

## 6. Abnahmefälle für die spätere Implementierung

| Fall | Erwartete Grenze |
|---|---|
| Eine Seite, kein Count, bestätigtes Profil und Terminalbeleg | Abschluss kann ohne Count belegbar sein |
| Mehrere Seiten, letzte Seite terminal | Alle referenzierten Antworten müssen gebunden sein |
| Fehlende Antwort, HTTP-Fehler, Schleife oder Kürzung | Kein Abschluss |
| Count nur an Köpfen | Kein Positionsbeleg |
| Passender Count, aber falsche/doppelte Schlüssel | Kein Annahmeerfolg |
| Gleichbleibender Count, wechselnder Datenstand | Konsistenz bleibt ungeklärt |
| Frei hochgeladene Bestätigungsflags | Keine Vertrauensaufwertung |
| Positionsbeleg eines anderen Auftrags/Datensatzes | Keine Übernahme |
| Authentischer Beleg, aber veränderte Antwortbytes | Hashbindung verletzt |
| Separate neue Antwort für alte Expansion | Keine stille Gleichsetzung |
| Fehlende Preise | Keine erfundene Menge-mal-Preis-Prüfung |

## 7. Offene Arbeit

Der lokale Leser, das signierte Belegformat, die Verifikation und die
Adapteranbindung sind in v3 implementiert und mit konstruierten Gegenproben
getestet. Für Live-Annahme bleiben ein bestätigtes Dienstprofil, reale
Schlüssel-/Transportkonfiguration und ein erfolgreicher passender Abruf erforderlich.
Die konkrete Implementierung unterstützt nur die in ihrer Dokumentation
angegebenen Abruf- und Paging-Formen; zusätzliche Varianten bleiben gesperrt.

[json]: https://www.odata.org/documentation/odata-version-2-0/json-format/
[uri]: https://www.odata.org/documentation/odata-version-2-0/uri-conventions/
[ops]: https://www.odata.org/documentation/odata-version-2-0/operations/
[sdk]: https://sap.github.io/cloud-sdk/docs/java/features/odata/v2-vdm-client#server-driven-paging
