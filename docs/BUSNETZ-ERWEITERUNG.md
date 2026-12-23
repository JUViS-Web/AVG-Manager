# AVG Busnetz – Ausbauplanung (Stand 23.12.2026)

## Verbindliche Planungsregeln

- In dieser Ausbauphase werden ausschließlich Buslinien bearbeitet. Straßenbahnlinien 1–3 bleiben unverändert und werden später separat geplant.
- Jede in das AVG-Netz übernommene öffentliche Haltestelle muss mindestens eine planmäßige Abfahrt je relevantem Verkehrstag erhalten. Die Mindestbedienung ist je Verkehrskalender und Richtung zu prüfen; bloße Nähe zu einer Linie zählt nicht.
- Vorrangig werden bestehende reale Haltestellen und deren reale Koordinaten verwendet. Haltestellenmast und Haltestellenbereich sind nicht ohne Prüfung gleichzusetzen.
- Die AVG-Linienführungen und Fahrpläne sind fiktiv. Öffentliche Haltestellen-, Liniennetz- und Fahrplandaten dienen als geografische und infrastrukturelle Referenz.
- Keine Haltestellen, Koordinaten, Linienwege oder Abfahrtszeiten erfinden und als verifiziert ausgeben.
- Für jeden neuen Haltestellendatensatz werden Quelle, externe Kennung, Koordinaten-Prüfstatus und Bedienung dokumentiert.
- Landorte werden über Hauptlinien, Ortslinien und Zubringer erschlossen. Wo eine feste Linienfahrt unwirtschaftlich wäre, ist eine eigenständige tägliche Bedienung zu planen; ein bloßer Kartenpunkt reicht nicht.
- Schulfahrten werden zusätzlich zum Grundangebot geplant und mit dem Kennzeichen S geführt. Ferien-, Samstag-, Sonn- und Feiertagskalender sind getrennt zu berücksichtigen.

## Bestand in AVG

Der Ausgangsbestand umfasste 44 Haltestellen und 13 Buslinien. Für die Erweiterung wurden inzwischen 13 zusätzliche Haltestellen mit recherchierten Koordinaten und externen Kennungen in Supabase angelegt; der aktuelle Bestand beträgt 57 Haltestellen. Die Bestandslinien sind:

| Linie | Aktueller Korridor |
|---|---|
| 102 | Westerstede – Ocholt – Apen – Augustfehn |
| 103 | Westerstede – Bad Zwischenahn – Edewecht |
| 104 | Westerstede – Wiefelstede – Rastede |
| 105 | Bad Zwischenahn – Petersfehn – Oldenburg |
| 106 | Edewecht – Friedrichsfehn – Oldenburg |
| 107 | Apen – Hengstforde – Augustfehn |
| 110 | Apen – Augustfehn Ortsverkehr |
| 111 | Edewecht – Osterscheps – Edewechterdamm |
| 112 | Wiefelstede – Metjendorf – Ofenerfeld |
| 113 | Wiefelstede – Dringenburg – Spohle |
| 114 | Westerstede – Hollwege – Halsbek |
| 115 | Edewecht – Jeddeloh I – Jeddeloh II |
| 116 | Neuenkruge – Metjendorf – Oldenburg |

Die Datenbank enthält außerdem drei Tramlinien. Diese sind ausdrücklich nicht Teil dieser Busnetz-Ausbauphase.

## Vorgesehene Bus-Erweiterungen

| Linie | Planungskorridor | Status |
|---|---|---|
| 102 | Westerstede – Ocholt – Apen – Augustfehn – Barßel ZOB | Haltestellenfolge in beiden Richtungen erweitert; Straßenroute und Fahrplananpassung offen |
| 105 | Verlängerung bis Oldenburg ZOB | zu prüfen/planen |
| 106 | Verlängerung bis Oldenburg ZOB | zu prüfen/planen |
| 116 | Endpunkt/Anbindung Oldenburg ZOB prüfen | zu prüfen/planen |
| 117 | Oldenburg ZOB – Rastede – Wiefelstede – Westerstede | als Entwurf in Supabase angelegt; Straßenroute/Fahrplan offen |
| 118 | Leer ZOB – Nortmoor – Filsum – Detern – Augustfehn | als Entwurf in Supabase angelegt; Straßenroute/Fahrplan offen |
| 119 | Leer ZOB – Nüttermoor – Veenhusen – FCSO | als Entwurf in Supabase angelegt; Straßenroute/Fahrplan offen |
| 120 | Leer ZOB – Holtland – Hesel – Bagband – Ostgroßefehn – Wiesmoor Markt | als Entwurf in Supabase angelegt; Straßenroute/Fahrplan offen |
| 121 | Filsum – Nortmoor – Veenhusen – FCSO | als Entwurf in Supabase angelegt; Straßenroute/Fahrplan offen |

Die Korridore sind keine freigegebenen Fahrwege. Vor der Linienfestlegung sind Zwischenhalte, Straßenzugänglichkeit, Fahrzeiten, Wendepunkte und Anschlüsse zu prüfen.

## Erfassungsgebiete für die Haltestelleninventur

1. Landkreis Ammerland: Apen, Bad Zwischenahn, Edewecht, Rastede, Westerstede, Wiefelstede und alle Ortsteile.
2. Landkreis Leer: Leer, Moormerland/Veenhusen, Filsum, Nortmoor, Detern, Holtland und Hesel.
3. Ergänzende Korridore: Barßel sowie Wiesmoor und die für die Verbindung erforderlichen Orte.
4. Oldenburg: ZOB und die für die regionalen Buslinien tatsächlich benötigten Zwischenhalte.

## Haltestelleninventur – erforderliche Felder

- AVG-interne UUID
- Haltestellenname und Ortsteil
- externe Haltestellen-ID (z. B. DHID/GTFS stop_id/OSM-ID)
- Koordinaten und Genauigkeit
- Quelle und Abrufdatum
- Haltestellenbereich oder einzelner Mast
- barrierefrei-Status (nur wenn belegt)
- zugeordnete Buslinien und Richtungen
- Verkehrskalender und mindestens eine tägliche Abfahrt
- Prüfstatus: ungeprüft / geprüft / Konflikt / nicht übernommen

## Qualitätssicherung

Vor einer Datenübernahme:
1. Externe Haltestellenliste vollständig beschaffen und räumlich auf das Bedienungsgebiet filtern.
2. Dubletten zwischen Haltestellenbereich und Masten erkennen; nicht ungeprüft zusammenführen.
3. Koordinaten gegen Straßenlage und Kartenbild prüfen.
4. Haltestellen den Linien in beiden Richtungen zuordnen.
5. Für jede Haltestelle die Fahrplanabdeckung je Verkehrstag automatisiert prüfen.
6. Erst nach bestandener Prüfung die Haltestellen und Linienzuordnungen in Supabase übernehmen.
7. Danach Fahrpläne erzeugen und Fahrzeugumlauf/Flottenbedarf prüfen.

## Datenquellen und Lizenzhinweise

- VBN Open Data: GTFS-Solldaten enthalten Haltestellenverzeichnis, Koordinaten, Linien, Fahrten und Verkehrstage; laut VBN werden die Daten regelmäßig aktualisiert und stehen zur freien Verwendung bereit. Quelle: https://www.vbn.de/service/entwicklerinfos/open-data-und-open-service
- DELFI-Stops / Zentrales Haltestellenverzeichnis: kostenlose Nutzung und Download nach Registrierung; enthält DHID, Haltestellenbereiche, Masten, Koordinaten und weitere Metadaten. Quelle: https://www.delfi.de/de/leistungen-produkte/daten-dienste/
- VBN Liniennetzplan Landkreis Ammerland 2026: https://www.vbn.de/fileadmin/content/_Mobilitaet/Verkehrsangebot/Liniennetzplan_Ammerland.pdf
- Landkreis Leer Liniennetz: https://www.landkreis-leer.de/Themen/Auto-Verkehr/Nahverkehr/Liniennetz/

Hinweis: Der VBN-GTFS-Datenzugang kann eine gesonderte Datenbereitstellung/Anmeldung erfordern. DELFI-ZHV-Exporte stehen registrierten Nutzenden zur Verfügung. Bis ein vollständiger Export vorliegt, ist keine Vollständigkeit des Haltestellenbestands zu behaupten.

## Aktueller Umsetzungsstand

- Bestandsprüfung in AVG-Supabase durchgeführt: 13 Buslinien, 44 Haltestellen.
- Planungsregeln und Ausbaukorridore dokumentiert.
- 13 zusätzliche Haltestellen mit Koordinaten und externen Kennungen in Supabase angelegt: Leer ZOB, Oldenburg ZOB, Barßel ZOB, Wiesmoor Markt, Veenhusen Gesamtschule FCSO, Filsum Schule sowie Nüttermoor, Nortmoor, Detern Schule, Holtland, Hesel, Bagband und Ostgroßefehn.
- Buslinien 117–121 als Entwürfe mit Haltestellenfolgen in beiden Richtungen in Supabase angelegt. Sie sind bewusst noch nicht aktiv: Straßenrouting und vollständige Fahrpläne fehlen.
- Linie 102 wurde in beiden Richtungen bis Barßel ZOB verlängert. Die Straßenroute und die Fahrplananpassung sind noch offen.
- Nächster Schritt: Straßenrouting der fünf neuen Linien und Linie 102 prüfen, danach Fahrten je Verkehrskalender erzeugen und Mindestbedienung aller übernommenen Haltestellen validieren.
