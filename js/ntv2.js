/* DrawTrafo – NTv2-Gitterdateien (*.gsb) lesen.
 *
 * Die Datei wird NICHT ganz geladen (BY-KanU ist mehrere GB groß): erst die Köpfe,
 * dann nur der Ausschnitt, den die Zeichnung braucht (Blob.slice). Funktioniert im
 * Browser mit einem File und in Node mit fs.openAsBlob.
 *
 * Aufbau NTv2: Sätze zu 16 Byte (8 Byte Name, 8 Byte Wert). Kopf 11 Sätze, je
 * Teilgitter 11 Sätze Kopf + GS_COUNT Knoten zu 4 Float32 (Versatz Breite, Versatz
 * Länge, Genauigkeit Breite, Länge) in Bogensekunden. LÄNGEN SIND WEST-POSITIV.
 * Knoten von Süden nach Norden, in der Zeile von Osten nach Westen. */
(function (g) {
  'use strict';

  const SATZ = 16;

  function satzLesen(dv, pos, le) {
    let name = '';
    for (let i = 0; i < 8; i++) name += String.fromCharCode(dv.getUint8(pos + i));
    name = name.trim();
    let text = '';
    for (let i = 8; i < 16; i++) text += String.fromCharCode(dv.getUint8(pos + i));
    return { name, int: dv.getInt32(pos + 8, le), dbl: dv.getFloat64(pos + 8, le), text: text.replace(/\0/g, '').trim() };
  }

  async function lesen(blob, von, laenge) {
    return new DataView(await blob.slice(von, von + laenge).arrayBuffer());
  }

  /** Köpfe lesen. Gibt { name, le, teile: [...] } zurück. */
  async function oeffnen(blob, name) {
    const kopf = await lesen(blob, 0, 11 * SATZ);
    let le = true;
    if (satzLesen(kopf, 0, true).int !== 11) {
      le = false;
      if (satzLesen(kopf, 0, false).int !== 11) throw new Error('Keine NTv2-Datei (NUM_OREC ≠ 11)');
    }
    const k = {};
    for (let i = 0; i < 11; i++) { const s = satzLesen(kopf, i * SATZ, le); k[s.name] = s; }
    const anzahl = k.NUM_FILE.int, typ = k.GS_TYPE ? k.GS_TYPE.text : 'SECONDS';
    if (!/^SECONDS/i.test(typ)) throw new Error('GS_TYPE ' + typ + ' wird nicht unterstützt');
    const teile = [];
    let pos = 11 * SATZ;
    for (let t = 0; t < anzahl; t++) {
      const dv = await lesen(blob, pos, 11 * SATZ);
      const s = {};
      for (let i = 0; i < 11; i++) { const r = satzLesen(dv, i * SATZ, le); s[r.name] = r; }
      const sLat = s.S_LAT.dbl, nLat = s.N_LAT.dbl, eLon = s.E_LONG.dbl, wLon = s.W_LONG.dbl;
      const latInc = s.LAT_INC.dbl, lonInc = s.LONG_INC.dbl, count = s.GS_COUNT.int;
      const zeilen = Math.round((nLat - sLat) / latInc) + 1, spalten = Math.round((wLon - eLon) / lonInc) + 1;
      if (zeilen * spalten !== count) throw new Error('Teilgitter ' + s.SUB_NAME.text + ': GS_COUNT passt nicht');
      teile.push({ name: s.SUB_NAME.text, eltern: s.PARENT.text, sLat, nLat, eLon, wLon, latInc, lonInc,
        zeilen, spalten, daten: pos + 11 * SATZ });
      pos += 11 * SATZ + count * SATZ;
    }
    return { name: name || 'NTv2', blob, le, von: k.SYSTEM_F && k.SYSTEM_F.text, nach: k.SYSTEM_T && k.SYSTEM_T.text, teile };
  }

  /** Teilgitter, das den Punkt (Grad, Ost positiv) enthält — das feinste. */
  function teilFuer(ntv2, lat, lon) {
    const ls = lat * 3600, lw = -lon * 3600;
    let best = null;
    for (const t of ntv2.teile) {
      if (ls < t.sLat || ls > t.nLat || lw < t.eLon || lw > t.wLon) continue;
      if (!best || t.latInc < best.latInc) best = t;
    }
    return best;
  }

  /** Ausschnitt laden (Grad, Ost positiv) und ein Gitter mit versatz() zurückgeben.
   *  Punkte außerhalb des geladenen Ausschnitts liefern null. */
  async function ausschnitt(ntv2, latMin, latMax, lonMin, lonMax) {
    const t = teilFuer(ntv2, (latMin + latMax) / 2, (lonMin + lonMax) / 2);
    if (!t) return { name: ntv2.name, leer: true, versatz: () => null };
    const r0 = Math.max(0, Math.floor((latMin * 3600 - t.sLat) / t.latInc) - 1);
    const r1 = Math.min(t.zeilen - 1, Math.ceil((latMax * 3600 - t.sLat) / t.latInc) + 1);
    const c0 = Math.max(0, Math.floor((-lonMax * 3600 - t.eLon) / t.lonInc) - 1);
    const c1 = Math.min(t.spalten - 1, Math.ceil((-lonMin * 3600 - t.eLon) / t.lonInc) + 1);
    const nz = r1 - r0 + 1, ns = c1 - c0 + 1;
    if (nz < 2 || ns < 2) return { name: ntv2.name, leer: true, versatz: () => null };
    const werte = new Float32Array(nz * ns * 2);
    await Promise.all(Array.from({ length: nz }, async (_, i) => {
      const r = r0 + i;
      const dv = await lesen(ntv2.blob, t.daten + (r * t.spalten + c0) * SATZ, ns * SATZ);
      for (let j = 0; j < ns; j++) {
        werte[(i * ns + j) * 2] = dv.getFloat32(j * SATZ, ntv2.le);
        werte[(i * ns + j) * 2 + 1] = dv.getFloat32(j * SATZ + 4, ntv2.le);
      }
    }));
    return {
      name: ntv2.name + (t.name ? ' / ' + t.name : ''),
      teil: t,
      versatz(lat, lon) {
        const fr = (lat * 3600 - t.sLat) / t.latInc - r0, fc = (-lon * 3600 - t.eLon) / t.lonInc - c0;
        if (!(fr >= 0 && fc >= 0 && fr <= nz - 1 && fc <= ns - 1)) return null;
        const i = Math.min(nz - 2, Math.floor(fr)), j = Math.min(ns - 2, Math.floor(fc)), u = fc - j, v = fr - i;
        const w = (ii, jj, k) => werte[((ii) * ns + jj) * 2 + k];
        const bil = k => (1 - v) * ((1 - u) * w(i, j, k) + u * w(i, j + 1, k)) + v * ((1 - u) * w(i + 1, j, k) + u * w(i + 1, j + 1, k));
        const dLat = bil(0), dLonWest = bil(1);
        if (!Number.isFinite(dLat) || !Number.isFinite(dLonWest)) return null;
        return [dLat / 3600, -dLonWest / 3600];
      }
    };
  }

  g.DT = Object.assign(g.DT || {}, { ntv2Oeffnen: oeffnen, ntv2Ausschnitt: ausschnitt });
})(typeof window !== 'undefined' ? window : globalThis);
