/* DrawTrafo – Prüfungen ohne Browser.
 *   node test/test.js [zeichnung.dxf] [gitter.gsb] [ausgabeordner]
 * Ohne Argumente nur die Rechenprüfungen. */
'use strict';
const fs = require('fs'), path = require('path');
for (const f of ['trafo.js', 'ntv2.js', 'dxf.js', 'beta2007.js']) require(path.join(__dirname, '..', 'js', f));
const DT = globalThis.DT;

let fehler = 0;
function pruef(name, ok, info) {
  console.log((ok ? 'ok    ' : 'FEHLER') + '  ' + name + (info ? '  (' + info + ')' : ''));
  if (!ok) fehler++;
}
const mm = v => (v * 1000).toFixed(3) + ' mm';

const bin = Buffer.from(DT.BETA2007_B64, 'base64');
const beta = DT.betaGitter(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length));

// Testpunkte UTM32 über Deutschland (Bayern, Mitte, Norden)
const PUNKTE = [[598100, 5541800, 250], [691000, 5334000, 520], [570000, 5933000, 60], [400000, 5650000, 300], [802000, 5420000, 400]];

(async () => {
  /* 1. Rundlauf UTM -> X -> UTM */
  for (const ziel of ['dbref3', 'dbref4', 'dbref5', 'dhdn3', 'dhdn4', 'dhdn5']) {
    let max = 0;
    for (const [e, n, h] of PUNKTE) {
      const g = ziel.startsWith('dhdn') ? beta : null;
      const [x, y] = DT.punkt('utm32', ziel, e, n, h, null, g);
      const [e2, n2] = DT.punkt(ziel, 'utm32', x, y, h, g, null);
      max = Math.max(max, Math.hypot(e2 - e, n2 - n));
    }
    pruef('Rundlauf UTM32 -> ' + ziel + ' -> UTM32', max < 0.002, 'max ' + mm(max));
  }

  /* 2. DB_REF: Ril-Parameter hin, EPSG:5826 zurück — zwei unabhängige Sätze */
  {
    const [x, y] = DT.punkt('utm32', 'dbref4', 598100, 5541800, 250);
    pruef('DB_REF GK4 plausibel', x > 4.3e6 && x < 4.4e6 && y > 5.54e6 && y < 5.55e6, x.toFixed(3) + ' ' + y.toFixed(3));
  }

  /* 3. Zonenziffer */
  {
    const [a] = DT.punkt('dbref4', 'utm32', 4400000, 5540000, 0, null, null, null, true);
    pruef('UTM mit Zonenziffer', a > 32e6 && a < 33e6, a.toFixed(3));
    const [b, c] = DT.punkt('utm32', 'utm32', 32598100, 5541800, 0);
    pruef('UTM mit Zonenziffer eingelesen', Math.abs(b - 598100) < 1e-6 && Math.abs(c - 5541800) < 1e-6);
  }

  /* 4. BeTA2007 gegen 7 Parameter: höchstens ein paar Meter Unterschied */
  {
    const stat = { ausserhalb: 0 };
    const [x1, y1] = DT.punkt('utm32', 'dhdn4', 598100, 5541800, 250, null, beta, stat);
    const [x2, y2] = DT.punkt('utm32', 'dhdn4', 598100, 5541800, 250, null, null, { ausserhalb: 0 });
    const d = Math.hypot(x1 - x2, y1 - y2);
    pruef('BeTA2007 vs. EPSG:1777', d > 0.01 && d < 5 && stat.ausserhalb === 0, d.toFixed(3) + ' m');
  }

  /* 4b. Helmert in der Ebene: erfundene Parameter zurückgewinnen */
  {
    const par = { tR: 181.4135, tH: -117.9973, rotGon: 399.9979145310, m: 1 };
    const f = DT.ebeneHin(par), b = DT.ebeneZurueck(par);
    const pp = [[3500100, 5500200], [3500900, 5500300], [3500500, 5500900], [3500200, 5500800]]
      .map(([R, H], i) => { const [R2, H2] = f(R, H); return { nr: 'P' + i, R, H, R2, H2 }; });
    const e = DT.ebeneAusPasspunkten(pp, false);
    const [r, h] = DT.ebeneHin(e.par)(3501000, 5501000), [r0, h0] = f(3501000, 5501000);
    pruef('Ebene: Parameter aus Passpunkten', Math.hypot(r - r0, h - h0) < 1e-6 && e.sKoord < 1e-6, 'Abw. ' + mm(Math.hypot(r - r0, h - h0)));
    const [x, y] = b(...f(3500123, 5500456));
    pruef('Ebene: hin und zurück', Math.hypot(x - 3500123, y - 5500456) < 1e-6);
    const t = DT.textLesen('Maßstab: 1.0000000000 Drehwinkel: 399.9979145310\nVerschiebung Ursprung R: 181.4135 Verschiebung Ursprung H: -117.9973\nVerschiebung H: -0.0401 Std. Höhe: 0.00367');
    pruef('Protokolltext gelesen', t.par && t.par.rotGon === 399.997914531 && t.par.tH === -117.9973 && t.dz === -0.0401);
  }

  /* 5. NTv2-Datei */
  const gsb = process.argv[3];
  if (gsb) {
    const blob = await fs.openAsBlob(gsb);
    const nt = await DT.ntv2Oeffnen(blob, path.basename(gsb));
    console.log('      Gitter ' + nt.name + ': ' + nt.teile.length + ' Teilgitter, von ' + nt.von + ' nach ' + nt.nach);
    for (const t of nt.teile) console.log(`      ${t.name} ${(t.sLat / 3600).toFixed(4)}..${(t.nLat / 3600).toFixed(4)} N, ${(-t.wLon / 3600).toFixed(4)}..${(-t.eLon / 3600).toFixed(4)} O, ${t.latInc}" x ${t.lonInc}", ${t.zeilen} x ${t.spalten}`);
    globalThis.NTV2 = nt;

    /* Amtliche Testpunkte (PktNr;R GK4;H GK4;E UTM32;N UTM32), 5. Argument */
    const csv = process.argv[5];
    if (csv) {
      const zeilen = fs.readFileSync(csv, 'latin1').split(/\r?\n/).slice(1).filter(Boolean);
      let n = 0, maxHin = 0, maxRueck = 0, sumBeta = 0;
      for (const z of zeilen) {
        const [nr, r, h, e, nn] = z.split(';');
        const [R, H, E, N] = [r, h, e, nn].map(Number);
        const [la, lo] = DT.zuEtrs('utm32', E, N, 0);
        const g = await DT.ntv2Ausschnitt(nt, la - .01, la + .01, lo - .01, lo + .01);
        if (g.leer || !g.versatz(la, lo)) continue;
        const st = { ausserhalb: 0 };
        const [r2, h2] = DT.punkt('utm32', 'dhdn4', E, N, 0, null, g, st);
        const [e2, n2] = DT.punkt('dhdn4', 'utm32', R, H, 0, g, null, st);
        const [rb, hb] = DT.punkt('utm32', 'dhdn4', E, N, 0, null, beta, st);
        if (st.ausserhalb) continue;
        n++;
        maxHin = Math.max(maxHin, Math.abs(r2 - R), Math.abs(h2 - H));
        maxRueck = Math.max(maxRueck, Math.abs(e2 - E), Math.abs(n2 - N));
        sumBeta = Math.max(sumBeta, Math.hypot(rb - R, hb - H));
      }
      pruef(`Amtliche Testpunkte UTM32 -> GK4 über ${nt.name}`, n > 0 && maxHin <= 0.006, `${n} Punkte im Gitter, größte Abweichung je Achse ${mm(maxHin)} (Werte auf cm gerundet)`);
      pruef(`Amtliche Testpunkte GK4 -> UTM32`, n > 0 && maxRueck <= 0.006, mm(maxRueck));
      console.log(`      zum Vergleich BeTA2007 an denselben Punkten: bis ${maxBetaText(sumBeta)}`);
    }
  }
  function maxBetaText(v) { return v.toFixed(3) + ' m'; }

  /* 6. DXF */
  const datei = process.argv[2];
  if (datei) {
    const u8 = new Uint8Array(fs.readFileSync(datei));
    const d = DT.dxfLesen(u8);
    const b = DT.dxfBereich(d);
    pruef('DXF gelesen', !!b, b && `${b.n} Punkte, ${b.xmin.toFixed(0)}..${b.xmax.toFixed(0)} / ${b.ymin.toFixed(0)}..${b.ymax.toFixed(0)}`);
    const von = DT.erkennen((b.xmin + b.xmax) / 2).sys;
    const aus = process.argv[4];
    const ziele = ['dbref4', 'dhdn4'];
    let gitterNt = null;
    if (globalThis.NTV2) {
      let latMin = 90, latMax = -90, lonMin = 180, lonMax = -180;
      for (const x of [b.xmin, b.xmax]) for (const y of [b.ymin, b.ymax]) {
        const [la, lo] = DT.zuEtrs(von, x, y, 0);
        latMin = Math.min(latMin, la); latMax = Math.max(latMax, la); lonMin = Math.min(lonMin, lo); lonMax = Math.max(lonMax, lo);
      }
      gitterNt = await DT.ntv2Ausschnitt(globalThis.NTV2, latMin - .02, latMax + .02, lonMin - .02, lonMax + .02);
      pruef('NTv2-Ausschnitt geladen', !gitterNt.leer, gitterNt.name);
      if (!gitterNt.leer) {
        // Vergleich BeTA2007 / NTv2 an der Mitte
        const mx = (b.xmin + b.xmax) / 2, my = (b.ymin + b.ymax) / 2;
        const st = { ausserhalb: 0 };
        const [x1, y1] = DT.punkt(von, 'dhdn4', mx, my, 0, null, gitterNt, st);
        const [x2, y2] = DT.punkt(von, 'dhdn4', mx, my, 0, null, beta, st);
        pruef('NTv2 vs. BeTA2007 an der Mitte', st.ausserhalb === 0 && Math.hypot(x1 - x2, y1 - y2) < 1,
          `NTv2 ${x1.toFixed(3)} ${y1.toFixed(3)}, BeTA ${x2.toFixed(3)} ${y2.toFixed(3)}, Abstand ${Math.hypot(x1 - x2, y1 - y2).toFixed(3)} m`);
        const [e3, n3] = DT.punkt('dhdn4', von, x1, y1, 0, gitterNt, null);
        pruef('Rundlauf über NTv2', Math.hypot(e3 - mx, n3 - my) < 0.002, mm(Math.hypot(e3 - mx, n3 - my)));
        ziele.push('dhdn4-ntv2');
      }
    }
    for (const z of ziele) {
      const nach = z.replace('-ntv2', '');
      const g = z.endsWith('ntv2') ? gitterNt : beta;
      const st = { ausserhalb: 0 };
      const t0 = Date.now();
      const r = DT.dxfUmrechnen(d, { p: (x, y, zz) => DT.punkt(von, nach, x, y, zz, null, g, st) }, { dz: 0 });
      const ms = Date.now() - t0;
      const text = Buffer.from(r.bytes).toString('latin1');
      const nanFrei = !/\n\s*(NaN|Infinity|-Infinity)\s*\r?\n/.test(text);
      const d2 = DT.dxfLesen(r.bytes), b2 = DT.dxfBereich(d2);
      pruef(`DXF -> ${z}`, nanFrei && b2 && st.ausserhalb === 0 && d2.paare.length >= d.paare.length,
        `${r.stat.umgerechnet} Objekte, ausgelassen ${JSON.stringify(r.stat.ausgelassen)}, ${ms} ms, neu ${b2.xmin.toFixed(1)}..${b2.xmax.toFixed(1)} / ${b2.ymin.toFixed(1)}..${b2.ymax.toFixed(1)}`);
      // Jede Zeile außerhalb der geänderten Zahlen gleich? -> Anzahl Zeilen gleich bis auf Einfügungen
      if (aus) fs.writeFileSync(path.join(aus, path.basename(datei, '.dxf') + '_' + z + '.dxf'), r.bytes);
      // Rundlauf der Datei zurück nach UTM
      const r2 = DT.dxfUmrechnen(d2, { p: (x, y, zz) => DT.punkt(nach, von, x, y, zz, g, null, st) }, { dz: 0 });
      const d3 = DT.dxfLesen(r2.bytes);
      let max = 0, wo = '', typ = '';
      const [es] = d.sek.ENTITIES;
      let eingefuegt = 0;
      for (let i = es, j = d3.sek.ENTITIES[0]; i < d.paare.length && j < d3.paare.length; i++, j++) {
        const a = d.paare[i];
        // eingefügte Paare (Drehung 50, MTEXT-Richtung 11/21/31) überspringen
        while (j < d3.paare.length && d3.paare[j].c !== a.c && [50, 11, 21, 31].includes(d3.paare[j].c)) { j++; eingefuegt++; }
        const c = d3.paare[j];
        if (a.c === 0) typ = a.v.trim();
        if (a.c !== c.c) { wo += ' [Versatz bei Paar ' + i + ']'; break; }
        if ((a.c >= 10 && a.c <= 18) || (a.c >= 20 && a.c <= 28)) {
          const v1 = parseFloat(a.v), v2 = parseFloat(c.v);
          if (Math.abs(v1) > 1000 && Math.abs(v1 - v2) > max) { max = Math.abs(v1 - v2); wo = `${typ} Zeile ${a.z + 1} Code ${a.c}: ${a.v.trim()} -> ${c.v.trim()}`; }
        }
      }
      pruef(`DXF Rundlauf ${z} -> zurück`, max < 0.002 && !wo.includes('Versatz'), 'max ' + mm(max) + ', ' + eingefuegt + ' Paare eingefügt ' + wo);
    }
  }

  console.log(fehler ? `\n${fehler} Fehler` : '\nalles in Ordnung');
  process.exitCode = fehler ? 1 : 0;
})();
