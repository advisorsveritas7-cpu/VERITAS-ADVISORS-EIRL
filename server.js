// Formatos HSE - recepción diaria de fotos por obra
// Node + Express + SQLite. Las fotos se guardan en data/fotos/AAAA-MM-DD/<obra>/
const express = require('express');
const multer = require('multer');
const Database = require('better-sqlite3');
const archiver = require('archiver');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const HSE = require('./public/esquemas.js');
const reportes = require('./reportes.js');

// Lee .env si existe (lo crea instalar.sh)
try {
  fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split('\n').forEach((l) => {
    const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  });
} catch {}

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';
const SECRET = process.env.SECRET || crypto.createHash('sha256').update(ADMIN_PASSWORD + 'formatos-hse').digest('hex');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const FOTOS_DIR = path.join(DATA_DIR, 'fotos');
const TZ = 'America/Lima';

fs.mkdirSync(FOTOS_DIR, { recursive: true });

// ---------- Base de datos ----------
const db = new Database(path.join(DATA_DIR, 'hse.db'));
db.pragma('journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS obras (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL,
  pin TEXT NOT NULL,
  capataz TEXT DEFAULT '',
  telefono TEXT DEFAULT '',
  activa INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS formatos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL,
  obligatorio INTEGER DEFAULT 0,
  orden INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS envios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  obra_id INTEGER NOT NULL,
  formato_id INTEGER NOT NULL,
  fecha TEXT NOT NULL,
  enviado_por TEXT DEFAULT '',
  observacion TEXT DEFAULT '',
  creado TEXT NOT NULL,
  en_drive INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS fotos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  envio_id INTEGER NOT NULL,
  archivo TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_envios_fecha ON envios(fecha);
`);

// Migraciones (versión 2: foto del formato + foto de la actividad + datos digitales)
function columna(t, c, def) {
  if (!db.prepare(`PRAGMA table_info(${t})`).all().some((r) => r.name === c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`);
}
columna('formatos', 'esquema', "TEXT DEFAULT 'generico'");
columna('envios', 'modo', "TEXT DEFAULT 'foto'");
columna('envios', 'datos', "TEXT DEFAULT ''");
columna('envios', 'lectura', "TEXT DEFAULT ''");
columna('envios', 'lectura_estado', "TEXT DEFAULT ''");
columna('envios', 'revisado', 'INTEGER DEFAULT 0');
columna('fotos', 'tipo', "TEXT DEFAULT 'formato'");
columna('envios', 'actividad', "TEXT DEFAULT ''");
columna('envios', 'protocolo_id', 'INTEGER');
columna('envios', 'prueba', 'INTEGER');
db.exec(`CREATE TABLE IF NOT EXISTS protocolos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  obra_id INTEGER NOT NULL,
  ubicacion TEXT NOT NULL,
  creado TEXT NOT NULL,
  activo INTEGER DEFAULT 1
)`);

if (db.prepare('SELECT COUNT(*) c FROM formatos').get().c === 0) {
  const ins = db.prepare('INSERT INTO formatos (nombre, obligatorio, orden, esquema) VALUES (?,?,?,?)');
  [
    ['ATS', 1, 'ats'], ['Charla diaria', 1, 'charla'], ['Uso de herramientas', 0, 'herramientas'],
    ['Máquinas de poder', 0, 'maquinas'], ['Trabajo en caliente', 0, 'caliente'], ['Trabajo en altura', 0, 'altura'], ['Protocolos', 0, 'protocolo'], ['Otros', 0, 'generico']
  ].forEach(([n, o, e], i) => ins.run(n, o, i, e));
} else {
  const mapa = { 'ats': 'ats', 'charla diaria': 'charla', 'uso de herramientas': 'herramientas', 'máquinas de poder': 'maquinas', 'trabajo en caliente': 'caliente', 'trabajo en altura': 'altura' };
  db.prepare('SELECT id, nombre FROM formatos WHERE esquema=? OR esquema IS NULL').all('generico').forEach((f) => {
    const e = mapa[f.nombre.trim().toLowerCase()];
    if (e) db.prepare('UPDATE formatos SET esquema=? WHERE id=?').run(e, f.id);
  });
  if (!db.prepare("SELECT 1 FROM formatos WHERE esquema='protocolo'").get()) {
    const otros = db.prepare("SELECT orden FROM formatos WHERE esquema='generico' ORDER BY orden LIMIT 1").get();
    db.prepare("INSERT INTO formatos (nombre, obligatorio, orden, esquema) VALUES ('Protocolos',0,?,'protocolo')").run(otros ? otros.orden - 0.25 : 99);
  }
  if (!db.prepare("SELECT 1 FROM formatos WHERE esquema='altura'").get()) {
    const otros = db.prepare("SELECT orden FROM formatos WHERE esquema='generico' ORDER BY orden LIMIT 1").get();
    db.prepare("INSERT INTO formatos (nombre, obligatorio, orden, esquema) VALUES ('Trabajo en altura',0,?,'altura')").run(otros ? otros.orden - 0.5 : 99);
  }
}
if (db.prepare('SELECT COUNT(*) c FROM obras').get().c === 0) {
  db.prepare('INSERT INTO obras (nombre, pin) VALUES (?,?)').run('Obra de prueba', '1234');
}

// ---------- Utilidades ----------
const hoyLima = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const ahoraLima = () => new Date().toLocaleString('sv-SE', { timeZone: TZ });
const esFecha = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'x';

function firmar(datos) {
  const b = Buffer.from(JSON.stringify(datos)).toString('base64url');
  const f = crypto.createHmac('sha256', SECRET).update(b).digest('base64url');
  return `${b}.${f}`;
}
function verificar(token) {
  if (!token || !token.includes('.')) return null;
  const [b, f] = token.split('.');
  const esperado = crypto.createHmac('sha256', SECRET).update(b).digest('base64url');
  if (f.length !== esperado.length || !crypto.timingSafeEqual(Buffer.from(f), Buffer.from(esperado))) return null;
  try {
    const d = JSON.parse(Buffer.from(b, 'base64url').toString());
    if (d.exp && Date.now() > d.exp) return null;
    return d;
  } catch { return null; }
}
function leerCookie(req, nombre) {
  const c = req.headers.cookie || '';
  const m = c.split(/;\s*/).find((x) => x.startsWith(nombre + '='));
  return m ? decodeURIComponent(m.slice(nombre.length + 1)) : null;
}
function soloAdmin(req, res, next) {
  const d = verificar(leerCookie(req, 'hse_admin'));
  if (!d || d.rol !== 'admin') return res.status(401).json({ error: 'Sesión de administrador requerida' });
  next();
}
function soloObra(req, res, next) {
  const d = verificar(req.headers['x-obra-token'] || req.query.t);
  if (!d || d.rol !== 'obra') return res.status(401).json({ error: 'Vuelva a ingresar con el PIN de la obra' });
  const obra = db.prepare('SELECT * FROM obras WHERE id=? AND activa=1').get(d.obra);
  if (!obra) return res.status(401).json({ error: 'Obra no disponible' });
  req.obra = obra;
  next();
}

// ---------- App ----------
const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 20 },
  fileFilter: (req, file, cb) => cb(null, /^image\//.test(file.mimetype))
});

// Lista pública para el formulario del capataz
app.get('/api/config', (req, res) => {
  res.json({
    hoy: hoyLima(),
    obras: db.prepare('SELECT id, nombre FROM obras WHERE activa=1 ORDER BY nombre').all(),
    formatos: db.prepare('SELECT id, nombre, obligatorio, esquema FROM formatos ORDER BY orden, id').all(),
    ia: !!process.env.ANTHROPIC_API_KEY
  });
});

// Ingreso del capataz con PIN de la obra
const intentos = new Map();
app.post('/api/obra/login', (req, res) => {
  const ip = req.ip;
  const n = intentos.get(ip) || { c: 0, t: Date.now() };
  if (Date.now() - n.t > 15 * 60 * 1000) { n.c = 0; n.t = Date.now(); }
  if (n.c >= 10) return res.status(429).json({ error: 'Demasiados intentos. Espere 15 minutos.' });
  const { obraId, pin } = req.body || {};
  const obra = db.prepare('SELECT * FROM obras WHERE id=? AND activa=1').get(Number(obraId));
  if (!obra || String(pin) !== obra.pin) {
    n.c++; intentos.set(ip, n);
    return res.status(401).json({ error: 'PIN incorrecto' });
  }
  intentos.delete(ip);
  res.json({ token: firmar({ rol: 'obra', obra: obra.id, exp: Date.now() + 90 * 864e5 }), obra: { id: obra.id, nombre: obra.nombre } });
});

// Lo que la obra ya envió hoy (para que el capataz vea su avance)
app.get('/api/obra/hoy', soloObra, (req, res) => {
  const fecha = esFecha(req.query.fecha) ? req.query.fecha : hoyLima();
  const filas = db.prepare(`SELECT e.formato_id, COUNT(f.id) fotos FROM envios e
    LEFT JOIN fotos f ON f.envio_id=e.id WHERE e.obra_id=? AND e.fecha=? GROUP BY e.formato_id`).all(req.obra.id, fecha);
  res.json({ fecha, enviados: filas });
});

// Subida: fotos del formato + fotos de la actividad + datos digitales
const campos = upload.fields([{ name: 'fotosFormato', maxCount: 10 }, { name: 'fotosActividad', maxCount: 10 }]);
app.post('/api/obra/subir', soloObra, campos, (req, res) => {
  const { formatoId, fecha, enviadoPor = '', observacion = '', actividad = '' } = req.body;
  const modo = req.body.modo === 'digital' ? 'digital' : 'foto';
  const formato = db.prepare('SELECT * FROM formatos WHERE id=?').get(Number(formatoId));
  if (!formato) return res.status(400).json({ error: 'Elija el tipo de formato' });
  const esq = HSE.ESQUEMAS[formato.esquema] || HSE.ESQUEMAS.generico;
  const fForm = (req.files && req.files.fotosFormato) || [];
  const fAct = (req.files && req.files.fotosActividad) || [];
  let protocoloId = null, prueba = null;
  if (formato.esquema === 'protocolo') {
    prueba = Number(req.body.prueba);
    if (![1, 2, 3].includes(prueba)) return res.status(400).json({ error: 'Elija cuál prueba es (1ª, 2ª o 3ª)' });
    const p = db.prepare('SELECT * FROM protocolos WHERE id=? AND obra_id=?').get(Number(req.body.protocoloId), req.obra.id);
    if (!p) return res.status(400).json({ error: 'Elija la ubicación del protocolo' });
    protocoloId = p.id;
    if (!fForm.length) return res.status(400).json({ error: 'Falta la foto de la prueba' });
  }
  if (modo === 'foto' && !fForm.length) return res.status(400).json({ error: 'Falta la foto del formato' });
  if (formato.esquema === 'ats' && !fAct.length) return res.status(400).json({ error: 'Falta la foto de la actividad' });
  if (!String(actividad).trim()) return res.status(400).json({ error: 'Escriba qué trabajo se hizo' });
  let datos = {};
  try { datos = req.body.datos ? JSON.parse(req.body.datos) : {}; } catch { return res.status(400).json({ error: 'Datos del formulario inválidos' }); }
  if (modo === 'digital') {
    const err = HSE.validar(esq, datos);
    if (err) return res.status(400).json({ error: err });
    if (!datos._firma) return res.status(400).json({ error: 'Falta la firma del responsable' });
  } else if (formato.esquema === 'protocolo') {
    const err = HSE.validar(esq, datos);
    if (err) return res.status(400).json({ error: err });
  } else if (esq.cuadro) {
    const err = HSE.validar(esq, datos, esq.cuadro);
    if (err) return res.status(400).json({ error: err + ' (cuadro en letra clara)' });
  }
  const f = esFecha(fecha) ? fecha : hoyLima();
  if (f > hoyLima()) return res.status(400).json({ error: 'La fecha no puede ser futura' });

  const carpeta = path.join(FOTOS_DIR, f, `${req.obra.id}-${slug(req.obra.nombre)}`);
  fs.mkdirSync(carpeta, { recursive: true });

  const tx = db.transaction(() => {
    const envio = db.prepare(`INSERT INTO envios (obra_id, formato_id, fecha, enviado_por, observacion, creado, modo, datos, actividad, protocolo_id, prueba)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(req.obra.id, formato.id, f, String(enviadoPor).slice(0, 80), String(observacion).slice(0, 300),
      ahoraLima(), modo, JSON.stringify(datos), String(actividad).slice(0, 600), protocoloId, prueba);
    const id = envio.lastInsertRowid;
    const insFoto = db.prepare('INSERT INTO fotos (envio_id, archivo, tipo) VALUES (?,?,?)');
    [['formato', fForm], ['actividad', fAct]].forEach(([tipo, lista]) => lista.forEach((file, i) => {
      const ext = file.mimetype === 'image/png' ? '.png' : '.jpg';
      const nombre = `${slug(formato.nombre)}_${id}_${tipo}_${i + 1}${ext}`;
      fs.writeFileSync(path.join(carpeta, nombre), file.buffer);
      insFoto.run(id, path.relative(FOTOS_DIR, path.join(carpeta, nombre)), tipo);
    }));
    return id;
  });
  const id = tx();
  if (modo === 'foto' && formato.esquema !== 'protocolo') setImmediate(() => leerConIA(id).catch(() => {}));
  res.json({ ok: true, envioId: id, fotos: fForm.length + fAct.length });
});

// Reporte del capataz: lo que su obra envió
app.get('/api/obra/envios', soloObra, (req, res) => {
  const hasta = esFecha(req.query.hasta) ? req.query.hasta : hoyLima();
  const desde = esFecha(req.query.desde) ? req.query.desde : hasta;
  res.json(listarEnvios({ desde, hasta, obra: req.obra.id }).map((e) => ({
    id: e.id, fecha: e.fecha, hora: e.creado.slice(11, 16), formato: e.formato, modo: e.modo, actividad: e.actividad,
    enviado_por: e.enviado_por, nFormato: e.fotos.filter((x) => x.tipo === 'formato').length,
    nActividad: e.fotos.filter((x) => x.tipo === 'actividad').length, revisado: e.revisado
  })));
});
app.get('/api/obra/reporte.pdf', soloObra, (req, res) => {
  const hasta = esFecha(req.query.hasta) ? req.query.hasta : hoyLima();
  const desde = esFecha(req.query.desde) ? req.query.desde : hasta;
  const envios = listarEnvios({ desde, hasta, obra: req.obra.id });
  if (!envios.length) return res.status(404).send('No hay envíos en esas fechas');
  reportes.pdf(res, envios, { desde, hasta, titulo: `Envíos de ${req.obra.nombre}`, fotos: true, FOTOS_DIR });
});

// ---------- Datos y lectura con IA ----------
function listarEnvios({ desde, hasta, obra, formato, ids }) {
  let sql = `SELECT e.*, o.nombre obra, fo.nombre formato, fo.esquema, pr.ubicacion FROM envios e
    JOIN obras o ON o.id=e.obra_id JOIN formatos fo ON fo.id=e.formato_id LEFT JOIN protocolos pr ON pr.id=e.protocolo_id WHERE 1=1`;
  const p = [];
  if (ids) { sql += ` AND e.id IN (${ids.map(() => '?').join(',')})`; p.push(...ids); }
  if (desde) { sql += ' AND e.fecha>=?'; p.push(desde); }
  if (hasta) { sql += ' AND e.fecha<=?'; p.push(hasta); }
  if (obra) { sql += ' AND e.obra_id=?'; p.push(Number(obra)); }
  if (formato) { sql += ' AND e.formato_id=?'; p.push(Number(formato)); }
  sql += ' ORDER BY e.fecha, o.nombre, e.creado';
  const fotosDe = db.prepare('SELECT id, archivo, tipo FROM fotos WHERE envio_id=? ORDER BY tipo DESC, id');
  return db.prepare(sql).all(...p).map((e) => {
    let datos = {}, lectura = {};
    try { datos = JSON.parse(e.datos || '{}'); } catch {}
    try { lectura = JSON.parse(e.lectura || '{}'); } catch {}
    const final = e.revisado || e.modo === 'digital' ? datos : HSE.unir(lectura, datos);
    const origen = e.revisado ? 'Revisado por el encargado' : e.modo === 'digital' ? 'Formato digital' :
      (Object.keys(lectura).length ? 'Foto + lectura IA (verificar)' : (Object.keys(datos).length ? 'Foto + cuadro del capataz' : 'Solo foto'));
    if (e.esquema === 'protocolo') { final.ubicacion = e.ubicacion || ''; final.prueba = HSE.PRUEBAS[e.prueba] || ''; }
    return { ...e, datosObj: datos, lecturaObj: lectura, final, origen, esq: HSE.ESQUEMAS[e.esquema] || HSE.ESQUEMAS.generico, fotos: fotosDe.all(e.id) };
  });
}

async function leerConIA(envioId) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return;
  const [e] = listarEnvios({ ids: [envioId] });
  if (!e) return;
  const fotos = e.fotos.filter((f) => f.tipo === 'formato').slice(0, 4);
  if (!fotos.length) return;
  db.prepare('UPDATE envios SET lectura_estado=? WHERE id=?').run('leyendo', envioId);
  try {
    const imagenes = fotos.map((f) => ({
      type: 'image',
      source: { type: 'base64', media_type: f.archivo.endsWith('.png') ? 'image/png' : 'image/jpeg', data: fs.readFileSync(path.join(FOTOS_DIR, f.archivo)).toString('base64') }
    }));
    const texto = `Estas fotos son un formato de seguridad de obra (${e.esq.titulo}). Puede estar escrito a mano con mala letra o estar girado.
Transcribe su contenido y responde SOLO con un JSON con exactamente esta estructura (mismas claves):
${JSON.stringify(HSE.plantilla(e.esq), null, 1)}
Reglas: las tablas son listas con una fila por renglón escrito (omite renglones vacíos). En las listas de verificación usa "SI", "NO" o "N/A" según lo marcado, o "" si no se ve.
Fechas en formato AAAA-MM-DD y horas HH:MM (24 h). Corrige la ortografía para que se lea claro, sin inventar contenido. Si algo no se entiende deja "".
Agrega "_confianza": "alta" | "media" | "baja" y "_notas" con lo que no se pudo leer.`;
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: process.env.IA_MODELO || 'claude-sonnet-5-5', max_tokens: 4000, messages: [{ role: 'user', content: [...imagenes, { type: 'text', text: texto }] }] })
    });
    const j = await r.json();
    if (!r.ok) throw new Error((j.error && j.error.message) || r.status);
    const t = (j.content || []).map((c) => c.text || '').join('');
    const obj = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
    db.prepare('UPDATE envios SET lectura=?, lectura_estado=? WHERE id=?').run(JSON.stringify(obj), 'ok', envioId);
  } catch (err) {
    db.prepare('UPDATE envios SET lectura_estado=? WHERE id=?').run('error: ' + String(err.message || err).slice(0, 150), envioId);
  }
}

// ---------- Administración ----------
app.post('/api/admin/login', (req, res) => {
  if ((req.body || {}).password !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Contraseña incorrecta' });
  const t = firmar({ rol: 'admin', exp: Date.now() + 7 * 864e5 });
  res.setHeader('Set-Cookie', `hse_admin=${encodeURIComponent(t)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${7 * 86400}`);
  res.json({ ok: true });
});
app.post('/api/admin/logout', (req, res) => {
  res.setHeader('Set-Cookie', 'hse_admin=; HttpOnly; Path=/; Max-Age=0');
  res.json({ ok: true });
});

// Resumen del día: obra x formato
app.get('/api/admin/resumen', soloAdmin, (req, res) => {
  const fecha = esFecha(req.query.fecha) ? req.query.fecha : hoyLima();
  const obras = db.prepare('SELECT id, nombre, capataz, telefono FROM obras WHERE activa=1 ORDER BY nombre').all();
  const formatos = db.prepare('SELECT id, nombre, obligatorio, esquema FROM formatos ORDER BY orden, id').all();
  const envios = db.prepare(`SELECT e.id, e.obra_id, e.formato_id, e.fecha, e.enviado_por, e.observacion, e.creado, e.en_drive, e.modo, e.actividad, e.revisado, e.lectura_estado, o.nombre obra, fo.nombre formato,
      (SELECT COUNT(*) FROM fotos f WHERE f.envio_id=e.id) nfotos
    FROM envios e JOIN obras o ON o.id=e.obra_id JOIN formatos fo ON fo.id=e.formato_id
    WHERE e.fecha=? ORDER BY e.creado DESC`).all(fecha);
  const fotos = db.prepare(`SELECT f.id, f.envio_id, f.tipo FROM fotos f JOIN envios e ON e.id=f.envio_id WHERE e.fecha=?`).all(fecha);
  res.json({ fecha, obras, formatos, envios, fotos });
});

// Historial: cumplimiento de obligatorios en los últimos N días
app.get('/api/admin/historial', soloAdmin, (req, res) => {
  const dias = Math.min(Number(req.query.dias) || 7, 31);
  const hasta = esFecha(req.query.hasta) ? req.query.hasta : hoyLima();
  const fechas = [];
  const base = new Date(hasta + 'T12:00:00Z');
  for (let i = dias - 1; i >= 0; i--) fechas.push(new Date(base - i * 864e5).toISOString().slice(0, 10));
  const obras = db.prepare('SELECT id, nombre FROM obras WHERE activa=1 ORDER BY nombre').all();
  const oblig = db.prepare('SELECT id FROM formatos WHERE obligatorio=1').all().map((r) => r.id);
  const filas = db.prepare(`SELECT obra_id, fecha, formato_id FROM envios WHERE fecha BETWEEN ? AND ? GROUP BY obra_id, fecha, formato_id`).all(fechas[0], hasta);
  const set = new Set(filas.map((r) => `${r.obra_id}|${r.fecha}|${r.formato_id}`));
  const cualquiera = new Set(filas.map((r) => `${r.obra_id}|${r.fecha}`));
  res.json({
    fechas, obligatorios: oblig.length,
    obras: obras.map((o) => ({
      ...o,
      dias: fechas.map((f) => ({
        fecha: f,
        cumplidos: oblig.filter((id) => set.has(`${o.id}|${f}|${id}`)).length,
        algo: cualquiera.has(`${o.id}|${f}`)
      }))
    }))
  });
});

app.get('/api/admin/foto/:id', soloAdmin, (req, res) => {
  const f = db.prepare('SELECT archivo FROM fotos WHERE id=?').get(Number(req.params.id));
  if (!f) return res.status(404).end();
  const ruta = path.resolve(FOTOS_DIR, f.archivo);
  if (!ruta.startsWith(path.resolve(FOTOS_DIR))) return res.status(400).end();
  res.sendFile(ruta);
});

app.post('/api/admin/envio/:id/drive', soloAdmin, (req, res) => {
  db.prepare('UPDATE envios SET en_drive=? WHERE id=?').run(req.body.valor ? 1 : 0, Number(req.params.id));
  res.json({ ok: true });
});
app.post('/api/admin/drive-dia', soloAdmin, (req, res) => {
  const { fecha, obraId } = req.body || {};
  if (!esFecha(fecha)) return res.status(400).json({ error: 'Fecha inválida' });
  if (obraId) db.prepare('UPDATE envios SET en_drive=1 WHERE fecha=? AND obra_id=?').run(fecha, Number(obraId));
  else db.prepare('UPDATE envios SET en_drive=1 WHERE fecha=?').run(fecha);
  res.json({ ok: true });
});
app.delete('/api/admin/envio/:id', soloAdmin, (req, res) => {
  const id = Number(req.params.id);
  const fotos = db.prepare('SELECT archivo FROM fotos WHERE envio_id=?').all(id);
  fotos.forEach((f) => { try { fs.unlinkSync(path.join(FOTOS_DIR, f.archivo)); } catch {} });
  db.prepare('DELETE FROM fotos WHERE envio_id=?').run(id);
  db.prepare('DELETE FROM envios WHERE id=?').run(id);
  res.json({ ok: true });
});

// ZIP del día (opcionalmente de una obra) organizado por obra/formato, listo para subir al Drive
app.get('/api/admin/zip', soloAdmin, (req, res) => {
  const fecha = esFecha(req.query.fecha) ? req.query.fecha : hoyLima();
  const obraId = req.query.obra ? Number(req.query.obra) : null;
  const filas = db.prepare(`SELECT f.archivo, f.tipo, o.nombre obra, fo.nombre formato FROM fotos f
    JOIN envios e ON e.id=f.envio_id JOIN obras o ON o.id=e.obra_id JOIN formatos fo ON fo.id=e.formato_id
    WHERE e.fecha=? ${obraId ? 'AND e.obra_id=?' : ''}`).all(...(obraId ? [fecha, obraId] : [fecha]));
  if (!filas.length) return res.status(404).send('No hay fotos para esa fecha');
  res.attachment(`Formatos_HSE_${fecha}${obraId ? '_' + slug(filas[0].obra) : ''}.zip`);
  const zip = archiver('zip', { zlib: { level: 1 } });
  zip.pipe(res);
  filas.forEach((r) => {
    const ruta = path.join(FOTOS_DIR, r.archivo);
    if (fs.existsSync(ruta)) zip.file(ruta, { name: `${fecha}/${slug(r.obra)}/${slug(r.formato)}/${r.tipo === 'actividad' ? 'actividad/' : ''}${path.basename(r.archivo)}` });
  });
  zip.finalize();
});

// Obras
app.get('/api/admin/obras', soloAdmin, (req, res) => {
  res.json(db.prepare('SELECT * FROM obras ORDER BY activa DESC, nombre').all());
});
app.post('/api/admin/obras', soloAdmin, (req, res) => {
  const { id, nombre, pin, capataz = '', telefono = '', activa = 1 } = req.body || {};
  if (!nombre || !pin) return res.status(400).json({ error: 'Nombre y PIN son obligatorios' });
  if (!/^\d{4,8}$/.test(String(pin))) return res.status(400).json({ error: 'El PIN debe tener de 4 a 8 dígitos' });
  if (id) db.prepare('UPDATE obras SET nombre=?, pin=?, capataz=?, telefono=?, activa=? WHERE id=?').run(nombre, String(pin), capataz, telefono, activa ? 1 : 0, Number(id));
  else db.prepare('INSERT INTO obras (nombre, pin, capataz, telefono) VALUES (?,?,?,?)').run(nombre, String(pin), capataz, telefono);
  res.json({ ok: true });
});

// Formatos
app.get('/api/admin/formatos', soloAdmin, (req, res) => {
  res.json(db.prepare('SELECT * FROM formatos ORDER BY orden, id').all());
});
app.post('/api/admin/formatos', soloAdmin, (req, res) => {
  const { id, nombre, obligatorio = 0 } = req.body || {};
  const esquema = HSE.ESQUEMAS[req.body.esquema] ? req.body.esquema : 'generico';
  if (!nombre) return res.status(400).json({ error: 'Nombre obligatorio' });
  if (id) db.prepare('UPDATE formatos SET nombre=?, obligatorio=?, esquema=? WHERE id=?').run(nombre, obligatorio ? 1 : 0, esquema, Number(id));
  else db.prepare('INSERT INTO formatos (nombre, obligatorio, esquema, orden) VALUES (?,?,?,(SELECT IFNULL(MAX(orden),0)+1 FROM formatos))').run(nombre, obligatorio ? 1 : 0, esquema);
  res.json({ ok: true });
});


// Reportes y datos de cada envío
function filtrosDe(q) {
  const hasta = esFecha(q.hasta) ? q.hasta : hoyLima();
  const desde = esFecha(q.desde) ? q.desde : hasta;
  return { desde, hasta, obra: q.obra || null, formato: q.formato || null };
}
app.get('/api/admin/envios', soloAdmin, (req, res) => {
  res.json(listarEnvios(filtrosDe(req.query)).map((e) => ({
    id: e.id, fecha: e.fecha, hora: e.creado.slice(11, 16), obra: e.obra, formato: e.formato, esquema: e.esquema, modo: e.modo,
    actividad: e.actividad, enviado_por: e.enviado_por, origen: e.origen, revisado: e.revisado, lectura_estado: e.lectura_estado,
    resumen: e.final[e.esq.resumen] || '', fotos: e.fotos.map((f) => ({ id: f.id, tipo: f.tipo }))
  })));
});
app.get('/api/admin/envio/:id', soloAdmin, (req, res) => {
  const [e] = listarEnvios({ ids: [Number(req.params.id)] });
  if (!e) return res.status(404).json({ error: 'No existe' });
  const prot = e.protocolo_id ? db.prepare('SELECT ubicacion FROM protocolos WHERE id=?').get(e.protocolo_id) : null;
  res.json({ id: e.id, fecha: e.fecha, hora: e.creado.slice(11, 16), obra: e.obra, formato: e.formato, esquema: e.esquema, modo: e.modo,
    protocolo: prot ? `${prot.ubicacion} · ${HSE.PRUEBAS[e.prueba] || ''}` : '',
    actividad: e.actividad, observacion: e.observacion, enviado_por: e.enviado_por, origen: e.origen, revisado: e.revisado,
    lectura_estado: e.lectura_estado, final: e.final, fotos: e.fotos.map((f) => ({ id: f.id, tipo: f.tipo })) });
});
app.post('/api/admin/envio/:id/datos', soloAdmin, (req, res) => {
  const id = Number(req.params.id);
  const ant = db.prepare('SELECT datos FROM envios WHERE id=?').get(id);
  if (!ant) return res.status(404).json({ error: 'No existe' });
  let previo = {};
  try { previo = JSON.parse(ant.datos || '{}'); } catch {}
  const datos = Object.assign({}, req.body.datos || {});
  ['_firma', '_firmante'].forEach((k) => { if (previo[k]) datos[k] = previo[k]; });
  db.prepare('UPDATE envios SET datos=?, revisado=1, actividad=COALESCE(?, actividad) WHERE id=?')
    .run(JSON.stringify(datos), typeof req.body.actividad === 'string' ? req.body.actividad.slice(0, 600) : null, id);
  res.json({ ok: true });
});
app.post('/api/admin/envio/:id/leer', soloAdmin, async (req, res) => {
  if (!process.env.ANTHROPIC_API_KEY) return res.status(400).json({ error: 'La lectura con IA no está activada en el servidor' });
  await leerConIA(Number(req.params.id));
  const e = db.prepare('SELECT lectura_estado FROM envios WHERE id=?').get(Number(req.params.id));
  res.json({ ok: e && e.lectura_estado === 'ok', estado: e && e.lectura_estado });
});
app.get('/api/admin/reporte.xlsx', soloAdmin, async (req, res) => {
  const f = filtrosDe(req.query);
  const envios = listarEnvios(f);
  if (!envios.length) return res.status(404).send('No hay envíos con esos filtros');
  try { await reportes.excel(res, envios, f); } catch (e) { console.error(e); if (!res.headersSent) res.status(500).send('Error al generar el Excel'); }
});
app.get('/api/admin/reporte.pdf', soloAdmin, (req, res) => {
  const f = filtrosDe(req.query);
  const envios = listarEnvios(f);
  if (!envios.length) return res.status(404).send('No hay envíos con esos filtros');
  reportes.pdf(res, envios, { ...f, titulo: 'Reporte de formatos HSE', fotos: req.query.fotos !== '0', FOTOS_DIR });
});

// Fotos convertidas a PDF para subir al OneDrive de ALFACO
function nombrePdf(e) { return `${e.fecha}_${slug(e.obra)}_${slug(e.formato)}_${e.id}.pdf`; }
function rutasFotos(e, tipo) {
  return e.fotos.filter((f) => tipo === 'todas' || f.tipo === tipo).map((f) => path.join(FOTOS_DIR, f.archivo)).filter((r) => fs.existsSync(r));
}
app.get('/api/admin/envio/:id/fotos.pdf', soloAdmin, (req, res) => {
  const [e] = listarEnvios({ ids: [Number(req.params.id)] });
  if (!e) return res.status(404).send('No existe');
  const tipo = ['formato', 'actividad', 'todas'].includes(req.query.tipo) ? req.query.tipo : 'formato';
  // Formato llenado en digital: el PDF es el formato con sus datos, firma y foto de la actividad
  if (e.modo === 'digital') return reportes.pdf(res, [e], { sinPortada: true, fotos: true, FOTOS_DIR, titulo: e.formato, nombre: nombrePdf(e) });
  let rutas = rutasFotos(e, tipo);
  if (!rutas.length) rutas = rutasFotos(e, 'todas');
  if (!rutas.length) return res.status(404).send('Este envío no tiene fotos');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${nombrePdf(e)}"`);
  reportes.fotosPdf(res, rutas, `${e.formato} - ${e.obra} - ${e.fecha}`);
});
// ZIP del día con un PDF por envío (carpetas obra/formato), listo para arrastrar al OneDrive
app.get('/api/admin/zip-pdf', soloAdmin, async (req, res) => {
  const fecha = esFecha(req.query.fecha) ? req.query.fecha : hoyLima();
  const envios = listarEnvios({ desde: fecha, hasta: fecha, obra: req.query.obra || null });
  const conFotos = envios.filter((e) => e.fotos.length || e.modo === 'digital');
  if (!conFotos.length) return res.status(404).send('No hay fotos para esa fecha');
  res.attachment(`Formatos_HSE_PDF_${fecha}${req.query.obra ? '_' + slug(conFotos[0].obra) : ''}.zip`);
  const zip = archiver('zip', { zlib: { level: 1 } });
  zip.pipe(res);
  for (const e of conFotos) {
    let rutas = rutasFotos(e, 'formato');
    if (!rutas.length) rutas = rutasFotos(e, 'todas');
    try {
      const buf = e.modo === 'digital' ? await reportes.envioPdfBuffer(e, FOTOS_DIR) : await reportes.fotosPdfBuffer(rutas, `${e.formato} - ${e.obra} - ${e.fecha}`);
      zip.append(buf, { name: `${fecha}/${slug(e.obra)}/${slug(e.formato)}/${nombrePdf(e)}` });
    } catch (err) { console.error(err); }
  }
  zip.finalize();
});

// ---------- Protocolos (3 pruebas de hermeticidad por ubicación) ----------
function estadoProtocolos(filtro) {
  let sql = `SELECT p.*, o.nombre obra FROM protocolos p JOIN obras o ON o.id=p.obra_id WHERE p.activo=1`;
  const args = [];
  if (filtro.obra) { sql += ' AND p.obra_id=?'; args.push(Number(filtro.obra)); }
  sql += ' ORDER BY o.nombre, p.ubicacion';
  const pruebas = db.prepare(`SELECT e.id, e.prueba, e.fecha, e.creado, e.datos, e.enviado_por,
      (SELECT COUNT(*) FROM fotos f WHERE f.envio_id=e.id) nfotos
    FROM envios e WHERE e.protocolo_id=? ORDER BY e.creado`);
  return db.prepare(sql).all(...args).map((p) => {
    const est = {};
    pruebas.all(p.id).forEach((e) => {
      let d = {};
      try { d = JSON.parse(e.datos || '{}'); } catch {}
      est[e.prueba] = { envio: e.id, fecha: e.fecha, hora: e.creado.slice(11, 16), resultado: d.resultado || '', por: e.enviado_por, fotos: e.nfotos,
        presion: d.presion_prueba || '', intentos: ((est[e.prueba] || {}).intentos || 0) + 1 };
    });
    const aprobadas = [1, 2, 3].filter((n) => est[n] && est[n].resultado === 'Aprobada').length;
    return { id: p.id, obra_id: p.obra_id, obra: p.obra, ubicacion: p.ubicacion, pruebas: est, aprobadas, porcentaje: Math.round((aprobadas * 100) / 3) };
  });
}
app.get('/api/obra/protocolos', soloObra, (req, res) => res.json(estadoProtocolos({ obra: req.obra.id })));
app.post('/api/obra/protocolos', soloObra, (req, res) => {
  const ubic = String((req.body || {}).ubicacion || '').trim().replace(/\s+/g, ' ').slice(0, 120);
  if (!ubic) return res.status(400).json({ error: 'Escriba la ubicación (torre, piso, departamento)' });
  const existe = db.prepare('SELECT id FROM protocolos WHERE obra_id=? AND activo=1 AND lower(ubicacion)=lower(?)').get(req.obra.id, ubic);
  if (existe) return res.json({ id: existe.id, existia: true });
  const r = db.prepare('INSERT INTO protocolos (obra_id, ubicacion, creado) VALUES (?,?,?)').run(req.obra.id, ubic, ahoraLima());
  res.json({ id: r.lastInsertRowid });
});
app.get('/api/admin/protocolos', soloAdmin, (req, res) => res.json(estadoProtocolos({ obra: req.query.obra })));
app.post('/api/admin/protocolo/:id', soloAdmin, (req, res) => {
  const { ubicacion, activo } = req.body || {};
  if (typeof ubicacion === 'string' && ubicacion.trim()) db.prepare('UPDATE protocolos SET ubicacion=? WHERE id=?').run(ubicacion.trim().slice(0, 120), Number(req.params.id));
  if (activo === 0 || activo === false) db.prepare('UPDATE protocolos SET activo=0 WHERE id=?').run(Number(req.params.id));
  res.json({ ok: true });
});
app.get('/api/admin/protocolos.xlsx', soloAdmin, async (req, res) => {
  const lista = estadoProtocolos({ obra: req.query.obra });
  if (!lista.length) return res.status(404).send('No hay protocolos');
  try { await reportes.excelProtocolos(res, lista); } catch (e) { console.error(e); if (!res.headersSent) res.status(500).send('Error al generar el Excel'); }
});

app.get('/panel', (req, res) => res.sendFile(path.join(__dirname, 'public', 'panel.html')));

process.on('unhandledRejection', (e) => console.error('Error:', e));
process.on('uncaughtException', (e) => console.error('Error:', e));

app.listen(PORT, () => {
  console.log(`Formatos HSE escuchando en http://localhost:${PORT}`);
  if (!process.env.ADMIN_PASSWORD) console.log('AVISO: defina ADMIN_PASSWORD antes de usarlo en producción (contraseña actual: admin123)');
});
