# DrawTrafo

Koordinatentransformation von CAD-Zeichnungen (DXF) im Browser – ohne Installation,
die Daten verlassen den Rechner nicht.

**Seite:** https://steidlmichael2000-stack.github.io/DrawTrafo/ – oder `index.html`
herunterladen und per Doppelklick öffnen (läuft auch offline).

## Zwei Betriebsarten

**Zwischen Bezugssystemen** (immer über ETRS89):

| System | Verfahren |
|---|---|
| ETRS89 / UTM32 (mit oder ohne Zonenziffer 32) | – |
| DB_REF / Gauß-Krüger Streifen 3, 4, 5 | 7-Parameter-Helmert nach Ril 883.9010 (hin) bzw. EPSG:5826 (zurück) |
| DHDN / Gauß-Krüger Streifen 3, 4, 5 | NTv2-Gitter: BeTA2007 (eingebaut) oder eigene Datei, z. B. BY-KanU |

**Eigene Parameter** – Helmert in der Ebene, Schreibweise wie gl-survey
(„Transformation über Passpunkte“): Protokolltext einfügen, und Parameter und
Höhenverschiebung werden übernommen. Oder eine Passpunktliste einfügen, dann
werden die Parameter ausgeglichen (mit oder ohne Maßstab) und die Restklaffen
gezeigt. Die Restfehlerverteilung von gl-survey wird nicht nachgebildet.

Dazu in beiden Fällen ein frei wählbarer Höhen-Offset.

## Was in der Zeichnung umgerechnet wird

Linien, Polylinien (2D/3D), Punkte, Kreise, Bögen, Ellipsen, Splines, Schraffuren,
Texte, MText, Blöcke mit Attributen, Bilder. Jeder Punkt wird streng umgerechnet;
Texte, Blöcke und Bögen drehen mit der örtlichen Gitterrichtung, Radien bekommen
den örtlichen Maßstab, Text- und Blockgrößen bleiben. Blockdefinitionen und
Papierbereich bleiben unverändert, alle anderen Bytes der Datei auch.
Nur ASCII-DXF, Einheit Meter.

## NTv2-Gitterdateien

Mitgeliefert ist nur **BeTA2007** (AdV, freie Weitergabe; aus PROJ-data). Andere
Gitter unterliegen den Nutzungsbedingungen ihrer Herausgeber und werden vom
eigenen Rechner geladen. Große Dateien (BY-KanU, mehrere GB) werden nicht
vollständig gelesen, sondern nur der Ausschnitt um die Zeichnung.

## Prüfung

```
node test/test.js [zeichnung.dxf] [gitter.gsb] [ausgabeordner] [testpunkte.csv]
```

Rundläufe aller Systeme, Ebenen-Helmert, DXF hin und zurück. Mit BY-KanU
Unterfranken und den amtlichen Testpunkten der Echtumstellung (UTM32 ↔ GK4):
17 Punkte, größte Abweichung 4,6 mm bei auf cm gerundeten Sollwerten
(BeTA2007 an denselben Punkten: bis 11 cm).

## Lizenz

GPL-3.0 (Rechenkern aus TOPOVO).
