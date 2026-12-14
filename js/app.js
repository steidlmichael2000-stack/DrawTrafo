/* DrawTrafo – Oberfläche. */
(function () {
  'use strict';
  const DT = window.DT;
  const $ = s => document.querySelector(s);

  const SYSTEME = [
    ['utm32', 'ETRS89 / UTM Zone 32'],
    ['dbref3', 'DB_REF / Gauß-Krüger Streifen 3'],
    ['dbref4', 'DB_REF / Gauß-Krüger Streifen 4'],
    ['dbref5', 'DB_REF / Gauß-Krüger Streifen 5'],
    ['dhdn3', 'DHDN / Gauß-Krüger Streifen 3'],
    ['dhdn4', 'DHDN / Gauß-Krüger Streifen 4'],
    ['dhdn5', 'DHDN / Gauß-Krüger Streifen 5']
  ];
  const KURZ = { utm32: 'UTM32', dbref3: 'DBREF_GK3', dbref4: 'DBREF_GK4', dbref5: 'DBREF_GK5',
    dhdn3: 'DHDN_GK3', dhdn4: 'DHDN_GK4', dhdn5: 'DHDN_GK5' };

  let dxf = null, dxfName = '', dxfBereich = null, ntv2 = null, beta = null;

  for (const sel of [$('#von'), $('#nach')])
    for (const [k, t] of SYSTEME) sel.add(new Option(t, k));
  $('#nach').value = 'dbref4';

  function betaHolen() {
    if (beta) return beta;
    const bin = atob(DT.BETA2007_B64), u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return (beta = DT.betaGitter(u8.buffer));
  }

  const istDhdn = s => s.startsWith('dhdn');
  const zahl = (x, n = 3) => x.toLocaleString('de-DE', { minimumFractionDigits: n, maximumFractionDigits: n, useGrouping: false });

  const zahlLesen = id => { const v = parseFloat(($(id).value || '').trim().replace(',', '.')); return Number.isFinite(v) ? v : null; };
  const parModus = () => $('#m_par').checked;
  /** Eigene Parameter aus den Feldern, null wenn unvollständig. */
  function parFelder() {
    const tR = zahlLesen('#p_tr'), tH = zahlLesen('#p_th'), rotGon = zahlLesen('#p_rot'), m = zahlLesen('#p_m') || 1;
    return tR === null || tH === null || rotGon === null ? null : { tR, tH, rotGon, m };
  }

  function ansicht() {
    const v = $('#von').value, n = $('#nach').value, pm = parModus();
    $('#parwahl').hidden = !pm;
    $('#syswahl').hidden = pm;
    $('#gitterwahl').hidden = pm || !(istDhdn(v) || istDhdn(n));
    $('#zonewahl').hidden = n !== 'utm32';
    $('#ntv2datei').disabled = !$('#g_ntv2').checked;
    $('#los').disabled = !dxf || (pm ? !parFelder() : v === n && !zahlLesen('#dz'));
    if (pm) { $('#hinweis').textContent = ''; return; }
    // Hinweis DHDN
    let h = '';
    if (istDhdn(v) || istDhdn(n)) {
      h = $('#g_ntv2').checked
        ? (ntv2 ? 'Gitterdatei: ' + ntv2.name : 'Bitte die NTv2-Datei wählen (z. B. BY-KanU des Regierungsbezirks).')
        : 'BeTA2007 ist bundesweit und auf Dezimeter genau. Für Katasterdaten in Bayern BY-KanU nehmen – das ist die Transformation, mit der das Kataster umgestellt wurde.';
    }
    if (v.startsWith('dbref') || n.startsWith('dbref'))
      h += (h ? ' ' : '') + 'DB_REF: 7-Parameter-Transformation nach Ril 883.9010 – sie definiert DB_REF und gilt als fehlerfrei.';
    $('#hinweis').textContent = h;
  }
  for (const id of ['#von', '#nach', '#g_beta', '#g_ntv2', '#dz', '#m_sys', '#m_par', '#p_tr', '#p_th', '#p_rot', '#p_m'])
    $(id).addEventListener('input', ansicht);

  /* ---------- Eigene Parameter: Protokoll / Passpunkte einfügen ---------- */
  $('#p_lesen').addEventListener('click', () => {
    const { par, dz, pp } = DT.textLesen($('#p_text').value);
    const z = [];
    const setz = p => { $('#p_tr').value = p.tR.toFixed(4); $('#p_th').value = p.tH.toFixed(4); $('#p_rot').value = p.rotGon.toFixed(10); $('#p_m').value = p.m.toFixed(10); };
    if (par) { setz(par); z.push('Parameter aus dem Protokoll übernommen.'); }
    if (dz !== null) { $('#dz').value = String(dz); z.push(`Höhenverschiebung ${dz} m übernommen.`); }
    if (pp.length >= 2) {
      const e = DT.ebeneAusPasspunkten(pp, $('#p_massstab').checked);
      let rest = e.rest;
      if (par) {
        const f = DT.ebeneHin(par);
        rest = pp.map(p => { const [r, h] = f(p.R, p.H); return { nr: p.nr, vR: p.R2 - r, vH: p.H2 - h }; });
        z.push(`${pp.length} Passpunkte gefunden – Restklaffen mit den übernommenen Parametern:`);
      } else {
        setz(e.par);
        z.push(`${pp.length} Passpunkte – Parameter berechnet (${$('#p_massstab').checked ? 'mit' : 'ohne'} Maßstab), Std. Koordinate ${(e.sKoord * 1000).toFixed(1)} mm:`);
      }
      for (const r of rest) z.push(`  ${r.nr.padEnd(16)} vR ${(r.vR * 1000).toFixed(1).padStart(7)} mm   vH ${(r.vH * 1000).toFixed(1).padStart(7)} mm`);
    } else if (!par) z.push('Weder Parameter noch mindestens 2 Passpunkte erkannt.');
    $('#p_info').textContent = z.join('\n');
    ansicht();
  });

  /* ---------- Datei ---------- */
  async function dxfLaden(datei) {
    $('#protokoll').textContent = '';
    try {
      const u8 = new Uint8Array(await datei.arrayBuffer());
      dxf = DT.dxfLesen(u8); dxfName = datei.name.replace(/\.dxf$/i, '');
      dxfBereich = DT.dxfBereich(dxf);
      if (!dxfBereich) throw new Error('Keine Koordinaten in der Zeichnung gefunden.');
      const b = dxfBereich, vs = DT.erkennen((b.xmin + b.xmax) / 2);
      $('#dateiinfo').textContent = `${datei.name} – ${b.n} Punkte, Rechts ${zahl(b.xmin, 0)} … ${zahl(b.xmax, 0)}, Hoch ${zahl(b.ymin, 0)} … ${zahl(b.ymax, 0)}. Erkannt: ${vs.text}.`;
      if (vs.sys) $('#von').value = vs.sys;
      // Zielstreifen vorschlagen
      if (vs.sys === 'utm32' && $('#nach').value !== 'utm32') {
        const [lat, lon] = DT.zuEtrs('utm32', (b.xmin + b.xmax) / 2, (b.ymin + b.ymax) / 2, 0);
        const s = DT.streifenFuer(lon), typ = $('#nach').value.replace(/\d$/, '');
        $('#nach').value = typ + s;
        $('#dateiinfo').textContent += ` Mitte bei ${zahl(lon, 2)}° Ost → Streifen ${s} vorgeschlagen.`;
      }
    } catch (e) {
      dxf = null; $('#dateiinfo').textContent = 'Fehler: ' + e.message;
    }
    ansicht();
  }
  $('#datei').addEventListener('change', e => e.target.files[0] && dxfLaden(e.target.files[0]));
  const zone = $('#ablage');
  zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('ueber'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('ueber'));
  zone.addEventListener('drop', e => {
    e.preventDefault(); zone.classList.remove('ueber');
    const f = [...e.dataTransfer.files];
    const d = f.find(x => /\.dxf$/i.test(x.name)), gsb = f.find(x => /\.gsb$/i.test(x.name));
    if (gsb) ntv2Laden(gsb);
    if (d) dxfLaden(d);
  });

  async function ntv2Laden(datei) {
    try {
      ntv2 = await DT.ntv2Oeffnen(datei, datei.name);
      $('#g_ntv2').checked = true;
      const t = ntv2.teile.map(t => `${t.name}: ${zahl(t.sLat / 3600, 3)}…${zahl(t.nLat / 3600, 3)}° N, ${zahl(-t.wLon / 3600, 3)}…${zahl(-t.eLon / 3600, 3)}° O, Weite ${zahl(t.latInc, 2)}″`).join('; ');
      $('#ntv2info').textContent = `${datei.name} (${(datei.size / 1e6).toFixed(0)} MB) – ${t}`;
    } catch (e) { ntv2 = null; $('#ntv2info').textContent = 'Fehler: ' + e.message; }
    ansicht();
  }
  $('#ntv2datei').addEventListener('change', e => e.target.files[0] && ntv2Laden(e.target.files[0]));

  /* ---------- Gitter für den Bereich bereitstellen ---------- */
  async function gitterFuer(von, bx) {
    if (!$('#g_ntv2').checked) return betaHolen();
    if (!ntv2) throw new Error('Keine NTv2-Datei gewählt.');
    let latMin = 90, latMax = -90, lonMin = 180, lonMax = -180;
    for (const x of [bx.xmin, (bx.xmin + bx.xmax) / 2, bx.xmax]) for (const y of [bx.ymin, (bx.ymin + bx.ymax) / 2, bx.ymax]) {
      const [lat, lon] = DT.zuEtrs(von, x, y, 0, null);
      latMin = Math.min(latMin, lat); latMax = Math.max(latMax, lat); lonMin = Math.min(lonMin, lon); lonMax = Math.max(lonMax, lon);
    }
    const r = 0.02;   // ~2 km Rand: DHDN liegt bis ~150 m neben ETRS89
    const gt = await DT.ntv2Ausschnitt(ntv2, latMin - r, latMax + r, lonMin - r, lonMax + r);
    if (gt.leer) throw new Error('Die Zeichnung liegt außerhalb der Gitterdatei ' + ntv2.name + '.');
    return gt;
  }

  function abbildung(von, nach, gitter, mitZone, stat) {
    const gv = istDhdn(von) ? gitter : null, gn = istDhdn(nach) ? gitter : null;
    return { p: (x, y, z) => DT.punkt(von, nach, x, y, z, gv, gn, stat, mitZone) };
  }

  /** Abbildung für den Bereich bx aufbauen: { abb, pstat, kopf: [Protokollzeilen], kurz }. */
  async function aufbau(bx) {
    const pstat = { ausserhalb: 0 };
    if (parModus()) {
      const par = parFelder();
      if (!par) throw new Error('Parameter unvollständig.');
      const umk = $('#p_umk').checked, f = umk ? DT.ebeneZurueck(par) : DT.ebeneHin(par);
      return { abb: { p: (x, y) => f(x, y) }, pstat, kurz: 'TRAFO',
        kopf: [`Helmert in der Ebene${umk ? ' (umgekehrt)' : ''}: tR ${par.tR} m, tH ${par.tH} m, α ${par.rotGon} gon, Maßstab ${par.m}`] };
    }
    const von = $('#von').value, nach = $('#nach').value;
    const gitter = (istDhdn(von) || istDhdn(nach)) ? await gitterFuer(von, bx) : null;
    const kopf = [`Quelle:  ${SYSTEME.find(s => s[0] === von)[1]}`,
      `Ziel:    ${SYSTEME.find(s => s[0] === nach)[1]}${nach === 'utm32' && $('#mitzone').checked ? ' (mit Zonenziffer)' : ''}`];
    if (gitter) kopf.push(`Gitter:  ${gitter.name}`);
    return { abb: abbildung(von, nach, gitter, $('#mitzone').checked, pstat), pstat, kopf, kurz: KURZ[nach] };
  }

  /* ---------- Umrechnen ---------- */
  $('#los').addEventListener('click', async () => {
    const dz = zahlLesen('#dz') || 0;
    const prot = [];
    $('#los').disabled = true;
    try {
      const { abb, pstat, kopf, kurz } = await aufbau(dxfBereich);
      const { bytes, stat } = DT.dxfUmrechnen(dxf, abb, { dz });
      prot.push(...kopf);
      if (dz) prot.push(`Höhe:    ${dz > 0 ? '+' : ''}${zahl(dz)} m auf alle Z-Werte`);
      prot.push(`Objekte: ${stat.umgerechnet} umgerechnet, ${stat.papier} im Papierbereich (unverändert)`);
      const aus = Object.entries(stat.ausgelassen);
      if (aus.length) prot.push('NICHT umgerechnet: ' + aus.map(([t, n]) => `${n}× ${t}`).join(', '));
      if (pstat.ausserhalb) prot.push(`ACHTUNG: ${pstat.ausserhalb} Punktberechnungen außerhalb des Gitters – dort nur 7 Parameter (1–3 m)!`);
      for (const h of stat.hinweise) prot.push('Hinweis: ' + h);
      prot.push(`Ausdehnung neu: Rechts ${zahl(stat.xmin)} … ${zahl(stat.xmax)}, Hoch ${zahl(stat.ymin)} … ${zahl(stat.ymax)}`);
      const name = `${dxfName}_${kurz}.dxf`;
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/dxf' }));
      const a = document.createElement('a'); a.href = url; a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      prot.push(`Gespeichert als ${name}`);
    } catch (e) {
      prot.push('Fehler: ' + e.message);
    }
    $('#protokoll').textContent = prot.join('\n');
    ansicht();
  });

  /* ---------- Einzelpunkt (Kontrolle gegen andere Programme) ---------- */
  $('#pktlos').addEventListener('click', async () => {
    const zahlen = $('#pkt').value.replace(/,/g, '.').trim().split(/[\s;]+/).map(Number);
    const [x, y, z = 0] = zahlen;
    if (!Number.isFinite(x) || !Number.isFinite(y)) { $('#pktaus').textContent = 'Bitte "Rechts Hoch [Höhe]" eingeben.'; return; }
    try {
      const { abb, pstat, kopf } = await aufbau({ xmin: x, xmax: x, ymin: y, ymax: y });
      const [x2, y2] = abb.p(x, y, z);
      const dz = zahlLesen('#dz') || 0;
      $('#pktaus').textContent = `${zahl(x2)}  ${zahl(y2)}` + (zahlen.length > 2 || dz ? `  ${zahl(z + dz)}` : '')
        + (pstat.ausserhalb ? '  (außerhalb des Gitters!)' : '') + (kopf[2] ? '  – ' + kopf[2].replace('Gitter:  ', '') : '');
    } catch (e) { $('#pktaus').textContent = 'Fehler: ' + e.message; }
  });

  ansicht();
})();
