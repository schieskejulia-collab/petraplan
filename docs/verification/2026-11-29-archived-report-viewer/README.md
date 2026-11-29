# Lokaler Nachweis: archivierte SAP-Prüfberichte

Historischer Erstnachweis der ursprünglichen Ansicht am Commit
`2d3bf9b7cacfa2dec9dabbcca8423192ad213838`. Die nachfolgende kompakte Übersicht
mit schrittweiser Offenlegung ist separat unter `progressive-disclosure/`
dokumentiert; dieser ursprüngliche Nachweis wird nicht umgeschrieben.

Basis: integration/truth-chain-52-53-54, 34d7ac5b755353e3087fc7983f8ebc5b93667c9e.
Diese Änderung ergänzt ausschließlich Anzeige und Import eines vorhandenen Laufberichts.

## Bestandene Prüfungen

- Mobile Typprüfung und Produktionsbuild.
- 227 mobile Node-Prüfungen, davon 217 bestehende und zehn neue Import-/Anzeigevertragsprüfungen; keine Fehler oder ausgelassenen Tests.
- 26 Browserbedingungen mit den gebauten Produktionsassets und der tatsächlichen, extern gehaltenen Erstlaufdatei. Viewport 390 × 844, kein horizontaler Seitenüberlauf, keine Browser-Laufzeitfehler. Einzelbedingungen: browser-checks.json.
- Der Originaldownload besitzt dieselbe SHA-256 wie die importierte Datei: 4525a00f4cab9bfb6936e53989913d29dd211a20651fd55c474338a8fc9cdabf.
- 18 Köpfe, 31 Positionen und 304 gespeicherte Meldungen bleiben sichtbar. Beide Köpfe zu 9000000010 bleiben getrennt. Der Auftrag mit nicht geprüftem Gesamtbetrag bleibt ausdrücklich nicht verglichen; kein fehlender Geschäftsfehler wird durch die Anzeige erfunden.
- Analyseauswertung und Lösungsschlüssel werden abgewiesen. Ein fehlgeschlagener Ersatzimport entfernt die zuvor geladene Anzeige. Schließen/Neuladen entfernt den Bericht; keine Berichtspersistenz in localStorage.

## Browseraufbau und Grenzen

Die Produktionsassets wurden im lokalen Chromium-Browser über Playwright-Routen von Disk bereitgestellt. Es gab keinen erreichbaren Live-HTTP-Server, keinen gehosteten Login und keine gehostete App-Abnahme. Ein Serverstart war in dieser Ausführungsumgebung nicht zuverlässig verfügbar; die browserinterne Bereitstellung wird nicht als Hostingnachweis ausgegeben.

Alle externen Browserrequests wurden vor dem Versand abgebrochen und aufgezeichnet. Beobachtet wurden ausschließlich zwei bereits im App-HTML vorhandene GETs für das statische Google-Fonts-Stylesheet (Seitenstart und Neuladen). Der Berichtsimport selbst löste keine API-Anfrage oder Datenübertragung aus. Die bestehende Schriftkonfiguration wurde nicht geändert.

Das Programm verwendete den im Ausführungsruntime vorhandenen Playwright-Client und einen temporär separat installierten Chromium-Browser. Browserpakete und ihre Installation sind keine neuen App-Abhängigkeiten.

## Reproduktion

In frontend/mobile-app npm ci, npm run typecheck und npm run build ausführen. Die Compile-Schritte aus .github/workflows/ci.yml und danach node --test tests/*.test.mjs ausführen. Mit einer lokalen Vorschau /reports öffnen und die separat gespeicherte Erstlauf-JSON auswählen. Die Browser-Checkliste enthält die manuell und automatisiert überprüfbaren Bedingungen; Testdaten, B und Screenshots bleiben außerhalb des Repositorys.

Die bekannten A-Daten sind seit dem ersten Lauf bekannte Regressionseingaben. Weder diese Anzeigeprüfung noch der vorherige Erstlauf werden rückwirkend als neue unbekannte Fremdabnahme bezeichnet.
