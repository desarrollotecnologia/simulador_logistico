import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { createRequire } from 'module';
import { PDFParse } from 'pdf-parse';
import { createWorker } from 'tesseract.js';
import { RAIZ } from './base.service.js';
import { responder } from './agente.service.js';
import {
  etiquetaExtension,
  extraerEnsenanza,
  guardarDocumento,
  recordar,
  registrarConsulta,
} from './memoria.service.js';

const require = createRequire(import.meta.url);
const XLSX = require('xlsx');

export const PERMITIDOS = new Set(['.csv', '.txt', '.xlsx', '.xls', '.pdf', '.png', '.jpg', '.jpeg', '.webp', '.gif']);
const TOPE_TEXTO = 1_500_000;
const nf = new Intl.NumberFormat('es-CO');

let ocrPromise = null;

function limitar(texto) {
  const limpio = String(texto || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (limpio.length <= TOPE_TEXTO) return { texto: limpio, recorte: false };
  return { texto: limpio.slice(0, TOPE_TEXTO), recorte: true };
}

function decodificar(buffer) {
  let texto = buffer.toString('utf8').replace(/^\uFEFF/, '');
  if (texto.includes('\uFFFD')) texto = buffer.toString('latin1');
  return texto.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function delimitador(texto) {
  const linea = texto.split('\n').find((l) => l.trim()) || '';
  const comas = (linea.match(/,/g) || []).length;
  const puntos = (linea.match(/;/g) || []).length;
  return puntos > comas ? ';' : ',';
}

function parsearCsv(texto, delim) {
  const filas = [];
  let fila = [];
  let celda = '';
  let comillas = false;
  for (let i = 0; i < texto.length; i += 1) {
    const c = texto[i];
    if (comillas) {
      if (c === '"') {
        if (texto[i + 1] === '"') {
          celda += '"';
          i += 1;
        } else {
          comillas = false;
        }
      } else {
        celda += c;
      }
    } else if (c === '"') {
      comillas = true;
    } else if (c === delim) {
      fila.push(celda.trim());
      celda = '';
    } else if (c === '\n') {
      fila.push(celda.trim());
      filas.push(fila);
      fila = [];
      celda = '';
    } else {
      celda += c;
    }
  }
  if (celda.length || fila.length) {
    fila.push(celda.trim());
    filas.push(fila);
  }
  return filas;
}

function textoPlano(buffer, extension) {
  const crudo = decodificar(buffer).trim();
  if (extension === '.txt') return crudo;
  const filas = parsearCsv(crudo, delimitador(crudo));
  return filas
    .map((fila) => fila.join('\t'))
    .filter((linea) => linea.replace(/\t/g, '').trim())
    .join('\n');
}

function textoExcel(buffer) {
  let libro;
  try {
    libro = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  } catch {
    throw new Error('No pude leer ese Excel.');
  }
  const partes = [];
  for (const nombre of libro.SheetNames) {
    const hoja = libro.Sheets[nombre];
    const filas = XLSX.utils.sheet_to_json(hoja, { header: 1, raw: false, defval: '', blankrows: false });
    const lineas = filas
      .map((fila) => fila.map((celda) => String(celda).trim()).join('\t'))
      .filter((linea) => linea.replace(/\t/g, '').trim());
    if (lineas.length) partes.push(`Hoja: ${nombre}\n${lineas.join('\n')}`);
  }
  return partes.join('\n\n');
}

async function textoPdf(buffer) {
  const parser = new PDFParse({ data: Uint8Array.from(buffer) });
  try {
    const resultado = await parser.getText();
    return String(resultado.text || '').replace(/\n*--\s+\d+\s+of\s+\d+\s+--\s*/g, '\n').trim();
  } finally {
    await parser.destroy();
  }
}

async function trabajadorOcr() {
  if (!ocrPromise) {
    ocrPromise = createWorker('spa', 1, {
      cachePath: path.join(RAIZ, 'data', 'tessdata'),
    }).then(async (worker) => {
      await worker.setParameters({
        tessedit_pageseg_mode: '11',
        preserve_interword_spaces: '1',
      });
      return worker;
    }).catch((err) => {
      ocrPromise = null;
      throw err;
    });
  }
  return ocrPromise;
}

async function textoImagen(buffer) {
  const worker = await trabajadorOcr();
  const resultado = await worker.recognize(buffer);
  return resultado?.data?.text || '';
}

async function extraerTexto(buffer, extension) {
  if (extension === '.csv' || extension === '.txt') return textoPlano(buffer, extension);
  if (extension === '.xlsx' || extension === '.xls') return textoExcel(buffer);
  if (extension === '.pdf') return textoPdf(buffer);
  return textoImagen(buffer);
}

export function nombreVisible(original) {
  const base = path.basename(String(original || 'archivo')).normalize('NFC');
  const limpio = base.replace(/[^\p{L}\p{N}._ ()-]+/gu, '_').replace(/_+/g, '_').slice(0, 180);
  return limpio || 'archivo';
}

function vistaPrevia(texto) {
  const lineas = texto.split('\n').map((l) => l.trim()).filter(Boolean);
  let unido = lineas.slice(0, 8).join('\n');
  const recortado = unido.length > 900;
  if (recortado) unido = `${unido.slice(0, 897)}…`;
  return { unido, hayMas: lineas.length > 8 || recortado };
}

function mensajeGuardado(doc, aviso) {
  const tipo = etiquetaExtension(doc.extension);
  const previo = vistaPrevia(doc.texto || '');
  const parrafos = [];
  if (doc.yaEstaba) {
    parrafos.push(`${doc.nombre} ya estaba escrito en la base del agente, con ${nf.format(doc.caracteres)} caracteres leídos.`);
  } else if (!doc.texto) {
    parrafos.push(`Guardé ${doc.nombre} en la base del agente. ${aviso || 'No salió texto legible.'}`);
  } else {
    parrafos.push(`Guardé ${doc.nombre} en la base del agente. Leí ${nf.format(doc.caracteres)} caracteres${doc.recorte ? '. El archivo trae más texto y guardé hasta el tope' : ''}.`);
    parrafos.push(previo.unido);
    if (previo.hayMas) parrafos.push('Arriba está el comienzo. El texto completo quedó escrito en la base.');
  }
  parrafos.push('Cuando una pregunta coincida con ese texto, lo citaré tal como quedó guardado. Sacrificio, plan y despacho siguen saliendo de SIRT.');
  return {
    tipo: 'archivo',
    titulo: doc.yaEstaba ? 'Ese archivo ya estaba en la base' : 'Quedó escrito en la base',
    parrafos,
    cifras: [
      { etiqueta: 'Formato', valor: tipo, tono: 'verde' },
      { etiqueta: 'Caracteres leídos', valor: nf.format(doc.caracteres), tono: 'rojo' },
    ],
    columnas: [],
    filas: [],
    sugerencias: ['¿Qué archivos tienes en memoria?'],
  };
}

export async function procesarCarga({ ruta, nombre, mime, nota }) {
  const extension = path.extname(nombre).toLowerCase();
  if (!PERMITIDOS.has(extension)) {
    await fs.unlink(ruta).catch(() => {});
    throw new Error('Formato no recibido. Usa Excel, CSV, TXT, PDF o una imagen.');
  }
  const buffer = await fs.readFile(ruta);
  if (!buffer.length) {
    await fs.unlink(ruta).catch(() => {});
    throw new Error('El archivo está vacío.');
  }
  const hash = crypto.createHash('sha256').update(buffer).digest('hex');
  let aviso = '';
  let crudo = '';
  try {
    crudo = await extraerTexto(buffer, extension);
  } catch (err) {
    const imagen = !['.csv', '.txt', '.xlsx', '.xls', '.pdf'].includes(extension);
    if (!imagen) {
      await fs.unlink(ruta).catch(() => {});
      throw new Error(err.message && /no pude leer/i.test(err.message) ? err.message : 'No pude leer ese archivo.');
    }
    aviso = 'La imagen quedó guardada, pero no pude leerle el texto.';
  }
  const esTabla = extension === '.csv' || extension === '.txt' || extension === '.xlsx' || extension === '.xls';
  if (esTabla && !String(crudo || '').trim()) {
    await fs.unlink(ruta).catch(() => {});
    throw new Error('Ese archivo no tiene celdas con datos.');
  }
  if (extension === '.pdf' && !String(crudo || '').trim()) {
    aviso = 'El PDF quedó guardado, pero no trae texto seleccionable. Si es una foto escaneada, adjúntala como imagen.';
  }
  const limitado = limitar(crudo);
  const doc = await guardarDocumento({
    id: `d-${Date.now()}`,
    nombre,
    extension,
    mime: mime || '',
    bytes: buffer.length,
    hash,
    ruta,
    texto: limitado.texto,
    caracteres: limitado.texto.length,
    recorte: limitado.recorte,
    creado: new Date().toISOString(),
  });
  if (doc.yaEstaba) await fs.unlink(ruta).catch(() => {});

  const guardado = mensajeGuardado(doc, aviso);
  const ensenanza = nota ? extraerEnsenanza(nota) : null;
  if (ensenanza) {
    const regla = await recordar(ensenanza);
    guardado.parrafos.push(`También dejé esta regla: ${regla.texto}`);
  }
  let respuesta = null;
  if (nota && !ensenanza) {
    respuesta = await responder(nota);
  }
  await registrarConsulta(`Archivo: ${doc.nombre}`, guardado);
  if (respuesta) await registrarConsulta(nota, respuesta);
  return { guardado, respuesta };
}
