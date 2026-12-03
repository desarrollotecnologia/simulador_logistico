import crypto from 'crypto';
import fs from 'fs';
import express from 'express';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import { pool } from './config/db.js';
import { calcularCapacidad } from './services/capacidades.js';
import { obtenerEstado, obtenerEstudio, refrescarEstudio } from './services/estudio.service.js';
import { responder } from './services/agente.service.js';
import { nombreVisible, PERMITIDOS, procesarCarga } from './services/archivos.service.js';
import { obtenerMemoria, registrarConsulta } from './services/memoria.service.js';
import { simularOperacion } from './services/simulacion.service.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT) || 3020;

app.use(express.json());

const DIR_ARCHIVOS = path.join(__dirname, 'data', 'archivos');
const upload = multer({
  storage: multer.diskStorage({
    destination(_req, _file, cb) {
      fs.mkdirSync(DIR_ARCHIVOS, { recursive: true });
      cb(null, DIR_ARCHIVOS);
    },
    filename(_req, file, cb) {
      const ext = path.extname(file.originalname || '').toLowerCase().replace(/[^.a-z0-9]/g, '');
      cb(null, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`);
    },
  }),
  limits: { fileSize: 12 * 1024 * 1024, files: 1 },
  fileFilter(_req, file, cb) {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!PERMITIDOS.has(ext)) {
      cb(new Error('Formato no recibido. Usa Excel, CSV, TXT, PDF o una imagen.'));
      return;
    }
    cb(null, true);
  },
});
app.use(express.static(path.join(__dirname, 'frontend'), {
  setHeaders(res, filePath) {
    if (/\.(html|js|css)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'no-store');
    }
  },
}));

app.get('/api/salud', async (_req, res) => {
  try {
    await pool.query('SELECT 1 AS ok');
    res.json({ ok: true });
  } catch (err) {
    res.status(503).json({ ok: false, error: err.message });
  }
});

app.get('/api/estudio', (_req, res) => {
  const estudio = obtenerEstudio();
  res.json({
    ...obtenerEstado(),
    estudio: estudio ? { ...estudio, capacidad: calcularCapacidad(estudio) } : null,
  });
});

app.post('/api/estudio/actualizar', (_req, res) => {
  refrescarEstudio();
  res.json(obtenerEstado());
});

app.get('/api/memoria', async (_req, res) => {
  res.json(await obtenerMemoria());
});

app.post('/api/archivos', (req, res) => {
  upload.single('archivo')(req, res, async (err) => {
    if (err) {
      const msg = err.code === 'LIMIT_FILE_SIZE'
        ? 'El archivo pasa de 12 MB.'
        : (err.message || 'No se pudo recibir el archivo.');
      res.status(400).json({ error: msg });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'Adjunta un archivo.' });
      return;
    }
    const nota = String(req.body?.nota || '').trim();
    if (nota.length > 500) {
      fs.unlink(req.file.path, () => {});
      res.status(400).json({ error: 'La pregunta es demasiado larga.' });
      return;
    }
    try {
      const salida = await procesarCarga({
        ruta: req.file.path,
        nombre: nombreVisible(req.file.originalname),
        mime: req.file.mimetype || '',
        nota,
      });
      res.json(salida);
    } catch (error) {
      res.status(400).json({ error: error.message || 'No se pudo leer el archivo.' });
    }
  });
});

app.post('/api/agente', async (req, res) => {
  const pregunta = String(req.body?.pregunta || '').trim();
  if (!pregunta) {
    res.status(400).json({ error: 'Escribe una pregunta.' });
    return;
  }
  if (pregunta.length > 500) {
    res.status(400).json({ error: 'La pregunta es demasiado larga.' });
    return;
  }
  try {
    const salida = await responder(pregunta);
    await registrarConsulta(pregunta, salida);
    res.json(salida);
  } catch (err) {
    res.status(500).json({ error: err.message || 'No se pudo consultar.' });
  }
});

app.post('/api/simulacion', (req, res) => {
  const estudio = obtenerEstudio();
  if (!estudio) {
    res.status(503).json({ error: 'El estudio todavía no está listo.' });
    return;
  }
  const body = req.body || {};
  const salidaRaw = body.salidaCanales;
  const loteRaw = body.loteCanales;
  const demoraRaw = body.demoraDias;
  const salidaCanales = salidaRaw === '' || salidaRaw == null ? null : Number(salidaRaw);
  const loteCanales = loteRaw === '' || loteRaw == null ? 0 : Number(loteRaw);
  const demoraDias = demoraRaw === '' || demoraRaw == null ? 1 : Number(demoraRaw);
  const usarAptas = body.usarAptas === true || body.usarAptas === 'true'
    || salidaCanales == null || Number.isNaN(salidaCanales);
  try {
    const sim = simularOperacion(estudio, {
      salidaCanales: Number.isFinite(salidaCanales) ? salidaCanales : null,
      usarAptas,
      loteCanales: Number.isFinite(loteCanales) ? Math.max(0, loteCanales) : 0,
      demoraDias: Number.isFinite(demoraDias) ? Math.max(1, demoraDias) : 1,
    });
    if (sim.error) {
      res.status(400).json({ error: sim.error });
      return;
    }
    res.json(sim);
  } catch (err) {
    res.status(500).json({ error: err.message || 'No se pudo simular.' });
  }
});

const CADA_MS = 60_000;
setInterval(() => {
  refrescarEstudio().catch((err) => console.warn('No se actualizó el estudio:', err.message));
}, CADA_MS);

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Simulador logístico en http://localhost:${PORT}`);
  refrescarEstudio();
});
