/* DrawTrafo – Rechenkern: Ellipsoid, Gauß-Krüger/UTM, Helmert, Gitterversatz.
 *
 * Formeln und DB_REF-Parameter übernommen aus TOPOVO (gleicher Autor, GPL-3.0),
 * dort gegen proj4 geprüft (laser-werk.js, app.js).
 *
 * Systeme (Schlüssel):
 *   'utm32'      ETRS89 / UTM Zone 32, Rechtswert mit oder ohne Zonenziffer 32
 *   'dbref3..5'  DB_REF / Gauß-Krüger Streifen 3, 4, 5 (Bessel)
 *   'dhdn3..5'   DHDN / Gauß-Krüger Streifen 3, 4, 5 (Bessel), über eine Gitterdatei
 *
 * Gerechnet wird immer über ETRS89 (Breite, Länge in Grad). */
(function (g) {
  'use strict';

  const ELL_GRS80 = { a: 6378137, f: 1 / 298.257222101 };
  const ELL_BESSEL = { a: 6377397.155, f: 1 / 299.1528128 };

  /* Coordinate Frame: Verschiebung in m, Drehung in Bogensekunden, Maßstab in ppm.
   * DBREF_HIN  ETRS89 -> DB_REF, Ril 883.9010 (gültig ab 01.08.2024) Abschnitt 7.
   *            Die Transformation DEFINIERT DB_REF, gilt also als fehlerfrei.
   * DBREF_RUECK DB_REF -> ETRS89, EPSG:5826 "DB_REF to ETRS89 (1)".
   * DHDN_RUECK DHDN -> ETRS89, EPSG:1777 (1-3 m) - nur Notlösung außerhalb des Gitters. */
  const DBREF_HIN = { tx: -584.9567, ty: -107.7277, tz: -413.8036,
    rx: 1.1155257601, ry: 0.2824170155, rz: -3.1384505907, s: -7.992171 };
  const DBREF_RUECK = { tx: 584.9636, ty: 107.7175, tz: 413.8067,
    rx: -1.1155214628, ry: -0.2824339890, rz: 3.1384490633, s: 7.992235 };
  const DHDN_RUECK = { tx: 598.1, ty: 73.7, tz: 418.2, rx: -0.202, ry: -0.045, rz: 2.455, s: 6.7 };

  /* Geoidhöhe fest 47 m (Bayern 45-50 m). Nur für die Ellipsoidhöhe im Helmert:
   * die Drehungen verschieben die Lage um ~1 cm je 500 m Höhenfehler, 3 m daneben
   * sind 0,05 mm. */
  const GEOID = 47;

  function ellXyz(lat, lon, h, { a, f }) {
    const p = lat * Math.PI / 180, l = lon * Math.PI / 180, e2 = f * (2 - f);
    const N = a / Math.sqrt(1 - e2 * Math.sin(p) ** 2);
    return [(N + h) * Math.cos(p) * Math.cos(l), (N + h) * Math.cos(p) * Math.sin(l), (N * (1 - e2) + h) * Math.sin(p)];
  }

  function ellAusXyz([x, y, z], { a, f }) {
    const e2 = f * (2 - f), r = Math.hypot(x, y);
    let p = Math.atan2(z, r * (1 - e2)), h = 0;
    for (let i = 0; i < 8; i++) {
      const N = a / Math.sqrt(1 - e2 * Math.sin(p) ** 2);
      h = r / Math.cos(p) - N;
      p = Math.atan2(z, r * (1 - e2 * N / (N + h)));
    }
    return [p * 180 / Math.PI, Math.atan2(y, x) * 180 / Math.PI, h];
  }

  /** Transversale Mercator nach Krüger (4. Ordnung): [lat, lon] -> [Rechts, Hoch]. */
  function tmHin(lat, lon, { a, f }, l0, k0, e0) {
    const n = f / (2 - f), n2 = n * n, n3 = n2 * n, n4 = n3 * n;
    const A = a / (1 + n) * (1 + n2 / 4 + n4 / 64);
    const alpha = [n / 2 - 2 * n2 / 3 + 5 * n3 / 16 + 41 * n4 / 180, 13 * n2 / 48 - 3 * n3 / 5 + 557 * n4 / 1440,
      61 * n3 / 240 - 103 * n4 / 140, 49561 * n4 / 161280];
    const p = lat * Math.PI / 180, l = (lon - l0) * Math.PI / 180, ex = 2 * Math.sqrt(n) / (1 + n);
    const t = Math.sinh(Math.atanh(Math.sin(p)) - ex * Math.atanh(ex * Math.sin(p)));
    const xi1 = Math.atan2(t, Math.cos(l)), eta1 = Math.atanh(Math.sin(l) / Math.sqrt(1 + t * t));
    let xi = xi1, eta = eta1;
    for (let j = 1; j <= 4; j++) {
      xi += alpha[j - 1] * Math.sin(2 * j * xi1) * Math.cosh(2 * j * eta1);
      eta += alpha[j - 1] * Math.cos(2 * j * xi1) * Math.sinh(2 * j * eta1);
    }
    return [e0 + k0 * A * eta, k0 * A * xi];
  }

  /** Rückweg: [Rechts, Hoch] -> [lat, lon] in Grad. */
  function tmZurueck(e, nord, { a, f }, l0, k0, e0) {
    const n = f / (2 - f), n2 = n * n, n3 = n2 * n, n4 = n3 * n;
    const A = a / (1 + n) * (1 + n2 / 4 + n4 / 64);
    const beta = [n / 2 - 2 * n2 / 3 + 37 * n3 / 96 - n4 / 360, n2 / 48 + n3 / 15 - 437 * n4 / 1440,
      17 * n3 / 480 - 37 * n4 / 840, 4397 * n4 / 161280];
    const delta = [2 * n - 2 * n2 / 3 - 2 * n3 + 116 * n4 / 45, 7 * n2 / 3 - 8 * n3 / 5 - 227 * n4 / 45,
      56 * n3 / 15 - 136 * n4 / 35, 4279 * n4 / 630];
    const xi = nord / (k0 * A), eta = (e - e0) / (k0 * A);
    let xi1 = xi, eta1 = eta;
    for (let j = 1; j <= 4; j++) {
      xi1 -= beta[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
      eta1 -= beta[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
    }
    const chi = Math.asin(Math.sin(xi1) / Math.cosh(eta1));
    let p = chi;
    for (let j = 1; j <= 4; j++) p += delta[j - 1] * Math.sin(2 * j * chi);
    return [p * 180 / Math.PI, l0 + Math.atan2(Math.sinh(eta1), Math.cos(xi1)) * 180 / Math.PI];
  }

  /** Helmert (Coordinate Frame) X' = T + m·R·X auf geografischen Koordinaten. */
  function helmert(lat, lon, h, par, von, nach) {
    const [x, y, z] = ellXyz(lat, lon, h, von);
    const sek = Math.PI / 180 / 3600, rx = par.rx * sek, ry = par.ry * sek, rz = par.rz * sek;
    const m = 1 + par.s * 1e-6;
    return ellAusXyz([par.tx + m * (x + rz * y - ry * z), par.ty + m * (-rz * x + y + rx * z),
      par.tz + m * (ry * x - rx * y + z)], nach);
  }

  /* ---------- Systeme ---------- */

  /** Höhe aus Z nur, wenn sie wie eine Geländehöhe aussieht (sonst 0). */
  const hoehe = z => (Number.isFinite(z) && z > -500 && z < 5000 ? z : 0);

  function art(sys) {
    if (sys === 'utm32') return { typ: 'utm' };
    const m = /^(dbref|dhdn)([345])$/.exec(sys);
    if (!m) throw new Error('Unbekanntes System: ' + sys);
    return { typ: m[1], streifen: Number(m[2]) };
  }

  /** Planwerte im System sys -> ETRS89 [lat, lon]. gitter nur für DHDN nötig.
   *  stat zählt Punkte außerhalb des Gitters (Notlösung Helmert). */
  function zuEtrs(sys, x, y, z, gitter, stat) {
    const a = art(sys);
    if (a.typ === 'utm') {
      const e = x >= 1e7 ? x - Math.floor(x / 1e6) * 1e6 : x;   // 32 vorn abschneiden
      return tmZurueck(e, y, ELL_GRS80, 9, 0.9996, 500000);
    }
    const s = a.streifen;
    const [pb, lb] = tmZurueck(x, y, ELL_BESSEL, 3 * s, 1, s * 1e6 + 500000);
    if (a.typ === 'dbref') return helmert(pb, lb, hoehe(z), DBREF_RUECK, ELL_BESSEL, ELL_GRS80);
    const v = gitter && gitter.versatz(pb, lb);
    if (v) return [pb + v[0], lb + v[1]];
    if (stat) stat.ausserhalb++;
    return helmert(pb, lb, hoehe(z), DHDN_RUECK, ELL_BESSEL, ELL_GRS80);
  }

  /** ETRS89 [lat, lon] -> Planwerte [Rechts, Hoch] im System sys. */
  function ausEtrs(sys, lat, lon, z, gitter, stat, mitZone) {
    const a = art(sys);
    if (a.typ === 'utm') {
      const [e, n] = tmHin(lat, lon, ELL_GRS80, 9, 0.9996, 500000);
      return [mitZone ? e + 32e6 : e, n];
    }
    const s = a.streifen;
    let pb, lb;
    if (a.typ === 'dbref') {
      [pb, lb] = helmert(lat, lon, hoehe(z) + GEOID, DBREF_HIN, ELL_GRS80, ELL_BESSEL);
    } else {
      // Gitter rückwärts: der Versatz gilt an der DHDN-Lage, also iterieren
      pb = lat; lb = lon;
      let ok = !!gitter;
      for (let i = 0; ok && i < 6; i++) {
        const v = gitter.versatz(pb, lb);
        if (!v) ok = false; else { pb = lat - v[0]; lb = lon - v[1]; }
      }
      if (!ok) {
        if (stat) stat.ausserhalb++;
        // Umkehrung von EPSG:1777 durch Iteration (Parameter klein, 3 Schritte reichen)
        pb = lat; lb = lon;
        for (let i = 0; i < 4; i++) {
          const [p2, l2] = helmert(pb, lb, hoehe(z), DHDN_RUECK, ELL_BESSEL, ELL_GRS80);
          pb += lat - p2; lb += lon - l2;
        }
      }
    }
    return tmHin(pb, lb, ELL_BESSEL, 3 * s, 1, s * 1e6 + 500000);
  }

  /** Planwert -> Planwert. Gibt [x', y'] zurück. */
  function punkt(von, nach, x, y, z, gv, gn, stat, mitZone) {
    const [lat, lon] = zuEtrs(von, x, y, z, gv, stat);
    return ausEtrs(nach, lat, lon, z, gn, stat, mitZone);
  }

  /** Vorschlag für das Quellsystem aus einem Rechtswert. */
  function erkennen(x) {
    if (x >= 32e6 && x < 33e6) return { sys: 'utm32', text: 'UTM32 mit Zonenziffer' };
    if (x >= 2e5 && x < 9e5) return { sys: 'utm32', text: 'UTM32 ohne Zonenziffer' };
    const s = Math.floor(x / 1e6);
    if (s >= 3 && s <= 5) return { sys: 'dbref' + s, text: 'Gauß-Krüger Streifen ' + s + ' (DB_REF oder DHDN – bitte wählen)' };
    return { sys: null, text: 'nicht erkannt' };
  }

  /** Streifen, dessen Mittelmeridian der Länge am nächsten liegt. */
  const streifenFuer = lon => Math.min(5, Math.max(3, Math.round(lon / 3)));

  /* ---------- Gitter ----------
   * Ein Gitter liefert versatz(latDhdn, lonDhdn) -> [dLat, dLon] in Grad (Länge Ost
   * positiv), so dass ETRS89 = DHDN + Versatz; null außerhalb. */

  /** BeTA2007 aus der Datei beta2007.bin (TOPOVO): zwei Float32-Ebenen (Breite, Länge
   *  Ost positiv) in Bogensekunden, 84 Zeilen ab 55,3° N in 0,1° nach Süden, 62 Spalten
   *  ab 5,5° O in 1/6°. Quelle de_adv_BETA2007.tif aus PROJ-data (AdV: freie Weitergabe). */
  function betaGitter(buf) {
    const B = { lon0: 5.5, lat0: 55.3, dLon: 1 / 6, dLat: 0.1, w: 62, h: 84 };
    if (buf.byteLength !== B.w * B.h * 8) throw new Error('BeTA2007: Datei unvollständig');
    const gw = new Float32Array(buf);
    return {
      name: 'BeTA2007 (AdV, Dezimetergenauigkeit)',
      versatz(lat, lon) {
        const fx = (lon - B.lon0) / B.dLon, fy = (B.lat0 - lat) / B.dLat;
        if (!(fx >= 0 && fy >= 0 && fx <= B.w - 1 && fy <= B.h - 1)) return null;
        const i = Math.min(B.w - 2, Math.floor(fx)), j = Math.min(B.h - 2, Math.floor(fy)), u = fx - i, v = fy - j;
        const wert = (eb, ii, jj) => gw[eb * B.w * B.h + jj * B.w + ii];
        const bil = eb => (1 - v) * ((1 - u) * wert(eb, i, j) + u * wert(eb, i + 1, j))
          + v * ((1 - u) * wert(eb, i, j + 1) + u * wert(eb, i + 1, j + 1));
        return [bil(0) / 3600, bil(1) / 3600];
      }
    };
  }

  /* ---------- Helmert in der Ebene (eigene Parameter, z. B. aus gl-survey) ----------
   * Schreibweise wie gl-survey ("Transformation über Passpunkte"), geodätisch,
   * Drehwinkel im Uhrzeigersinn in gon:
   *   R' = tR + m·( R·cos α + H·sin α)
   *   H' = tH + m·(−R·sin α + H·cos α)
   * Nachgerechnet an einem Protokoll von gl-survey 6.3 (Passpunkte DHDN GK3 -> DB_REF GK3).
   * Die "Restfehlerverteilung" von gl-survey (Verteilung der Restklaffen auf die
   * Neupunkte) ist damit NICHT nachgebildet - nur die Parameter. */
  function ebeneHin(par) {
    const a = par.rotGon * Math.PI / 200, m = par.m || 1, c = Math.cos(a), s = Math.sin(a);
    return (R, H) => [par.tR + m * (R * c + H * s), par.tH + m * (-R * s + H * c)];
  }
  function ebeneZurueck(par) {
    const a = par.rotGon * Math.PI / 200, m = par.m || 1, c = Math.cos(a), s = Math.sin(a);
    return (R, H) => { const u = (R - par.tR) / m, v = (H - par.tH) / m; return [u * c - v * s, u * s + v * c]; };
  }

  /** Parameter aus Passpunkten [{nr, R, H, R2, H2}] nach kleinsten Quadraten.
   *  mitMassstab false = Maßstab 1 (wie "Helmerttransf. ohne Maßstab").
   *  Gibt { par, rest: [{nr, vR, vH}], sKoord } zurück; v = Ziel − Rechnung. */
  function ebeneAusPasspunkten(pp, mitMassstab) {
    const n = pp.length;
    if (n < 2) throw new Error('Mindestens 2 Passpunkte nötig');
    let sx = 0, sy = 0, sX = 0, sY = 0;
    for (const p of pp) { sx += p.R; sy += p.H; sX += p.R2; sY += p.H2; }
    const cx = sx / n, cy = sy / n, cX = sX / n, cY = sY / n;
    let num1 = 0, num2 = 0, den = 0;
    for (const p of pp) {
      const x = p.R - cx, y = p.H - cy, X = p.R2 - cX, Y = p.H2 - cY;
      num1 += x * X + y * Y; num2 += x * Y - y * X; den += x * x + y * y;
    }
    // mathematisch: X = k·cosθ·x − k·sinθ·y ; geodätisch α = −θ
    let ka = num1 / den, kb = num2 / den;
    const k = mitMassstab ? Math.hypot(ka, kb) : 1, th = Math.atan2(kb, ka);
    const alpha = -th, c = Math.cos(alpha), s = Math.sin(alpha);
    const par = { m: k, rotGon: ((alpha * 200 / Math.PI) % 400 + 400) % 400 };
    par.tR = cX - k * (cx * c + cy * s);
    par.tH = cY - k * (-cx * s + cy * c);
    const f = ebeneHin(par);
    let qs = 0;
    const rest = pp.map(p => { const [r, h] = f(p.R, p.H); const vR = p.R2 - r, vH = p.H2 - h; qs += vR * vR + vH * vH; return { nr: p.nr, vR, vH }; });
    const u = mitMassstab ? 4 : 3, f2 = 2 * n - u;
    return { par, rest, sKoord: f2 > 0 ? Math.sqrt(qs / f2) : 0 };
  }

  /** Eingefügten Text lesen: gl-survey-Protokoll (Parameter, Passpunkte) oder eine
   *  Passpunktliste. Gibt { par: {tR,tH,rotGon,m} | null, dz: Zahl | null, pp: [...] }. */
  function textLesen(text) {
    const z = s => Number(String(s).replace(/^(-?\d+),(\d+)$/, '$1.$2'));
    const such = re => { const m = re.exec(text); return m ? z(m[1]) : null; };
    const NUM = '(-?\\d+(?:[.,]\\d+)?)';
    const rot = such(new RegExp('Drehwinkel:\\s*' + NUM)), tR = such(new RegExp('Verschiebung Ursprung R:\\s*' + NUM)),
      tH = such(new RegExp('Verschiebung Ursprung H:\\s*' + NUM)), m = such(new RegExp('Ma(?:ß|ss)stab:\\s*' + NUM)),
      dz = such(new RegExp('(?:^|\\n)\\s*Verschiebung H:\\s*' + NUM));
    const par = rot !== null && tR !== null && tH !== null ? { tR, tH, rotGon: rot, m: m || 1 } : null;
    // Passpunkte: im Protokoll nur zwischen "Passpunkte" und "Restklaffen"
    let teil = text;
    const a = text.search(/\n\s*Passpunkte\s*\n/), b = text.search(/\n\s*Restklaffen/);
    if (a >= 0) teil = text.slice(a, b > a ? b : undefined);
    const pp = [];
    let offen = null;
    for (const zeile of teil.split(/\r?\n/)) {
      const tok = zeile.trim().split(/[\s;\t]+/).filter(Boolean);
      if (!tok.length) continue;
      const gross = tok.map(z).filter(v => Number.isFinite(v) && Math.abs(v) >= 1e5);
      const name = Number.isFinite(z(tok[0])) ? null : tok[0];
      if (gross.length >= 4) { pp.push({ nr: name || String(pp.length + 1), R: gross[0], H: gross[1], R2: gross[2], H2: gross[3] }); offen = null; }
      else if (gross.length >= 2) {
        if (offen && !name) { pp.push({ nr: offen.nr, R: offen.R, H: offen.H, R2: gross[0], H2: gross[1] }); offen = null; }
        else offen = { nr: name || String(pp.length + 1), R: gross[0], H: gross[1] };
      }
    }
    return { par, dz, pp };
  }

  g.DT = Object.assign(g.DT || {}, {
    ELL_GRS80, ELL_BESSEL, tmHin, tmZurueck, helmert, art, zuEtrs, ausEtrs, punkt,
    erkennen, streifenFuer, betaGitter, ebeneHin, ebeneZurueck, ebeneAusPasspunkten, textLesen
  });
})(typeof window !== 'undefined' ? window : globalThis);
