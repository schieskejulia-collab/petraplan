# Gesamtbild und schrittweise Belegansicht

Folgeänderung auf dem ersten Stand von PR #67, 2d3bf9b7cacfa2dec9dabbcca8423192ad213838.
Die Anzeige wird in Gesamtbild, Auftragsübersicht und einzelne Belegstufen aufgeteilt.
Parser, Adapter, Eingabedaten und Freigabewege bleiben unverändert.

## Lokaler Browsernachweis

38 Bedienbedingungen bestanden. Der bekannte archivierte Erstlauf mit SHA-256
4525a00f4cab9bfb6936e53989913d29dd211a20651fd55c474338a8fc9cdabf
wurde durch den tatsächlichen Dateiimport geöffnet.

- Bei 390 × 844 passt die vollständige Einstiegsübersicht einschließlich beider Aktionen ohne Scrollen auf den Bildschirm. Alle 18 Kopfzeilen bleiben auswählbar, alle 304 Meldungen erhalten.
- Bei 320 × 740 passt die primäre Aktion in die erste Ansicht, ohne seitlichen Überlauf.
- Die vier Stufen Quelle, Zuordnung, Prüfung und Belege passen gemeinsam in die Auftragsübersicht auf 390 × 844.
- Beim Scrollen durch geöffnete Originaldaten bleiben Auftragskennung und Vergleichsstatus feststehend sichtbar.
- Stufenwechsel und Rückkehr zur Übersicht setzen den Scrollversatz zurück, erhalten aber die ausgewählte Kopfzeile. Die aktuelle Stufe ist mit aria-current=step markiert. Nach einem Ebenenwechsel erhält die neue Überschrift den Fokus.
- Quellzeilen beginnen geschlossen; Öffnen einer anderen Zeile schließt die vorherige. Meldungsgruppen, Einzelbefunde und Originalwerte öffnen sich getrennt.
- Beide doppelten Köpfe, die zwei Dezimalbefunde einschließlich Zahlen-/Textunterscheidung, Feldfundstellen und verwaiste Positionen bleiben zugänglich.
- Download erhält die Originalbytes. Falscher Berichtstyp ersetzt keine frühere Anzeige durch scheinbar gültige Daten. Analystenbericht und B bleiben als Adapterausgaben ausgeschlossen.
- Schließen und Neuladen entfernen den geladenen Bericht. Kein Browser-Laufzeitfehler; keine Bericht- oder API-Übertragung. Nur bestehende statische Google-Fonts-GETs wurden versucht und vor dem Versand blockiert.

Einzelbedingungen und Laufgrenzen: browser-checks.json. Die gebauten Assets wurden
im lokalen Chromium-Browser durch Playwright-Routen von Disk bereitgestellt.
Kein gehosteter HTTP-/Login-Nachweis und kein Test auf einem physischen iPhone.
Screenshots und Quelldaten bleiben außerhalb des Repositorys.

## Weitere Prüfung

Mobile Typprüfung und Produktionsbuild bestehen. Die bestehenden Importtests
bleiben unverändert; CI führt die vorhandenen 227 mobilen Prüfungen erneut am
neuen Commit aus. Die neue Ansicht führt keine zusätzliche Fachprüfung aus und
verändert den ursprünglichen Erstbefund nicht.
