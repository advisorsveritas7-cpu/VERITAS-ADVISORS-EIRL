// Formatos HSE - recepción diaria de fotos por obra
// Node + Express + SQLite. Las fotos se guardan en data/fotos/AAAA-MM-DD/<obra>/
const express = require('express');
const multer = require('multer');
const Database = require('better-sqlite3');
const archiver = require('archiver');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');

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

if (db.prepare('SELECT COUNT(*) c FROM formatos').get().c === 0) {
  const ins = db.prepare('INSERT INTO formatos (nombre, obligatorio, orden) VALUES (?,?,?)');
  [
    ['ATS', 1], ['Charla diaria', 1], ['Uso de herramientas', 0],
    ['Máquinas de poder', 0], ['Trabajo en caliente', 0], ['Otros', 0]
  ].forEach(([n, o], i) => ins.run(n, o, i));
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
  const d = verificar(req.headers['x-obra-token']);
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
    formatos: db.prepare('SELECT id, nombre, obligatorio FROM formatos ORDER BY orden, id').all()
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

// Subida de fotos
app.post('/api/obra/subir', soloObra, upload.array('fotos', 20), (req, res) => {
  const { formatoId, fecha, enviadoPor = '', observacion = '' } = req.body;
  const formato = db.prepare('SELECT * FROM formatos WHERE id=?').get(Number(formatoId));
  if (!formato) return res.status(400).json({ error: 'Elija el tipo de formato' });
  if (!req.files || !req.files.length) return res.status(400).json({ error: 'Adjunte al menos una foto' });
  const f = esFecha(fecha) ? fecha : hoyLima();
  if (f > hoyLima()) return res.status(400).json({ error: 'La fecha no puede ser futura' });

  const carpeta = path.join(FOTOS_DIR, f, `${req.obra.id}-${slug(req.obra.nombre)}`);
  fs.mkdirSync(carpeta, { recursive: true });

  const tx = db.transaction(() => {
    const envio = db.prepare(`INSERT INTO envios (obra_id, formato_id, fecha, enviado_por, observacion, creado)
      VALUES (?,?,?,?,?,?)`).run(req.obra.id, formato.id, f, String(enviadoPor).slice(0, 80), String(observacion).slice(0, 300), ahoraLima());
    const insFoto = db.prepare('INSERT INTO fotos (envio_id, archivo) VALUES (?,?)');
    req.files.forEach((file, i) => {
      const ext = file.mimetype === 'image/png' ? '.png' : '.jpg';
      const nombre = `${slug(formato.nombre)}_${envio.lastInsertRowid}_${i + 1}${ext}`;
      fs.writeFileSync(path.join(carpeta, nombre), file.buffer);
      insFoto.run(envio.lastInsertRowid, path.relative(FOTOS_DIR, path.join(carpeta, nombre)));
    });
    return envio.lastInsertRowid;
  });
  const id = tx();
  res.json({ ok: true, envioId: id, fotos: req.files.length });
});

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
  const formatos = db.prepare('SELECT id, nombre, obligatorio FROM formatos ORDER BY orden, id').all();
  const envios = db.prepare(`SELECT e.*, o.nombre obra, fo.nombre formato,
      (SELECT COUNT(*) FROM fotos f WHERE f.envio_id=e.id) nfotos
    FROM envios e JOIN obras o ON o.id=e.obra_id JOIN formatos fo ON fo.id=e.formato_id
    WHERE e.fecha=? ORDER BY e.creado DESC`).all(fecha);
  const fotos = db.prepare(`SELECT f.id, f.envio_id FROM fotos f JOIN envios e ON e.id=f.envio_id WHERE e.fecha=?`).all(fecha);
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
  const filas = db.prepare(`SELECT f.archivo, o.nombre obra, fo.nombre formato FROM fotos f
    JOIN envios e ON e.id=f.envio_id JOIN obras o ON o.id=e.obra_id JOIN formatos fo ON fo.id=e.formato_id
    WHERE e.fecha=? ${obraId ? 'AND e.obra_id=?' : ''}`).all(...(obraId ? [fecha, obraId] : [fecha]));
  if (!filas.length) return res.status(404).send('No hay fotos para esa fecha');
  res.attachment(`Formatos_HSE_${fecha}${obraId ? '_' + slug(filas[0].obra) : ''}.zip`);
  const zip = archiver('zip', { zlib: { level: 1 } });
  zip.pipe(res);
  filas.forEach((r) => {
    const ruta = path.join(FOTOS_DIR, r.archivo);
    if (fs.existsSync(ruta)) zip.file(ruta, { name: `${fecha}/${slug(r.obra)}/${slug(r.formato)}/${path.basename(r.archivo)}` });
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
  if (!nombre) return res.status(400).json({ error: 'Nombre obligatorio' });
  if (id) db.prepare('UPDATE formatos SET nombre=?, obligatorio=? WHERE id=?').run(nombre, obligatorio ? 1 : 0, Number(id));
  else db.prepare('INSERT INTO formatos (nombre, obligatorio, orden) VALUES (?,?,(SELECT IFNULL(MAX(orden),0)+1 FROM formatos))').run(nombre, obligatorio ? 1 : 0);
  res.json({ ok: true });
});

app.get('/panel', (req, res) => res.sendFile(path.join(__dirname, 'public', 'panel.html')));

app.listen(PORT, () => {
  console.log(`Formatos HSE escuchando en http://localhost:${PORT}`);
  if (!process.env.ADMIN_PASSWORD) console.log('AVISO: defina ADMIN_PASSWORD antes de usarlo en producción (contraseña actual: admin123)');
});
