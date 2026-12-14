# DrawTrafo

Koordinatentransformation von CAD-Zeichnungen (DXF) im Browser – ohne Installation,
die Daten verlassen den Rechner nicht.

Geplante Wege (immer über ETRS89):

| Von | Nach | Verfahren |
|---|---|---|
| ETRS89 / UTM32 | DHDN / Gauß-Krüger | NTv2-Gitterdatei |
| ETRS89 / UTM32 | DB_REF / Gauß-Krüger | 7-Parameter-Helmert (DB) |
| DB_REF / Gauß-Krüger | DHDN / Gauß-Krüger | Helmert rückwärts + NTv2 |
| … und jeweils umgekehrt | | |

Dazu ein frei wählbarer Höhen-Offset.

## NTv2-Gitterdateien

Die Gitterdateien werden **nicht** mitgeliefert – sie unterliegen den
Nutzungsbedingungen ihrer Herausgeber. DrawTrafo lädt die Datei vom eigenen
Rechner. Bezugsquellen:

- **BeTA2007** (Deutschland, Dezimetergenauigkeit) – AdV/BKG, z. B. über das LDBV
- **NTv2 BY-SAPOS** (Bayern, 3–5 cm) – Downloadbereich von SAPOS Bayern
- **BY-KanU** (Bayern, Katastergenauigkeit) – vom LDBV seit Ende 2024 nicht mehr angeboten

Große Dateien (BY-KanU, mehrere GB) werden nicht vollständig geladen; gelesen
werden nur die benötigten Gitterzellen.

## Stand

In Entwicklung. Zunächst nur DXF (ASCII).
