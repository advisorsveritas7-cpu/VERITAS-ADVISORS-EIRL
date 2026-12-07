// Reportes PDF y Excel de los envíos HSE
const PDFDocument = require('pdfkit');
const ExcelJS = require('exceljs');
const path = require('path');
const fs = require('fs');
const HSE = require('./public/esquemas.js');

const AZUL = '#0f3d5e';
const fechaTxt = (f) => (f ? f.split('-').reverse().join('/') : '');
const limpio = (v) => String(v == null ? '' : v).replace(/[^\x09\x0A\x0D\x20-\x7E -ÿ–—‘’“”•€]/g, '');
const fmtValor = (c, v) => (c.t === 'date' ? fechaTxt(v) : v);

// ---------------- PDF ----------------
function pdf(res, envios, op) {
  const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true, info: { Title: op.titulo } });
  if (res.setHeader) {
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${op.nombre || `Reporte_HSE_${op.desde}_al_${op.hasta}.pdf`}"`);
  }
  doc.pipe(res);
  const ancho = doc.page.width - 80;

  if (!op.sinPortada) portada(doc, envios, op, ancho);
  envios.forEach((e, n) => paginaEnvio(doc, e, op, ancho, n === 0 && op.sinPortada));
  pie(doc, ancho);
  doc.end();
  return doc;
}

function portada(doc, envios, op, ancho) {
  doc.rect(0, 0, doc.page.width, 90).fill(AZUL);
  doc.fill('#fff').font('Helvetica-Bold').fontSize(20).text(limpio(op.titulo), 40, 28);
  doc.font('Helvetica').fontSize(11).text(`Del ${fechaTxt(op.desde)} al ${fechaTxt(op.hasta)}   ·   Generado: ${new Date().toLocaleString('es-PE', { timeZone: 'America/Lima' })}`, 40, 56);
  doc.fill('#000').moveDown(3);
  doc.y = 110;
  const obras = new Set(envios.map((e) => e.obra));
  const nFotos = envios.reduce((s, e) => s + e.fotos.length, 0);
  doc.font('Helvetica').fontSize(11).text(`Envíos: ${envios.length}    Obras: ${obras.size}    Fotos: ${nFotos}`, 40);
  doc.moveDown(0.8);
  titulo(doc, 'Actividades realizadas por día');
  tabla(doc, ['Fecha', 'Obra', 'Formato', 'Actividad realizada', 'Enviado por'], envios.map((e) => [
    fechaTxt(e.fecha) + '\n' + e.creado.slice(11, 16), e.obra, e.formato, e.actividad || '-', e.enviado_por || '-'
  ]), [62, 95, 80, 185, 93]);
}

function paginaEnvio(doc, e, op, ancho, primera) {
    if (!primera) doc.addPage();
    doc.rect(40, 40, ancho, 46).fill(AZUL);
    doc.fill('#fff').font('Helvetica-Bold').fontSize(13).text(limpio(`${e.esq.titulo}`), 50, 47, { width: ancho - 20 });
    doc.font('Helvetica').fontSize(10).text(limpio(`${e.obra}  ·  ${fechaTxt(e.fecha)} ${e.creado.slice(11, 16)}  ·  Enviado por: ${e.enviado_por || '-'}`), 50, 67, { width: ancho - 20 });
    doc.fill('#000');
    doc.y = 96;
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#1f8a4c').text(limpio(`Actividad realizada: `), 40, doc.y, { continued: true })
      .font('Helvetica').fillColor('#000').text(limpio(e.actividad || '-'));
    doc.font('Helvetica').fontSize(9).fillColor('#667085')
      .text(limpio(`Origen de los datos: ${e.origen}${e.observacion ? '   ·   Observación: ' + e.observacion : ''}`), 40, doc.y + 2, { width: ancho });
    doc.fillColor('#000').moveDown(0.6);
    datosPDF(doc, e.esq, e.final);
    if (op.fotos) fotosPDF(doc, e, op.FOTOS_DIR);
}

function pie(doc, ancho) {
  const r = doc.bufferedPageRange();
  for (let i = 0; i < r.count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(8).fillColor('#98a2b3')
      .text(`Formatos HSE · página ${i + 1} de ${r.count}`, 40, doc.page.height - 30, { width: ancho, align: 'right', lineBreak: false });
  }
}

function titulo(doc, t) {
  saltoSi(doc, 40);
  doc.font('Helvetica-Bold').fontSize(12).fillColor(AZUL).text(limpio(t), 40, doc.y);
  doc.fillColor('#000').moveDown(0.3);
}
function saltoSi(doc, alto) {
  if (doc.y + alto > doc.page.height - 50) { doc.addPage(); doc.y = 40; }
}

function tabla(doc, cab, filas, anchos) {
  const x0 = 40, pad = 4;
  const dibujarCab = () => {
    let x = x0;
    const h = 18;
    cab.forEach((c, i) => { doc.rect(x, doc.y, anchos[i], h).fill('#e8eef4'); x += anchos[i]; });
    x = x0;
    doc.fillColor('#1c2430').font('Helvetica-Bold').fontSize(8.5);
    const y = doc.y;
    cab.forEach((c, i) => { doc.text(limpio(c), x + pad, y + 5, { width: anchos[i] - pad * 2, lineBreak: false, ellipsis: true }); x += anchos[i]; });
    doc.y = y + h;
  };
  saltoSi(doc, 40);
  dibujarCab();
  doc.font('Helvetica').fontSize(8.5);
  filas.forEach((f) => {
    const h = Math.max(16, ...f.map((v, i) => doc.heightOfString(limpio(v), { width: anchos[i] - pad * 2 }) + pad * 2));
    if (doc.y + h > doc.page.height - 50) { doc.addPage(); doc.y = 40; dibujarCab(); doc.font('Helvetica').fontSize(8.5); }
    let x = x0;
    const y = doc.y;
    f.forEach((v, i) => {
      doc.rect(x, y, anchos[i], h).strokeColor('#d9dee5').lineWidth(0.5).stroke();
      doc.fillColor('#1c2430').text(limpio(v), x + pad, y + pad, { width: anchos[i] - pad * 2 });
      x += anchos[i];
    });
    doc.y = y + h;
  });
  doc.moveDown(0.6);
}

function datosPDF(doc, esq, d) {
  d = d || {};
  const simples = esq.campos.filter((c) => !['tabla', 'check'].includes(c.t) && d[c.k]);
  if (simples.length) {
    simples.forEach((c) => {
      saltoSi(doc, 16);
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#475467').text(limpio(c.l + ': '), 40, doc.y, { continued: true, width: 515 })
        .font('Helvetica').fillColor('#000').text(limpio(fmtValor(c, d[c.k])));
    });
    doc.moveDown(0.5);
  }
  esq.campos.filter((c) => c.t === 'tabla').forEach((c) => {
    const filas = (d[c.k] || []).filter((f) => Object.values(f || {}).some((v) => v));
    if (!filas.length) return;
    titulo(doc, c.l);
    const total = 515;
    const pesos = c.cols.map((col) => (/nombre|paso|medidas|herramienta|peligros|riesgos|obs/.test(col.k) ? 2 : 1));
    const suma = pesos.reduce((a, b) => a + b, 0);
    tabla(doc, c.cols.map((x) => x.l), filas.map((f) => c.cols.map((x) => f[x.k] || '')), pesos.map((p) => (total * p) / suma));
  });
  esq.campos.filter((c) => c.t === 'check').forEach((c) => {
    const v = d[c.k] || {};
    if (!Object.values(v).some((x) => x)) return;
    titulo(doc, c.l);
    tabla(doc, ['Pregunta', 'Respuesta'], c.items.map((i) => [i, v[i] || '-']), [445, 70]);
  });
  if (d._firma && d._firma.startsWith('data:image/png;base64,')) {
    saltoSi(doc, 110);
    doc.font('Helvetica-Bold').fontSize(9.5).text(limpio(`Firma del responsable${d._firmante ? ': ' + d._firmante : ''}`), 40);
    try { doc.image(Buffer.from(d._firma.split(',')[1], 'base64'), 40, doc.y + 4, { fit: [200, 80] }); } catch {}
    doc.y += 90;
  }
  if (d._notas) doc.font('Helvetica-Oblique').fontSize(8.5).fillColor('#b7791f').text(limpio('Nota de la lectura IA: ' + d._notas), 40).fillColor('#000');
}

function fotosPDF(doc, e, dir) {
  const grupos = [['formato', 'Foto del formato'], ['actividad', 'Foto de la actividad']];
  grupos.forEach(([tipo, nombre]) => {
    const lista = e.fotos.filter((f) => f.tipo === tipo);
    if (!lista.length) return;
    const w = 250, h = 300;
    for (let i = 0; i < lista.length; i += 2) {
      saltoSi(doc, h + 30);
      if (i === 0) titulo(doc, nombre + (lista.length > 1 ? 's' : ''));
      const y = doc.y;
      lista.slice(i, i + 2).forEach((f, j) => {
        try { doc.image(path.join(dir, f.archivo), 40 + j * (w + 15), y, { fit: [w, h], align: 'center' }); } catch {}
      });
      doc.y = y + h + 10;
    }
  });
}

// ---------------- EXCEL ----------------
async function excel(res, envios, f) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Formatos HSE';

  const hoja = (nombre, cols) => {
    const ws = wb.addWorksheet(nombre.replace(/[*?:\\/\[\]]/g, '-').slice(0, 31));
    ws.columns = cols.map((c) => ({ header: c.h, key: c.k, width: c.w || 16 }));
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F3D5E' } };
    ws.getRow(1).alignment = { vertical: 'middle', wrapText: true };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    return ws;
  };

  const ws = hoja('Actividades', [
    { h: 'Fecha', k: 'fecha', w: 12 }, { h: 'Hora', k: 'hora', w: 8 }, { h: 'Obra', k: 'obra', w: 26 },
    { h: 'Formato', k: 'formato', w: 20 }, { h: 'Actividad realizada', k: 'actividad', w: 50 },
    { h: 'Enviado por', k: 'por', w: 22 }, { h: 'Modo', k: 'modo', w: 10 }, { h: 'Origen de los datos', k: 'origen', w: 26 },
    { h: 'Resumen del formato', k: 'resumen', w: 40 }, { h: 'Fotos formato', k: 'nf', w: 9 }, { h: 'Fotos actividad', k: 'na', w: 9 },
    { h: 'Observación', k: 'obs', w: 30 }, { h: 'Revisado', k: 'rev', w: 9 }, { h: 'En Drive', k: 'drive', w: 9 }
  ]);
  envios.forEach((e) => ws.addRow({
    fecha: fechaTxt(e.fecha), hora: e.creado.slice(11, 16), obra: e.obra, formato: e.formato, actividad: e.actividad,
    por: e.enviado_por, modo: e.modo === 'digital' ? 'Digital' : 'Foto', origen: e.origen, resumen: e.final[e.esq.resumen] || '',
    nf: e.fotos.filter((x) => x.tipo === 'formato').length, na: e.fotos.filter((x) => x.tipo === 'actividad').length,
    obs: e.observacion, rev: e.revisado ? 'Sí' : 'No', drive: e.en_drive ? 'Sí' : 'No'
  }));
  ws.autoFilter = { from: 'A1', to: 'N1' };
  ws.eachRow((r, i) => { if (i > 1) r.alignment = { vertical: 'top', wrapText: true }; });

  // Una hoja por tipo de formato con el detalle (una fila por renglón de la tabla principal)
  const porEsquema = {};
  envios.forEach((e) => (porEsquema[e.esquema] = porEsquema[e.esquema] || []).push(e));
  Object.entries(porEsquema).forEach(([k, lista]) => {
    const esq = HSE.ESQUEMAS[k] || HSE.ESQUEMAS.generico;
    const principal = esq.campos.find((c) => c.k === esq.filas && c.t === 'tabla');
    const simples = esq.campos.filter((c) => !['tabla', 'check'].includes(c.t));
    const otrasTablas = esq.campos.filter((c) => c.t === 'tabla' && c !== principal);
    const checks = esq.campos.filter((c) => c.t === 'check');
    const cols = [{ h: 'Fecha envío', k: '_fecha', w: 12 }, { h: 'Obra', k: '_obra', w: 24 }, { h: 'Enviado por', k: '_por', w: 20 }, { h: 'Origen', k: '_origen', w: 22 }]
      .concat(simples.map((c) => ({ h: c.l, k: c.k, w: c.t === 'textarea' ? 40 : 18 })))
      .concat(principal ? principal.cols.map((c) => ({ h: c.l, k: 'p_' + c.k, w: 28 })) : [])
      .concat(otrasTablas.map((c) => ({ h: c.l, k: 't_' + c.k, w: 40 })))
      .concat(checks.flatMap((c) => c.items.map((it, i) => ({ h: it, k: `c_${c.k}_${i}`, w: 14 }))));
    const wsx = hoja(HSE.NOMBRES[k] || k, cols);
    lista.forEach((e) => {
      const d = e.final || {};
      const base = { _fecha: fechaTxt(e.fecha), _obra: e.obra, _por: e.enviado_por, _origen: e.origen };
      simples.forEach((c) => (base[c.k] = fmtValor(c, d[c.k]) || ''));
      otrasTablas.forEach((c) => (base['t_' + c.k] = (d[c.k] || []).map((r) => c.cols.map((x) => r[x.k]).filter(Boolean).join(' - ')).join('\n')));
      checks.forEach((c) => c.items.forEach((it, i) => (base[`c_${c.k}_${i}`] = (d[c.k] || {})[it] || '')));
      const filas = principal ? (d[principal.k] || []).filter((r) => Object.values(r || {}).some((v) => v)) : [];
      (filas.length ? filas : [{}]).forEach((r) => {
        const fila = { ...base };
        if (principal) principal.cols.forEach((c) => (fila['p_' + c.k] = r[c.k] || ''));
        wsx.addRow(fila).alignment = { vertical: 'top', wrapText: true };
      });
    });
    wsx.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  });

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="Reporte_HSE_${f.desde}_al_${f.hasta}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
}

// PDF solo con las fotos (para subir al OneDrive / Drive): una página por foto, ajustada a A4
function fotosPdf(destino, rutas, titulo) {
  const doc = new PDFDocument({ autoFirstPage: false, margin: 0, info: { Title: titulo } });
  doc.pipe(destino);
  rutas.forEach((r) => {
    let img;
    try { img = doc.openImage(r); } catch { return; }
    const apaisada = img.width > img.height;
    doc.addPage({ size: 'A4', layout: apaisada ? 'landscape' : 'portrait', margin: 0 });
    const m = 18;
    doc.image(img, m, m, { fit: [doc.page.width - m * 2, doc.page.height - m * 2], align: 'center', valign: 'center' });
  });
  doc.end();
  return doc;
}
function aBuffer(fn) {
  return new Promise((resolve, reject) => {
    const partes = [];
    const { PassThrough } = require('stream');
    const s = new PassThrough();
    s.on('data', (c) => partes.push(c)); s.on('end', () => resolve(Buffer.concat(partes))); s.on('error', reject);
    fn(s);
  });
}
const fotosPdfBuffer = (rutas, titulo) => aBuffer((s) => fotosPdf(s, rutas, titulo));
const envioPdfBuffer = (e, dir) => aBuffer((s) => pdf(s, [e], { sinPortada: true, fotos: true, FOTOS_DIR: dir, titulo: e.formato }));

async function excelProtocolos(res, lista) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Protocolos');
  const cols = [{ header: 'Obra', key: 'obra', width: 26 }, { header: 'Ubicación', key: 'ubic', width: 30 }];
  [1, 2, 3].forEach((n) => cols.push(
    { header: HSE.PRUEBAS[n], key: `r${n}`, width: 22 }, { header: `Fecha ${n}ª`, key: `f${n}`, width: 12 }, { header: `Presión ${n}ª (PSI)`, key: `p${n}`, width: 12 }));
  cols.push({ header: 'Pruebas aprobadas', key: 'ap', width: 12 }, { header: 'Avance %', key: 'pct', width: 10 });
  ws.columns = cols;
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F3D5E' } };
  ws.getRow(1).alignment = { wrapText: true, vertical: 'middle' };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  lista.forEach((p) => {
    const f = { obra: p.obra, ubic: p.ubicacion, ap: `${p.aprobadas} de 3`, pct: p.porcentaje / 100 };
    [1, 2, 3].forEach((n) => { const e = p.pruebas[n]; f[`r${n}`] = e ? e.resultado || 'Enviada' : 'Pendiente'; f[`f${n}`] = e ? fechaTxt(e.fecha) : ''; f[`p${n}`] = e ? e.presion : ''; });
    const r = ws.addRow(f);
    r.getCell('pct').numFmt = '0%';
    [1, 2, 3].forEach((n) => {
      const c = r.getCell(`r${n}`);
      const color = c.value === 'Aprobada' ? 'FFE6F5EC' : c.value === 'Pendiente' ? 'FFF2F4F7' : 'FFFDECEA';
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: color } };
    });
  });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="Protocolos_hermeticidad.xlsx"');
  await wb.xlsx.write(res);
  res.end();
}

module.exports = { excelProtocolos, pdf, excel, fotosPdf, fotosPdfBuffer, envioPdfBuffer };
