/* DrawTrafo – ASCII-DXF umrechnen.
 *
 * Die Datei wird Byte für Byte übernommen; geändert werden nur Zahlen (Koordinaten,
 * Winkel, Radien) in der Sektion ENTITIES, dazu $EXTMIN/$EXTMAX und die Mitte der
 * aktiven Ansicht. Blockdefinitionen bleiben unberührt (lokale Koordinaten).
 *
 * Punkte werden einzeln streng umgerechnet. Winkel (Text, Block, Bogen) bekommen die
 * örtliche Drehung dazu, Radien den örtlichen Maßstab; Text- und Blockgrößen
 * bleiben, wie sie sind. Ort ist jeweils der Bezugspunkt (Gruppe 10) des Objekts.
 *
 * Papierbereich (Gruppe 67 = 1) wird nicht angefasst. */
(function (g) {
  'use strict';

  /* ---------- Bytes <-> Text, verlustfrei für jede Codepage ---------- */
  function bytesZuText(u8) {
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return s;
  }
  function textZuBytes(s) {
    const u8 = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i) & 0xff;
    return u8;
  }

  /* ---------- Einlesen ---------- */
  function lesen(u8) {
    const kopf = bytesZuText(u8.subarray(0, 22));
    if (kopf.startsWith('AutoCAD Binary DXF')) throw new Error('Binäres DXF wird nicht unterstützt – bitte als ASCII-DXF speichern.');
    const text = bytesZuText(u8);
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const zeilen = text.split(/\r?\n/);
    const paare = [];
    for (let k = 0; k + 1 < zeilen.length; k += 2) {
      const c = parseInt(zeilen[k], 10);
      if (!Number.isFinite(c)) throw new Error('Kein gültiges DXF (Zeile ' + (k + 1) + ')');
      paare.push({ c, v: zeilen[k + 1], z: k + 1 });
    }
    // Sektionen
    const sek = {};
    for (let i = 0; i < paare.length - 1; i++) {
      if (paare[i].c === 0 && paare[i].v.trim() === 'SECTION' && paare[i + 1].c === 2) {
        const name = paare[i + 1].v.trim();
        let j = i + 2;
        while (j < paare.length && !(paare[j].c === 0 && paare[j].v.trim() === 'ENDSEC')) j++;
        sek[name] = [i + 2, j];
        i = j;
      }
    }
    if (!sek.ENTITIES) throw new Error('Keine Sektion ENTITIES gefunden');
    return { zeilen, eol, paare, sek, endetMitUmbruch: text.endsWith('\n') };
  }

  /** Objekte der Sektion ENTITIES: [{ typ, a, b }] mit Paar-Indizes [a, b). */
  function objekte(d) {
    const [s, e] = d.sek.ENTITIES, liste = [];
    let start = -1;
    for (let i = s; i <= e; i++) {
      if (i === e || d.paare[i].c === 0) {
        if (start >= 0) liste.push({ typ: d.paare[start].v.trim(), a: start, b: i });
        start = i;
      }
    }
    return liste;
  }

  const zahl = p => parseFloat(p.v);

  /** Bereich der Koordinaten (alle 10/20-Paare, die nach Planwerten aussehen). */
  function bereich(d) {
    let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity, n = 0;
    for (const o of objekte(d)) {
      if (o.typ === 'POLYLINE' || o.typ === 'HATCH') continue; // Kopfpunkt ist kein Planwert
      if (istPapier(d, o)) continue;
      for (let i = o.a; i < o.b - 1; i++) {
        const p = d.paare[i];
        if (p.c === 10 && d.paare[i + 1].c === 20) {
          const x = zahl(p), y = zahl(d.paare[i + 1]);
          if (!(x > 1000 && y > 1000)) continue;   // Nullpunkte, gespiegelte OCS-Werte
          if (x < xmin) xmin = x; if (x > xmax) xmax = x; if (y < ymin) ymin = y; if (y > ymax) ymax = y; n++;
        }
      }
    }
    return n ? { xmin, xmax, ymin, ymax, n } : null;
  }

  function istPapier(d, o) {
    for (let i = o.a; i < o.b; i++) if (d.paare[i].c === 67 && d.paare[i].v.trim() === '1') return true;
    return false;
  }

  /* ---------- Schreiben ---------- */
  function fmt(x, stellen) {
    let s = x.toFixed(stellen);
    if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '.0');
    return s === '-0.0' ? '0.0' : s;
  }
  const codeText = c => String(c).padStart(3, ' ');

  /**
   * Umrechnen.
   * abb: { p(x, y, z) -> [x', y'] }  strenge Punktabbildung
   * opt: { dz }                     Höhen-Offset in m
   * Gibt { bytes, stat } zurück.
   */
  function umrechnen(d, abb, opt) {
    const dz = opt.dz || 0;
    const P = d.paare, neu = new Map(), danach = new Map();
    const stat = { objekte: 0, umgerechnet: 0, papier: 0, ausgelassen: {}, hinweise: new Set(),
      xmin: Infinity, xmax: -Infinity, ymin: Infinity, ymax: -Infinity };
    const setz = (i, wert, stellen) => neu.set(P[i].z, fmt(wert, stellen));
    const anhaengen = (i, text) => danach.set(P[i].z, (danach.get(P[i].z) || '') + text);
    const paarText = (c, v) => d.eol + codeText(c) + d.eol + v;
    const merk = (x, y) => {
      if (x < stat.xmin) stat.xmin = x; if (x > stat.xmax) stat.xmax = x;
      if (y < stat.ymin) stat.ymin = y; if (y > stat.ymax) stat.ymax = y;
    };

    /** Örtliche Drehung (Grad) und Maßstab an (x, y). */
    function lokal(x, y, z) {
      const [x0, y0] = abb.p(x, y, z), [x1, y1] = abb.p(x + 1, y, z);
      return { dreh: Math.atan2(y1 - y0, x1 - x0) * 180 / Math.PI, m: Math.hypot(x1 - x0, y1 - y0) };
    }

    for (const o of objekte(d)) {
      if (o.typ === 'ENDSEC') continue;
      stat.objekte++;
      if (istPapier(d, o)) { stat.papier++; continue; }

      // Extrusion (OCS): nur (0,0,1) und (0,0,-1) werden verstanden
      let ex = [0, 0, 1];
      const finde = c => { for (let i = o.a; i < o.b; i++) if (P[i].c === c) return i; return -1; };
      const i210 = finde(210);
      if (i210 >= 0 && P[i210 + 1] && P[i210 + 1].c === 220 && P[i210 + 2] && P[i210 + 2].c === 230)
        ex = [zahl(P[i210]), zahl(P[i210 + 1]), zahl(P[i210 + 2])];
      const wcsTypen = /^(LINE|POINT|3DFACE|SPLINE|ELLIPSE|MTEXT|IMAGE|WIPEOUT|LEADER|DIMENSION)$/;
      let sg = 1;
      if (!wcsTypen.test(o.typ) && (Math.abs(ex[0]) > 1e-9 || Math.abs(ex[1]) > 1e-9)) {
        stat.ausgelassen[o.typ + ' (gekippte Ebene)'] = (stat.ausgelassen[o.typ + ' (gekippte Ebene)'] || 0) + 1;
        continue;
      }
      if (!wcsTypen.test(o.typ) && ex[2] < 0) sg = -1;

      // Bezugspunkt für Drehung/Maßstab: erste 10/20 (bei POLYLINE/HATCH die zweite)
      let ref = null;
      const ueberspringErste = o.typ === 'POLYLINE' || o.typ === 'HATCH';
      let gesehen = 0;
      for (let i = o.a; i < o.b - 1 && !ref; i++) {
        if (P[i].c === 10 && P[i + 1].c === 20) {
          gesehen++;
          if (ueberspringErste && gesehen === 1) continue;
          const z = P[i + 2] && P[i + 2].c === 30 ? zahl(P[i + 2]) : 0;
          ref = [sg * zahl(P[i]), zahl(P[i + 1]), z];
        }
      }
      let lok = null;
      const L = () => (lok ??= ref ? lokal(ref[0], ref[1], ref[2]) : { dreh: 0, m: 1 });

      // Helfer auf Paar-Index i (Code xc, danach xc+10 und ggf. xc+20)
      const punkt = (i) => {
        if (!(P[i + 1] && P[i + 1].c === P[i].c + 10)) return;
        const hatZ = P[i + 2] && P[i + 2].c === P[i].c + 20;
        const x = sg * zahl(P[i]), y = zahl(P[i + 1]), z = hatZ ? zahl(P[i + 2]) : 0;
        if (Math.abs(x) < 1e-9 && Math.abs(y) < 1e-9) return;   // unbenutzter Punkt (z. B. Textausrichtung 0,0)
        const [x2, y2] = abb.p(x, y, z);
        merk(x2, y2);
        setz(i, sg * x2, 6); setz(i + 1, y2, 6);
        if (hatZ && dz) setz(i + 2, z + sg * dz, 6);
      };
      const vektor = (i, skal) => {
        if (!(P[i + 1] && P[i + 1].c === P[i].c + 10)) return;
        const w = sg * L().dreh * Math.PI / 180, f = skal ? L().m : 1;
        const x = zahl(P[i]), y = zahl(P[i + 1]);
        setz(i, f * (x * Math.cos(w) - y * Math.sin(w)), 10);
        setz(i + 1, f * (x * Math.sin(w) + y * Math.cos(w)), 10);
      };
      const winkel = (i, rad) => {
        const delta = sg * L().dreh * (rad ? Math.PI / 180 : 1);
        let w = zahl(P[i]) + delta;
        const voll = rad ? 2 * Math.PI : 360;
        w = ((w % voll) + voll) % voll;
        setz(i, w, 10);
      };
      const laenge = (i) => setz(i, zahl(P[i]) * L().m, 8);
      const hoehe = (i) => { if (dz) setz(i, zahl(P[i]) + sg * dz, 6); };
      const alle = (c, fn) => { for (let i = o.a; i < o.b; i++) if (P[i].c === c) fn(i); };
      /** Winkel 50 setzen oder, wenn er fehlt, nach dem Paar mit Code nachCode einfügen. */
      const drehungSetzen = (nachCodes) => {
        const i = finde(50);
        if (i >= 0) return winkel(i, false);
        const w = ((sg * L().dreh) % 360 + 360) % 360;
        if (Math.abs(w) < 1e-12) return;
        for (const c of nachCodes) { const j = finde(c); if (j >= 0) return anhaengen(j, paarText(50, fmt(w, 10))); }
      };

      let ok = true;
      switch (o.typ) {
        case 'LINE': alle(10, punkt); alle(11, punkt); break;
        case 'POINT': alle(10, punkt); break;
        case 'LWPOLYLINE': alle(10, punkt); alle(38, hoehe); break;
        case 'POLYLINE': alle(30, hoehe); break;                      // Kopfpunkt (0,0,Höhe)
        case 'VERTEX': alle(10, punkt); break;
        case 'SEQEND': break;
        case 'CIRCLE': alle(10, punkt); alle(40, laenge); break;
        case 'ARC': alle(10, punkt); alle(40, laenge); alle(50, i => winkel(i)); alle(51, i => winkel(i)); break;
        case 'ELLIPSE': alle(10, punkt); alle(11, i => vektor(i, true)); break;
        case 'SOLID': case 'TRACE': case '3DFACE':
          [10, 11, 12, 13].forEach(c => alle(c, punkt)); break;
        case 'TEXT': case 'ATTRIB':
          alle(10, punkt); alle(11, punkt); drehungSetzen([40]); break;
        case 'INSERT':
          alle(10, punkt); drehungSetzen([43, 42, 41, 30, 20]); break;
        case 'MTEXT': {
          alle(10, punkt);
          if (finde(11) >= 0) alle(11, i => vektor(i, false));
          else if (finde(50) >= 0) alle(50, i => winkel(i, true));
          else {
            const w = L().dreh * Math.PI / 180, j = finde(30) >= 0 ? finde(30) : finde(20);
            if (j >= 0 && Math.abs(w) > 1e-12)
              anhaengen(j, paarText(11, fmt(Math.cos(w), 12)) + paarText(21, fmt(Math.sin(w), 12)) + paarText(31, '0.0'));
          }
          break;
        }
        case 'SPLINE': alle(10, punkt); alle(11, punkt); alle(12, i => vektor(i, false)); alle(13, i => vektor(i, false)); break;
        case 'LEADER': alle(10, punkt); break;
        case 'IMAGE': case 'WIPEOUT': alle(10, punkt); alle(11, i => vektor(i, true)); alle(12, i => vektor(i, true)); break;
        case 'DIMENSION':
          [10, 11, 13, 14, 15, 16].forEach(c => alle(c, punkt)); alle(53, i => winkel(i)); alle(50, i => winkel(i));
          stat.hinweise.add('Bemaßungen: die Bemaßungsblöcke liegen noch an der alten Stelle – in AutoCAD mit BEMREGEN / DIMREGEN bzw. durch Anfassen aktualisieren.');
          break;
        case 'HATCH': hatch(o); break;
        default: ok = false;
      }
      if (ok) stat.umgerechnet++;
      else stat.ausgelassen[o.typ] = (stat.ausgelassen[o.typ] || 0) + 1;

      function hatch(o) {
        let ersterPunkt = true, inRand = false, poly = false, kante = 0;
        for (let i = o.a; i < o.b; i++) {
          const c = P[i].c;
          if (c === 91) inRand = true;
          else if (c === 75) inRand = false;
          else if (inRand && c === 92) { poly = (parseInt(P[i].v, 10) & 2) !== 0; kante = 0; }
          else if (inRand && !poly && c === 72) kante = parseInt(P[i].v, 10);
          else if (c === 10) {
            if (ersterPunkt) { ersterPunkt = false; if (P[i + 2] && P[i + 2].c === 30) hoehe(i + 2); continue; }
            punkt(i);
          } else if (c === 11) { if (inRand && kante === 3) vektor(i, true); else punkt(i); }
          else if ((c === 12 || c === 13) && inRand && kante === 4) vektor(i, false);
          else if (c === 40 && inRand && kante === 2) laenge(i);
          else if ((c === 50 || c === 51) && inRand && kante === 2) winkel(i);
          else if (c === 52 || c === 53) winkel(i);
          else if (c === 43 || c === 45) vektor(i, false);
        }
      }
    }

    // Kopf: Ausdehnung, aktive Ansicht
    if (stat.xmin <= stat.xmax) {
      setzeKopf(d, neu, '$EXTMIN', stat.xmin, stat.ymin);
      setzeKopf(d, neu, '$EXTMAX', stat.xmax, stat.ymax);
      setzeAnsicht(d, neu, (stat.xmin + stat.xmax) / 2, (stat.ymin + stat.ymax) / 2);
    }

    // Ausgabe
    const teile = [];
    for (let k = 0; k < d.zeilen.length; k++) {
      let z = neu.has(k) ? neu.get(k) : d.zeilen[k];
      if (danach.has(k)) z += danach.get(k);
      teile.push(z);
    }
    let text = teile.join(d.eol);
    return { bytes: textZuBytes(text), stat };
  }

  function setzeKopf(d, neu, name, x, y) {
    if (!d.sek.HEADER) return;
    const [s, e] = d.sek.HEADER, P = d.paare;
    for (let i = s; i < e - 2; i++) {
      if (P[i].c === 9 && P[i].v.trim() === name && P[i + 1].c === 10 && P[i + 2].c === 20) {
        neu.set(P[i + 1].z, fmt(x, 6)); neu.set(P[i + 2].z, fmt(y, 6)); return;
      }
    }
  }

  /** Mitte der Ansicht *ACTIVE auf die Zeichnung legen (sonst öffnet sie im Leeren). */
  function setzeAnsicht(d, neu, x, y) {
    if (!d.sek.TABLES) return;
    const [s, e] = d.sek.TABLES, P = d.paare;
    for (let i = s; i < e; i++) {
      if (P[i].c === 0 && P[i].v.trim() === 'VPORT') {
        let j = i + 1, aktiv = false, i12 = -1;
        for (; j < e && P[j].c !== 0; j++) {
          if (P[j].c === 2 && P[j].v.trim().toUpperCase() === '*ACTIVE') aktiv = true;
          if (P[j].c === 12 && P[j + 1] && P[j + 1].c === 22) i12 = j;
        }
        if (aktiv && i12 >= 0) { neu.set(P[i12].z, fmt(x, 6)); neu.set(P[i12 + 1].z, fmt(y, 6)); }
        i = j - 1;
      }
    }
  }

  g.DT = Object.assign(g.DT || {}, { dxfLesen: lesen, dxfBereich: bereich, dxfUmrechnen: umrechnen });
})(typeof window !== 'undefined' ? window : globalThis);
