import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { base } from './base.service.js';

const ARCHIVO_JSON = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'memoria.json');
const TOPE = 80;
const db = base();

const BASE = [
  {
    id: 'frio-minimo',
    texto: 'Una canal permanece como mínimo un día en cava. Lo más pronto que se puede despachar es la noche del día siguiente; el mismo día del sacrificio no sale.',
    temas: ['frio', 'cava', 'despacho', 'almacenamiento', 'canal'],
  },
  {
    id: 'emergencia-sin-plan',
    texto: 'Si una res se sacrifica sin estar en el plan de faena, es un sacrificio de emergencia y no cuenta como cumplimiento de la programación.',
    temas: ['emergencia', 'plan', 'faena', 'programacion', 'sacrificio'],
  },
  {
    id: 'capacidad-cavas',
    texto: 'La capacidad operativa es 1.205 canales (cavas 1, 2, 3, 4, 5, 6A, 6B, 8, 9 y 10). Oreo tiene 200 canales y es solo contingencia. Cava 7 es de tránsito: las canales pueden quedarse un momento mientras se mueven de un lado a otro. Ese inventario se muestra y no se suma a la capacidad operativa ni a Oreo. Un canal de esa tabla equivale a una res en cava.',
    temas: ['capacidad', 'oreo', 'contingencia'],
  },
  {
    id: 'domingo-sin-faena',
    texto: 'Los domingos no se sacrifica y no hay plan de faena; el despacho sí opera. Lo faenado el sábado sale como pronto el domingo en la noche.',
    temas: ['domingo', 'faena', 'plan', 'sacrificio', 'despacho', 'semana'],
  },
];

const GENERICO = new Set(['reses', 'canal', 'canales', 'cava', 'frio', 'dias', 'despacho', 'sacrificio', 'cliente', 'operacion', 'planta', 'almacenamiento', 'medias', 'faena', 'plan', 'emergencia', 'salida', 'salidas', 'promedio', 'archivo', 'archivos', 'documento', 'documentos', 'imagen', 'imagenes']);

let cola = Promise.resolve();

export function normalizar(texto) {
  return String(texto || '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function encolar(tarea) {
  const siguiente = cola.then(tarea, tarea);
  cola = siguiente.then(() => {}, () => {});
  return siguiente;
}

function asegurarBase() {
  const upsert = db.prepare(`
    INSERT INTO reglas (id, texto, temas, fija, creado)
    VALUES (@id, @texto, @temas, 1, @creado)
    ON CONFLICT(id) DO UPDATE SET texto = excluded.texto, temas = excluded.temas, fija = 1
  `);
  for (const regla of BASE) {
    upsert.run({
      id: regla.id,
      texto: regla.texto,
      temas: JSON.stringify(regla.temas),
      creado: '2026-01-01T00:00:00.000Z',
    });
  }
}

function importarJson(raw) {
  const insertarRegla = db.prepare(`
    INSERT OR IGNORE INTO reglas (id, texto, temas, fija, creado)
    VALUES (@id, @texto, @temas, @fija, @creado)
  `);
  const insertarConsulta = db.prepare(`
    INSERT OR IGNORE INTO consultas (id, cuando, pregunta, respuesta)
    VALUES (@id, @cuando, @pregunta, @respuesta)
  `);
  const tx = db.transaction(() => {
    for (const regla of raw.reglas || []) {
      if (!regla?.id || !regla.texto || BASE.some((b) => b.id === regla.id)) continue;
      insertarRegla.run({
        id: String(regla.id),
        texto: String(regla.texto),
        temas: JSON.stringify(Array.isArray(regla.temas) ? regla.temas : []),
        fija: regla.fija ? 1 : 0,
        creado: regla.creado || new Date().toISOString(),
      });
    }
    for (const consulta of raw.consultas || []) {
      if (!consulta?.id || !consulta.pregunta) continue;
      insertarConsulta.run({
        id: String(consulta.id),
        cuando: consulta.cuando || new Date().toISOString(),
        pregunta: String(consulta.pregunta),
        respuesta: JSON.stringify(consulta.respuesta || {}),
      });
    }
  });
  tx();
  recortarConsultas();
}

function recortarConsultas() {
  db.prepare(`
    DELETE FROM consultas
    WHERE id NOT IN (SELECT id FROM consultas ORDER BY cuando DESC LIMIT ?)
  `).run(TOPE);
}

async function preparar() {
  asegurarBase();
  const ya = db.prepare(`SELECT valor FROM meta WHERE clave = 'migracion-json'`).get();
  if (ya) return;
  try {
    const raw = JSON.parse(await fs.readFile(ARCHIVO_JSON, 'utf8'));
    importarJson(raw);
  } catch {
    // No hay archivo previo: la base empieza con las reglas de operación.
  }
  db.prepare(`INSERT INTO meta (clave, valor) VALUES ('migracion-json', '1')`).run();
}

function leerRespuesta(texto) {
  try {
    const data = JSON.parse(texto);
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

export async function obtenerMemoria() {
  const reglas = db.prepare(`SELECT id, texto, fija FROM reglas ORDER BY fija DESC, creado ASC`).all();
  const consultas = db.prepare(`SELECT id, cuando, pregunta, respuesta FROM consultas ORDER BY cuando ASC`).all();
  return {
    reglas: reglas.map((r) => ({ id: r.id, texto: r.texto, fija: !!r.fija })),
    consultas: consultas.map((c) => ({
      id: c.id,
      cuando: c.cuando,
      pregunta: c.pregunta,
      respuesta: leerRespuesta(c.respuesta),
    })),
    documentos: listarDocumentos(),
  };
}

export function reglasRelacionadas(texto) {
  const t = normalizar(texto);
  if (!t) return [];
  const tokens = new Set(t.split(' ').filter((w) => w.length >= 5 && !GENERICO.has(w)));
  const reglas = db.prepare(`SELECT id, texto, temas FROM reglas`).all();
  return reglas.filter((r) => {
    let temas = [];
    try { temas = JSON.parse(r.temas); } catch { temas = []; }
    if (temas.some((tema) => new RegExp(`\\b${tema}\\b`).test(t))) return true;
    const propios = normalizar(r.texto).split(' ').filter((w) => w.length >= 5 && !GENERICO.has(w));
    return propios.some((w) => tokens.has(w));
  });
}

export function documentosRelacionados(texto) {
  const t = normalizar(texto);
  const tokens = [...new Set(t.split(' ').filter((w) => w.length >= 5 && !GENERICO.has(w)))];
  if (!tokens.length) return [];
  const docs = db.prepare(`SELECT nombre, texto FROM documentos WHERE texto != ''`).all();
  const salida = [];
  for (const doc of docs) {
    const nombre = normalizar(doc.nombre);
    const nombreCoincide = tokens.some((w) => nombre.includes(w));
    const lineas = String(doc.texto).split('\n').map((l) => l.trim()).filter(Boolean);
    let coinciden = lineas.filter((linea) => {
      const n = ` ${normalizar(linea)} `;
      return tokens.some((w) => n.includes(` ${w} `));
    }).slice(0, 6);
    if (!coinciden.length && nombreCoincide) coinciden = lineas.slice(0, 6);
    if (coinciden.length) {
      salida.push({ nombre: doc.nombre, lineas: coinciden.map((l) => l.slice(0, 240)) });
    }
  }
  return salida.slice(0, 3);
}

export function documentoReciente(extensiones) {
  if (Array.isArray(extensiones) && extensiones.length) {
    const marcas = extensiones.map(() => '?').join(', ');
    return db.prepare(`
      SELECT id, nombre, extension, texto, caracteres, recorte, creado
      FROM documentos
      WHERE extension IN (${marcas})
      ORDER BY creado DESC
      LIMIT 1
    `).get(...extensiones) || null;
  }
  return db.prepare(`
    SELECT id, nombre, extension, texto, caracteres, recorte, creado
    FROM documentos
    ORDER BY creado DESC
    LIMIT 1
  `).get() || null;
}

export function listarDocumentos() {
  return db.prepare(`
    SELECT id, nombre, extension, bytes, caracteres, recorte, creado,
           substr(replace(texto, char(10), ' '), 1, 180) AS preview
    FROM documentos
    ORDER BY creado DESC
  `).all().map((d) => ({ ...d, recorte: !!d.recorte }));
}

export function etiquetaExtension(extension) {
  if (extension === '.xlsx' || extension === '.xls') return 'Excel';
  if (extension === '.csv') return 'CSV';
  if (extension === '.txt') return 'Texto';
  if (extension === '.pdf') return 'PDF';
  return 'Imagen';
}

export function extraerEnsenanza(original) {
  const t = normalizar(original);
  if (!/^(recuerda|aprende|ten en cuenta|toma en cuenta|anota|guarda|implementa)\b/.test(t)) return null;
  const marca = original.search(/\bque\b/i);
  const frase = (marca >= 0 ? original.slice(marca + 3) : original).trim().replace(/[.]+$/, '');
  if (frase.length < 8) return null;
  return frase.charAt(0).toUpperCase() + frase.slice(1);
}

export function recordar(texto) {
  const frase = String(texto || '').trim();
  return encolar(async () => {
    const reglas = db.prepare(`SELECT id, texto, fija FROM reglas`).all();
    const ya = reglas.find((r) => normalizar(r.texto) === normalizar(frase));
    if (ya) return { id: ya.id, texto: ya.texto, fija: !!ya.fija };
    const regla = {
      id: `r-${Date.now()}`,
      texto: frase,
      temas: '[]',
      fija: 0,
      creado: new Date().toISOString(),
    };
    db.prepare(`INSERT INTO reglas (id, texto, temas, fija, creado) VALUES (@id, @texto, @temas, @fija, @creado)`).run(regla);
    return { id: regla.id, texto: regla.texto, fija: false };
  });
}

export function registrarConsulta(pregunta, respuesta) {
  return encolar(async () => {
    db.prepare(`
      INSERT INTO consultas (id, cuando, pregunta, respuesta)
      VALUES (@id, @cuando, @pregunta, @respuesta)
    `).run({
      id: `c-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      cuando: new Date().toISOString(),
      pregunta,
      respuesta: JSON.stringify({
        tipo: respuesta.tipo || '',
        titulo: respuesta.titulo || '',
        parrafos: respuesta.parrafos || [],
        cifras: respuesta.cifras || [],
        columnas: respuesta.columnas || [],
        filas: (respuesta.filas || []).slice(0, 30),
        nota: respuesta.nota || '',
        recomendacion: respuesta.recomendacion || '',
        sugerencias: respuesta.sugerencias || [],
      }),
    });
    recortarConsultas();
  });
}

export function guardarDocumento(doc) {
  return encolar(async () => {
    const tx = db.transaction(() => {
      const ya = db.prepare(`SELECT * FROM documentos WHERE hash = ?`).get(doc.hash);
      if (ya) return { ...ya, recorte: !!ya.recorte, yaEstaba: true };
      db.prepare(`
        INSERT INTO documentos (id, nombre, extension, mime, bytes, hash, ruta, texto, caracteres, recorte, creado)
        VALUES (@id, @nombre, @extension, @mime, @bytes, @hash, @ruta, @texto, @caracteres, @recorte, @creado)
      `).run({ ...doc, recorte: doc.recorte ? 1 : 0 });
      return { ...doc, yaEstaba: false };
    });
    return tx();
  });
}

await preparar();
