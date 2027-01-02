# Bereinigungsnachweis: Verfahren und Grenzen

Stand 01.12.2026. Die Veröffentlichung dieses Branches wurde nicht freigegeben.
Diese lokale Prüfung erteilt keine Veröffentlichungsberechtigung.

## Gegenstand

`scripts/audit-sap-publication.py` bindet eine Prüfung an einen vollständigen
Git-Commit, dessen Tree und einen SHA-256-Dateimanifest. Die abgerufene private
JSON-Antwort wird nur als lokale Vergleichsquelle gelesen. Der Bericht mit
Quellfingerabdrücken und Quellpfaden gehört außerhalb des öffentlichen Repositorys.
Der Bericht enthält keine Originalwerte; Fingerabdrücke sind trotzdem keine
automatische Veröffentlichungsfreigabe.

Geprüft werden:

1. Byteidentität der gesamten Quellantwort gegen alle Dateien im Kandidaten-Tree.
2. Dieselbe Byteidentität in jedem erreichbaren Branch-Commit nach der angegebenen
   Basis. Eine vorher hinzugefügte und später gelöschte Datei wäre so weiterhin
   als veröffentlichbarer historischer Inhalt erkennbar.
3. Ausgewählte Quellzeichenfolgen in den gegenüber der Basis geänderten Dateien
   des finalen Trees: mindestens acht Zeichen sowie ausdrücklich aufgeführte
   kürzere Kunden-, Material-, Referenz- und Betragsfelder.
4. Literale, JSON-Escapes, ASCII-Unicode-Escapes, vollständig prozentkodierte URLs
   und Kommaschreibweise der ausgewählten Geldbeträge.

Öffentliche Entity-Typbezeichner werden separat klassifiziert. Kurze generische
IDs, Einheiten und sonstige Zahlen werden nicht allein wegen ihrer Gleichheit
als vertrauliche Übernahme eingestuft. Jede verbleibende nicht klassifizierte
Übereinstimmung erfordert Prüfung; der Scanner löscht oder veröffentlicht nichts.

Bei der ersten erweiterten Fragmentprüfung wurde ein aus der Quellantwort
übernommener Betrag in Kommaschreibweise in einer Gegenprobe gefunden. Der Test
wurde auf den künstlichen Betrag der konstruierten Fixture umgestellt. Die
geänderten Tests müssen nach dieser Bereinigung erneut bestehen.

## Reproduktion

```sh
python scripts/audit-sap-publication.py \
  --repo /path/to/petraplan \
  --base BASE_COMMIT \
  --candidate CANDIDATE_COMMIT \
  --source /private/path/source.json \
  --out /private/path/audit.json

python -m unittest discover -s scripts/tests -p 'test_sap_publication_audit.py'
```

Für diesen Branch ist die geprüfte Basis
`975ad778118bf5bf3e266681f0420a6891616845`. Der vollständige Kandidaten-Commit und
dessen Manifest stehen im getrennten Prüfbericht. Das verhindert eine
Selbstreferenz, bei der ein Commit seinen eigenen Hash enthalten müsste.

## Grenzen der Aussage

Eine Dateiliste oder ein Hash beweist keine vollständige Entfernung jeder
möglichen Information. Dieses Verfahren erfasst weder beliebige weitere
Kodierungen, Kompression, semantisch abgeleitete Aussagen noch alle fremden
Geheimnisse. Die Fragmentprüfung betrifft geänderte Dateien des finalen Trees;
in früheren Branch-Commits wird nur Byteidentität der gesamten Quellantwort
geprüft, nicht jede mögliche Fragmentübernahme. Ein Test belegt diese Grenze
ausdrücklich, indem eine in der erreichbaren Historie verbliebene Originaldatei
erkannt wird. Nicht erreichbare lokale Vorgänger-Commits gehören nicht automatisch
zur übertragenen Branch-Historie.

Das angemessene Ergebnis lautet daher: **Innerhalb des dokumentierten Prüfumfangs
keine ungeklärte Übereinstimmung gefunden**, sofern der konkrete Bericht dies
belegt. Die Behauptung „kryptografisch bewiesen, dass alle Spuren entfernt sind“
wird nicht verwendet.
