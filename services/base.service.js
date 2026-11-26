import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import Database from 'better-sqlite3';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARCHIVO = path.join(RAIZ, 'data', 'agente.sqlite');

fs.mkdirSync(path.dirname(ARCHIVO), { recursive: true });

const db = new Database(ARCHIVO);
db.pragma('journal_mode = WAL');
db.pragma('busy_timeout = 5000');

db.exec(`
CREATE TABLE IF NOT EXISTS reglas (
  id TEXT PRIMARY KEY,
  texto TEXT NOT NULL,
  temas TEXT NOT NULL DEFAULT '[]',
  fija INTEGER NOT NULL DEFAULT 0,
  creado TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS consultas (
  id TEXT PRIMARY KEY,
  cuando TEXT NOT NULL,
  pregunta TEXT NOT NULL,
  respuesta TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS documentos (
  id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL,
  extension TEXT NOT NULL,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  hash TEXT NOT NULL,
  ruta TEXT NOT NULL,
  texto TEXT NOT NULL,
  caracteres INTEGER NOT NULL,
  recorte INTEGER NOT NULL DEFAULT 0,
  creado TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_documentos_hash ON documentos(hash);
CREATE TABLE IF NOT EXISTS meta (
  clave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);
`);

export { RAIZ };
export function base() {
  return db;
}
