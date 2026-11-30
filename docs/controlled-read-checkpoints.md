# Geschützte Speicherpunkte des HTTPS-Testwegs

Der kontrollierte Auftragsreader kann jetzt dieselben lokalen Linux-Speicherpunkte wie die Datei-CLI verwenden. Dies ist weiterhin der begrenzte, standardmäßig abgeschaltete OData-v2-Testweg. Es entsteht kein neuer SAP-/Odoo-Produktivanschluss und keine automatische Wiederaufnahme.

## Konfiguration und Verhalten

Die bestehende Testkonfiguration wird optional um eine serverseitige Variable ergänzt:

```text
PETRAPLAN_ORDER_CHECKPOINT_ROOT=/ABSOLUTER/KANONISCHER/PRIVATER/PFAD
```

Das Verzeichnis muss bereits existieren, dem aktuellen Linux-Prozessbenutzer gehören, ohne Gruppen-/Fremdrechte auskommen und darf weder selbst noch über einen Elternpfad ein Symlink sein. Der Store erstellt darunter private Verzeichnisse und die bisherigen exklusiven, synchronisierten Logdateien. Ein absoluter kanonischer Pfad ohne abschließenden Schrägstrich wird erwartet. Ein konfiguriertes, aber unbrauchbares Verzeichnis stoppt den Abruf **vor** dem ersten ERP-Request. Es wird nicht still auf Arbeitsspeicher zurückgefallen.

Ohne diese Variable bleibt das bisherige Verhalten erhalten: `memory_only`, keine Checkpoint-Dateien. Der Bericht benennt `checkpoints.mode` und `checkpoints.state` ausdrücklich; die mobile Ansicht unterscheidet Arbeitsspeicher, abgeschlossenes lokales Protokoll und Speicherfehler. `durableStorageIndependentlyVerified` bleibt false. Eine abgeschlossene Logdatei ist keine fachliche Freigabe.

Die Aktivierung benötigt weiterhin `PETRAPLAN_ORDER_READ_TESTS=1`, die registrierten Testquellen, explizite Akteursfreigaben und die aktive Leseberechtigung. Nichts wird durch diese Änderung aktiviert oder bereitgestellt. Für einen tatsächlichen Betrieb braucht der Host eine bewusst bereitgestellte, beständige und begrenzte Ablage. Ein flüchtiges Serverless-Verzeichnis ist kein Nachweis von Aufbewahrung. Es gibt keinen automatischen Speicheranbieter, keine Backup-Einrichtung, globale Speicherquote, Aufbewahrungsfrist oder Löschautomatik; Volume- und Betriebsgrenzen sind vor Aktivierung festzulegen.

## Bindung und Isolation

Der serverseitige Ablagebereich ist aus authentifiziertem Akteur, registrierter sourceId und einem Hash der installierten Quellen- **und** Profildefinition abgeleitet. Er enthält keine ausgeschriebenen Akteurskennungen. Änderungen an Snapshot-Vertrag, Source-Konfiguration, Akteursliste oder Profil führen zu einem anderen Bereich. Auch zwei für dieselbe Quelle berechtigte Benutzer erhalten nicht gegenseitig ihre Laufprotokolle. Diese Begrenzung gilt für diesen Testweg; sie macht die übrige Anwendung nicht mandantenfähig.

Vorgangskennungen werden vom Journal als UUIDv4 erzeugt. Für die Wiederherstellung werden ausschließlich diese Kennungen akzeptiert. Kein Benutzer kann einen Dateipfad, Speicher-Root, Hashbereich, Akteur, Credential oder ein fremdes Profil mitliefern. Dateisystemänderungen durch einen böswilligen Host-Administrator sind kein abgedecktes Bedrohungsmodell; die vorhandene unverankerte Hashkette bleibt kein manipulationsgeschütztes Audit-Log.

## Empfang bis Ausgabe

Speicherpunkte werden nach der ersten erfolgreichen Berechtigungsprüfung angelegt, vor jeder tatsächlichen Seitenanforderung und während/nach Empfang sowie vor/nach Verarbeitung geschrieben. Auch die Regelauswertung und der finale Journalstand werden protokolliert. Ein fehlgeschlagener Speicherpunkt sperrt die fachliche Rückgabe, auch wenn zuvor bereits Bytes empfangen wurden. Es werden ausschließlich Journalmetadaten gespeichert: keine OData-Originalseiten, Auftragswerte, Zugangstokens, URLs, Snapshot-Token oder Dateipfade.

Die Speicheraufrufe werden abgewartet. Nach verzögertem Speicher-I/O wird das verbleibende Übertragungsbudget geprüft, bevor ein weiterer Quellrequest startet. Dateisystem-Sync ist nicht hart abbrechbar; die Antwort kann deshalb länger als das Transferbudget warten. Das ist keine harte Echtzeitgarantie. Vor der Ausgabe findet eine erneute Berechtigungsprüfung mit eigenem kurzem Budget statt. Ein abgelaufenes Transferbudget wird damit nicht fälschlich als Rollenwiderruf ausgegeben; wenn die letzte Berechtigung nicht bestätigt werden kann, werden keine Nachweise ausgeliefert.

Die HTTP-Anbindung prüft neben der aktuellen Rolle auch die zuletzt konfigurierte Quelle, ihre Akteursfreigabe, den Aktivierungsschalter und den Speicher-Root erneut. Ein Konfigurationswechsel während eines laufenden Zugriffs sperrt die Rückgabe. Nicht mehr gültige serverseitige Leserechte werden dadurch berücksichtigt. Bereits rechtmäßig heruntergeladene Dateien werden nicht rückwirkend entzogen.

## Wiederherstellung über authentifizierte Kennungen

Der neue, ebenfalls abgeschaltete Endpunkt unterstützt POST:

```text
/api/sources/order-review-recovery
```

Mit `{"sourceId":"demo-orders"}` werden die gefundenen Vorgangskennungen des eigenen Bereichs aufgelistet. Es werden höchstens 100 Verzeichniseinträge betrachtet; `truncated:true` bedeutet, dass dies keine vollständige Liste ist. Die Liste enthält Kandidaten, keine Bestätigung vollständiger oder gültiger Logs. Eine Sortierung nach historischer Ausführungszeit wird nicht behauptet.

Mit `{"sourceId":"demo-orders","operationId":"VOM-SERVER-ERZEUGTE-UUIDV4"}` wird genau ein Speicherpunktprotokoll gelesen. Die Berechtigung und Quellfreigabe werden vor **und nach** dem Lesen erneut geprüft. Bei Widerruf liefert die HTTP-Antwort ausschließlich den Fehler, keinen Teiltrace oder Teilinhalt. Ohne Speicher-Root bleibt die Wiederherstellung nicht verfügbar. `Cache-Control:no-store` und `nosniff` gelten für beide Aufrufe.

Der wiederhergestellte Bericht ist `transfer-checkpoint-recovery-v1` und kann in der vorhandenen mobilen Dateiansicht geöffnet werden. Er enthält keinen neuen Finanzprüflauf, keine Originalseiten, keine Freigabe und kein ERP-Schreibrecht. Eine Abschlussmarkierung des Journals beweist nicht, dass der HTTP-Client eine Antwort erhielt. `reportPersistence:not_written` bedeutet, dass keine separate fachliche Berichtsdatei in diesem Checkpoint gesichert wurde; der Netzwerkweg legt eine solche Datei bewusst nicht an. Es gibt noch keine mobile Online-Anmeldung oder automatisch angebundene Verlaufsliste.

Ein Neustart braucht eine neue Vorgangs-ID, erneute Rechteprüfung, erneut gelesene Quellseiten und eine neue Snapshot-Bindung. Fragmente und Ergebnisse eines alten Datenstands werden nicht weiterverwendet. Es bleiben die [Speicherpunktgrenzen](transfer-checkpoint-recovery.md): keine Hardware-Stromausfallgarantie, kein unabhängiger Zeitstempel, keine automatische Fortsetzung, kein Schutz gegen vollständiges Neuschreiben oder Entfernen eines vollständigen Log-Endes ohne externen Anker.

## Nachweise

Zusätzlich zu den bestehenden HTTPS-Gegenproben prüfen die Tests tatsächliche HTTPS-Seiten mit Test-CA, lokale Logdateien, Wiederherstellung über eine neue Reader-Instanz, unterschiedliche Akteure/Quellen/Profile und Rechteentzug während des Speicherzugriffs oder beim Schließen. Ein echter Kindprozess wird nach einem bestätigten Speicherpunkt eines HTTPS-Empfangs mit SIGKILL beendet; der neue Reader kann danach nur Metadaten lesen, kein fachliches Ergebnis.

Weitere Gegenproben decken veränderte Quellfreigaben bei weiterhin vorhandener can_review-Rolle, Symlink-Umleitungen, Speicherfehler vor und nach Empfang, Fristüberschreitung vor dem ersten Request, unzulässige Dateipfade und begrenzte Listen ab. Der testseitige Transportadapter routet die registrierte öffentliche Origin weiterhin nur innerhalb der Tests auf einen lokalen HTTPS-Server mit Test-CA. Die Produktions-Zielpolitik bleibt unverändert. Supabase-Login, gehosteter ERP-Betrieb, reale Stromunterbrechung und Handyabnahme werden dadurch nicht nachgewiesen.

Lokale Validierung: 233 Backend-Tests und 309 mobile Tests bestanden, jeweils ohne Fehler oder ausgelassene Tests. Darunter 14 neue Backend-Gegenproben und drei zusätzliche mobile Vertragsprüfungen. Beide API-Einstiege sind separat typgeprüft; mobile Typprüfung und Produktionsbuild sind erfolgreich. Automatische GitHub-Prüfungen werden am Pull Request dokumentiert.
