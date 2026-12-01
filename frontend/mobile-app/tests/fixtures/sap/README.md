# Künstliche SAP-Vertragstestdaten

## constructed-expanded-order.json

Dieses minimale Beispiel wurde ausdrücklich für die öffentlichen Adaptertests konstruiert. Es enthält keine heruntergeladenen SAP-Antwortdaten. Auftrags-/Positionskennungen, TEST-CUST, TEST-MAT, Datum, 12.50 EUR, Menge und Zusatzfelder sind frei gewählte Testwerte. Es prüft das dokumentierte OData-Antwortformat mit eingebetteter to_Item.results-Liste.

Der zuvor separat lokal geprüfte SAP-Sandbox-Abruf ist nicht Bestandteil dieses Repository-Commits. Die öffentlichen Tests sind bekannte konstruierte Gegenproben, keine Blindtests oder Produktionsdaten.

## synthetic-A-SalesOrder.json und synthetic-A-SalesOrderItem.json

Von Claude erzeugte, bereits bekannte synthetische Testdaten aus dem bereitgestellten Erstlaufpaket vom 29.11.2026. Diese Dateien sind vollständig künstlich. Ihre Byteprüfsummen entsprechen den im Erstlauf und in B festgehaltenen Referenzen. Der Lösungsschlüssel wird nicht als Adapterimplementierung übernommen. Die Regression erwartet die archivierten 304 Hinweise/Sperrgründe, keine 304 Geschäftsfehler.

## SHA-256

- `constructed-expanded-order.json`: `3c413a99379e019b2e6aedf165b894c8c329fcf86c59a96ac965708be43f15c9`
- `synthetic-A-SalesOrder.json`: `75a3a5de071c8c8471b9c89cf54aa72ae5ec94a1000a67171b8ef9f1c23c497e`
- `synthetic-A-SalesOrderItem.json`: `3d517d17da58994750bb4431dad20ca437938d18469395bd1fc724a26afbe873`
