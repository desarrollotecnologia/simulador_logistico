import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const ARCHIVO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'desposte.json');

export async function leerDesposte() {
  try {
    const raw = await fs.readFile(ARCHIVO, 'utf8');
    const data = JSON.parse(raw);
    const medias = Number(data?.medias);
    if (!Number.isFinite(medias) || medias < 0) {
      throw new Error('sin medias');
    }
    return {
      medias,
      canales: medias / 2,
      conectada: true,
      motivo: 'Salidas a desposte leídas del archivo local de esa operación.',
    };
  } catch {
    return {
      medias: 0,
      canales: 0,
      conectada: false,
      motivo: 'La base de desposte no está conectada. Esas salidas todavía no restan espacio.',
    };
  }
}
