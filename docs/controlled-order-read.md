# Kontrollierter lesender Auftrags-Testweg

## Ziel und Status

Ein begrenzter OData-v2-Weg verbindet die vorhandene HTTPS-Zielprüfung,
Transfernachweise, ursprüngliche Antwortseiten und den profilgebundenen
Auftragsprüfer. Dies ist ein technischer Integrationstest und eine abschaltbare
Test-API. Es ist kein Odoo-Connector, keine universelle ERP-Anbindung, keine
Kundenfreigabe und kein nachgewiesener öffentlicher oder gehosteter ERP-Abruf.

Der erste installierte Vertrag ist weiterhin synthetic-order-review-v2. Seine
bekannten Testdaten sind keine neue Blindabnahme. Andere Profile können über
Anwendungscode installiert werden; die HTTP-API akzeptiert keine Profile.

## Ein Weg, getrennte Verantwortungen

1. Server authentifiziert den Benutzer über requireBridgeRole. Die aktive Rolle
   muss can_review besitzen. Eine serverseitige Quelle erlaubt zusätzlich eine
   explizite Liste von Benutzerkennungen.
2. Quelle, Profil, Herkunftsadresse, Pfad, Snapshot-Vertrag, Grenzen und Name der
   Credential-Umgebungsvariable werden aus Serverkonfiguration installiert.
   Anfragen dürfen ausschließlich sourceId angeben.
3. Vor jeder Seite sowie vor und nach der fachlichen Auswertung wird die aktive
   Rolle erneut geprüft. Bei Widerruf gibt es keine teilweise Quelldatenantwort.
4. Die bestehende HTTPS-Zielpolitik erlaubt nur konfigurierte HTTPS-Origins ohne
   IP-Literale, fremde Ports, URL-Zugangsdaten oder Fragmente. DNS-Antworten
   müssen ausschließlich öffentliche Adressen enthalten. Eine Adresse wird
   für die Verbindung festgelegt; TLS-Zertifikat und Hostname bleiben geprüft.
5. Der gemeinsame Transport führt ausschließlich GET aus. ERP-Bearer-Token
   kommt aus der Serverumgebung; das Benutzer-Token wird nicht weitergeleitet.
   Keine Redirects, Cookies, Kompression oder beliebigen Request-Header.
6. Jede Seite wird tatsächlich als Byte-Stream beobachtet und danach separat
   als striktes UTF-8/JSON eingelesen. Content-Type muss application/json sein.
   Die Originalseiten und tatsächlichen Requestmerkmale bleiben erhalten.
7. Fortsetzung darf weder Origin, Collection noch vereinbarten Queryumfang
   ändern. Schleifen, leere Fortsetzungen, wechselnde Zähler und unvollständige
   Mengen stoppen den Lauf. Keine automatischen Wiederholungen.
8. Erst nach beiden abgeschlossenen Collections wird die Auftragsprüfung
   aufgerufen. Sie verifiziert die Seitenzusammenstellung anhand der
   Originalbytes, Hashes, Requestkennungen, Fortsetzungskette und Zeilen.
   Es wird keine fiktive zusammengefasste HTTP-Anfrage erfunden.

## Snapshot und Vollständigkeit

Der registrierte Quellvertrag muss erklären, warum ein benannter Antwortheader
denselben konsistenten Datenstand über beide Collections und alle Seiten
bezeichnet. Der Reader fordert einen nichtleeren, identischen Headerwert.
Im Bericht steht nur dessen SHA-256; die Garantie der Quelle bleibt ausdrücklich
nicht unabhängig bestätigt. Ein gleicher Header allein erzeugt keine Datenbank-
Transaktion. Diese Voraussetzung muss am tatsächlichen ERP belegt werden.

Jede Seite muss d.results und denselben dezimalen String d.__count liefern.
Eine letzte Seite hat kein d.__next. Die Summe aller gelieferten Zeilen,
einschließlich Dubletten, muss zum gemeldeten Gesamtzähler passen. Jede weitere
URL bleibt vollständig an den initialen OData-v2-Vertrag gebunden. Dieser
Vertrag setzt $inlinecount=allpages, $top=100 und explizite Schlüsselsortierung
voraus; Fortsetzungen verwenden entweder $skiptoken oder $skip.

Die Engine unterscheidet diesen beobachteten Seitenverbund von einem einzelnen
gespeicherten Abruf. Ihre Abdeckung bleibt conditionalOnDeclaredCapture=true
und independentlyVerified=false. TLS identifiziert den konfigurierten Dienst;
es bestätigt nicht die fachliche Richtigkeit, vollständige Datenbankkenntnis
oder Echtheit aller Aussagen dieses Dienstes. Ein korrekt verschlüsselter
fachlicher Fehler bleibt ein möglicher Fehler.

## Grenzen und Stopps

Pro Collection maximal 20 Seiten; konfigurierbare Seitengröße maximal 256 KiB,
Gesamtempfang maximal 512 KiB und Gesamtdauer maximal 60 Sekunden. Eine Seite
hat zusätzlich die bestehende HTTPS-Zeitgrenze von höchstens 10 Sekunden.
DNS erhält höchstens fünf Sekunden und bleibt innerhalb des Gesamtbudgets.
Die Grenzen machen den ersten Test klein und überprüfbar. Große ERP-Bestände,
andere Pagination und interne ERP-Netze benötigen einen eigenen bestätigten
Anschluss; die Schutzpolitik wird dafür nicht pauschal gelockert.

Fehler liefern state=blocked mit Phase, sicherem Beobachtungscode und
rootCause=unknown/dataLossProven=false. Die Auftragsauswertung bleibt bei
unvollständigem Eingang null. Ein vollständig ausgeführter Lauf darf fachliche
Fehler enthalten; completed bedeutet ausgeführt, nicht geschäftlich korrekt.
Widersprüche und doppelte Datensätze werden nicht bereinigt.

Abbruchsignal wird an HTTPS weitergegeben. Ein nicht abbrechbarer DNS- oder
Berechtigungsaufruf kann im Hintergrund auslaufen; seine verspätete Rückkehr
startet keine weitere Übertragung. Dies ist keine Zusage harter Echtzeit.

## Abschaltbare API

POST /api/sources/order-review akzeptiert nur:

    {"sourceId":"demo-orders"}

Standardmäßig ist der Endpunkt nicht verfügbar. Für die ausdrücklich getrennte
Testumgebung benötigt der Server PETRAPLAN_ORDER_READ_TESTS=1 sowie
PETRAPLAN_ORDER_TEST_SOURCES als Array registrierter Quellen. Beispiel ohne
echte Quelle oder Zugangsdaten:

    [{
      "id":"demo-orders",
      "purpose":"test-only",
      "profileId":"synthetic-order-review-v2",
      "origin":"https://erp.example.invalid",
      "servicePath":"/sap/opu/odata/sap/ZSYNTH_SALES_ORDER_SRV/",
      "credentialEnv":"PETRAPLAN_ORDER_SOURCE_TOKEN_DEMO",
      "allowedActors":["EXPLICIT_TEST_USER_ID"],
      "snapshotHeader":"x-demo-snapshot",
      "snapshotContractReference":"registered-snapshot-contract-v1",
      "maxPages":5,
      "maxPageBytes":32768,
      "maxTotalBytes":131072,
      "maxDurationMs":10000
    }]

Das benannte Token wird getrennt serverseitig bereitgestellt und muss beim ERP
tatsächlich nur die benötigten Leserechte besitzen. GET und eine deklarierte
Rolle beweisen diese upstreamseitigen Rechte nicht. Keine Tokens im Browser,
Repo, Report oder Log. Konfiguration nicht unkontrolliert aus Benutzereingaben
oder aus Antworten der Quelle übernehmen. Intranetadressen bleiben in diesem
ersten öffentlichen Quellenvertrag gesperrt.

Das Backend setzt Cache-Control:no-store und liefert den Bericht nur dem
authentifizierten, berechtigten Testakteur. Es legt keine produktiven Fälle,
Freigaben oder ERP-Änderungen an. Der neue Weg wird durch diesen PR weder
aktiviert noch bereitgestellt.

## Bedrohungen und noch offene Abnahme

| Risiko | Kontrolle / Grenze |
|---|---|
| Umleitung auf fremdes Ziel oder interne Dienste | Registrierte Origin, öffentliche DNS-Adressen, gepinnte Verbindung, keine Redirects, Fortsetzungsprüfung |
| Mithören / Verändern auf dem Transportweg | TLS und Zertifikats-/Hostnameprüfung; echte Produktionskonfiguration bleibt zu prüfen |
| Fehlende / entzogene Rechte | Benutzerprüfung, can_review, Quellgrant und erneute Prüfung je Seite sowie vor Rückgabe |
| Fehlerhafte oder unvollständige Antworten | Größen-/Zeit-/Formatgrenzen, Seitennachweise, Zählerabgleich und Abbruch vor Auftragsprüfung |
| Wechselnder Datenstand | Derselbe registrierte Snapshot-Header; eigentliche Quellgarantie bleibt Abnahmevoraussetzung |
| Manipulation durch berechtigten Quellbetreiber | TLS schützt nicht vor falschen Quellangaben; unabhängige Referenz und fachliche Gegenprüfung bleiben erforderlich |
| Nachträgliches Ändern von Nachweisen | Berichte/Hashes allein sind kein unabhängiges, dauerhaftes Audit-Log; Speicherung und Bedrohungsmodell bleiben offen |

Vor echten Kundendaten sind tatsächliche Berechtigungen, Quell-/Snapshot-Vertrag,
Deployment, sichere Aufbewahrung und projektbezogene Zugriffe zu prüfen.
Dieser Weg ersetzt keine Mandantentrennung des restlichen Produkts. Bestehende
globale Fallansichten werden dadurch nicht mandantenfähig.

Optional kann der Linux-Testhost nun [geschützte lokale Speicherpunkte](controlled-read-checkpoints.md)
bereitstellen. Ihre Ablage und Wiederherstellung sind an aktuellen Benutzer,
Quellfreigabe und installierte Quell-/Profildefinition gebunden. Ohne explizite
Konfiguration bleibt der Reader im Arbeitsspeicher. Automatische Fortsetzung,
Hardware-/Backup-Nachweis und produktive Mandantentrennung entstehen dadurch nicht.

Ein unabhängiger Penetrationstest und die Entscheidung über signierte oder
extern verankerte Nachweise bleiben von Einsatz und Bedrohungsmodell abhängig.
Es wird weder eigene Verschlüsselung noch eine zusätzliche KI-Risikoschicht
eingeführt.

## Wiederholbare Prüfung

Die neuen Node-Tests verwenden einen echten lokalen HTTPS-Server, ein explizites
Testzertifikat und synthetische OData-Seiten. Nur ein testseitiger
Transportadapter leitet die konfigurierte öffentliche Origin auf Loopback um;
die Produktionspolitik bleibt unverändert. Geprüft werden vollständiger
Seitenlauf, tatsächliche Regelbefunde, Rechteverlust, fehlende/falsche Tokens,
Zertifikats- und Hostnamefehler, DNS-Umleitung, Redirects, Trunkierung, Grenzen,
Snapshotwechsel, fehlende Seiten sowie Manipulation an der Seitenzusammenstellung.
Der HTTP-Handler wird mit derselben Pipeline getestet; der dünne Vercel-Einstieg
wird separat typgeprüft. Das ist kein realer Supabase-Login oder ERP-Hosted-Test.

    npm test
    npx tsc api/sources/order-review.ts api/sources/order-review-recovery.ts --noEmit --strict --skipLibCheck --target ES2022 --module NodeNext --moduleResolution NodeNext

Bestehende Dokumentquellen- und Transferjournaltests laufen weiter. Die alte
Datei-CLI bleibt verfügbar; die App-Ansicht wird nicht verändert.
