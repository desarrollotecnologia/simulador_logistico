import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { pool } from '../config/db.js';
import { CAVAS_CANAL, claveCava } from './capacidades.js';
import { leerDesposte } from './desposte.service.js';
import { armarEspacio } from './espacio.service.js';
import { hoyBogota, mesLargo, sumarDias } from './fechas.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CACHE = path.join(__dirname, '..', 'data', 'estudio.json');
const ANIO_INICIO = 2025;
let DESDE = `${ANIO_INICIO}-01-01`;
let HASTA = '2027-01-01';
let ANIOS = ['2025', '2026'];

function sincronizarRangoAnios(hoy = hoyBogota()) {
  const anioHoy = Number(String(hoy).slice(0, 4));
  const fin = Number.isFinite(anioHoy) ? anioHoy : ANIO_INICIO;
  DESDE = `${ANIO_INICIO}-01-01`;
  HASTA = `${fin + 1}-01-01`;
  ANIOS = Array.from({ length: Math.max(1, fin - ANIO_INICIO + 1) }, (_, i) => String(ANIO_INICIO + i));
  return { DESDE, HASTA, ANIOS };
}

const estado = {
  listo: false,
  fase: 'Preparando el estudio en vivo',
  error: null,
  actualizado: null,
  actualizando: false,
};

let estudio = null;
let series = new Map();
let refresco = null;

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function numOrNull(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function redondear(n, dec = 2) {
  if (n == null || !Number.isFinite(n)) return null;
  const f = 10 ** dec;
  return Math.round(n * f) / f;
}

export function obtenerEstado() {
  return { ...estado };
}

export function obtenerEstudio() {
  return estudio;
}

export function serieDe(id) {
  return series.get(Number(id)) || null;
}

export function refrescarEstudio() {
  if (refresco) return refresco;
  refresco = construir().finally(() => {
    refresco = null;
  });
  return refresco;
}

async function cargarCache() {
  try {
    const raw = await fs.readFile(CACHE, 'utf8');
    const data = JSON.parse(raw);
    if (!data?.estudio || !data?.series) return false;
    estudio = data.estudio;
    series = new Map(Object.entries(data.series).map(([id, valor]) => [Number(id), valor]));
    estado.listo = true;
    estado.actualizado = data.generadoEn || null;
    estado.error = null;
    estado.fase = 'Estudio en vivo';
    return true;
  } catch {
    return false;
  }
}

async function guardarCache(generadoEn) {
  const seriesObj = {};
  for (const [id, valor] of series) seriesObj[id] = valor;
  await fs.mkdir(path.dirname(CACHE), { recursive: true });
  await fs.writeFile(CACHE, JSON.stringify({ generadoEn, estudio, series: seriesObj }));
}

async function construir() {
  estado.actualizando = true;
  estado.error = null;
  const t0 = Date.now();
  sincronizarRangoAnios();
  try {
    estado.fase = `Leyendo sacrificio y clientes ${ANIOS[0]}-${ANIOS[ANIOS.length - 1]} en SIRT`;
    const [diasPlanta, diasCliente, especies, inventario, plan, horas, programado, desposte] = await Promise.all([
      consultarDiasPlanta(),
      consultarDiasCliente(),
      consultarEspecies(),
      consultarInventario().catch((err) => {
        console.warn('Inventario de cava no disponible:', err.message);
        return { cavas: [], porCavaDia: [], clientes: [] };
      }),
      consultarPlan().catch((err) => {
        console.warn('Plan de faena no disponible:', err.message);
        return null;
      }),
      consultarHoras().catch((err) => {
        console.warn('Horas de sacrificio no disponibles:', err.message);
        return [];
      }),
      consultarProgramado().catch((err) => {
        console.warn('Despacho programado no disponible:', err.message);
        return { porDia: [], porCliente: [] };
      }),
      leerDesposte(),
    ]);

    estado.fase = 'Calculando almacenamiento y despacho';
    const frio = await consultarFrio();

    estado.fase = 'Armando el estudio';
    const armado = armar({ diasPlanta, diasCliente, especies, inventario, plan, frio, horas, programado, desposte });
    estudio = armado.estudio;
    series = armado.series;
    estado.listo = true;
    estado.actualizado = new Date().toISOString();
    estado.fase = 'Estudio en vivo';
    estado.error = null;
    await guardarCache(estado.actualizado).catch((err) => {
      console.warn('No se guardó la copia local del estudio:', err.message);
    });
    console.log(`Estudio en vivo listo en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  } catch (err) {
    console.error('Error al armar el estudio:', err);
    estado.error = err.message || 'No se pudo consultar SIRT';
    estado.fase = estudio ? 'Se muestra el último estudio guardado' : 'No se pudo leer SIRT';
    if (!estudio) estado.listo = false;
  } finally {
    estado.actualizando = false;
  }
}

async function consultarDiasPlanta() {
  const res = await pool.query(`
    SELECT to_char(fecha_insensibilizacion::date, 'YYYY-MM-DD') AS dia,
           COUNT(*)::int AS reses,
           COUNT(*) FILTER (WHERE con_plan_faena = 'N')::int AS emergencias,
           COALESCE(SUM(peso_animal_pie), 0)::bigint AS kg_pie,
           COALESCE(SUM(COALESCE(peso_media_canal_1, 0) + COALESCE(peso_media_canal_2, 0)), 0)::bigint AS kg_canal
    FROM trazabilidad_proceso.producto
    WHERE fecha_insensibilizacion >= TIMESTAMP '${DESDE}'
      AND fecha_insensibilizacion < TIMESTAMP '${HASTA}'
    GROUP BY fecha_insensibilizacion::date
    ORDER BY 1
  `);
  return res.rows.map((r) => ({
    dia: r.dia,
    reses: num(r.reses),
    emergencias: num(r.emergencias),
    kgPie: num(r.kg_pie),
    kgCanal: num(r.kg_canal),
  }));
}

async function consultarDiasCliente() {
  const res = await pool.query(`
    SELECT pe.id_empresa::int AS id,
           TRIM(e.nombre) AS nombre,
           e.nit,
           to_char(p.fecha_insensibilizacion::date, 'YYYY-MM-DD') AS dia,
           COUNT(*)::int AS reses,
           COALESCE(SUM(p.peso_animal_pie), 0)::bigint AS kg_pie,
           COALESCE(SUM(COALESCE(p.peso_media_canal_1, 0) + COALESCE(p.peso_media_canal_2, 0)), 0)::bigint AS kg_canal
    FROM trazabilidad_proceso.producto p
    JOIN trazabilidad_proceso.producto_empresa pe
      ON pe.id_producto = p.id AND pe.activo = true
    JOIN organizaciones.empresa e ON e.id = pe.id_empresa
    WHERE p.fecha_insensibilizacion >= TIMESTAMP '${DESDE}'
      AND p.fecha_insensibilizacion < TIMESTAMP '${HASTA}'
    GROUP BY pe.id_empresa, TRIM(e.nombre), e.nit, p.fecha_insensibilizacion::date
  `);
  return res.rows.map((r) => ({
    id: num(r.id),
    nombre: r.nombre || 'Sin nombre',
    nit: r.nit || '',
    dia: r.dia,
    reses: num(r.reses),
    kgPie: num(r.kg_pie),
    kgCanal: num(r.kg_canal),
  }));
}

async function consultarHoras() {
  const res = await pool.query(`
    SELECT to_char(fecha_insensibilizacion::date, 'YYYY') AS anio,
           EXTRACT(HOUR FROM fecha_insensibilizacion AT TIME ZONE 'America/Bogota')::int AS hora,
           COUNT(*)::int AS reses
    FROM trazabilidad_proceso.producto
    WHERE fecha_insensibilizacion >= TIMESTAMP '${DESDE}'
      AND fecha_insensibilizacion < TIMESTAMP '${HASTA}'
    GROUP BY 1, 2
    ORDER BY 1, 2
  `);
  return res.rows.map((r) => ({ anio: String(r.anio), hora: num(r.hora), reses: num(r.reses) }));
}

async function consultarEspecies() {
  const res = await pool.query(`
    SELECT to_char(fecha_insensibilizacion::date, 'YYYY') AS anio,
           COALESCE(NULLIF(TRIM(especie), ''), 'Sin especie') AS especie,
           COUNT(*)::int AS reses,
           COALESCE(SUM(peso_animal_pie), 0)::bigint AS kg_pie
    FROM trazabilidad_proceso.producto
    WHERE fecha_insensibilizacion >= TIMESTAMP '${DESDE}'
      AND fecha_insensibilizacion < TIMESTAMP '${HASTA}'
    GROUP BY 1, 2
    ORDER BY anio, reses DESC
  `);
  return res.rows.map((r) => ({
    anio: String(r.anio),
    especie: r.especie,
    reses: num(r.reses),
    kgPie: num(r.kg_pie),
  }));
}

async function consultarInventario() {
  const client = await pool.connect();
  try {
    await client.query("SET statement_timeout = '60s'");
    const cavas = await client.query(`
      SELECT c.nombre AS cava,
             COUNT(*) FILTER (WHERE pp.id_tipo_parte_producto = 4)::int AS mc1,
             COUNT(*) FILTER (WHERE pp.id_tipo_parte_producto = 5)::int AS mc2,
             COUNT(*)::int AS medias
      FROM trazabilidad_proceso.parte_producto_cava_riel ppcr
      JOIN trazabilidad_proceso.parte_producto pp
        ON pp.id = ppcr.id_parte_producto
       AND pp.id_producto::text = ppcr.id_producto::text
       AND pp.id_tipo_parte_producto IN (4, 5)
      JOIN trazabilidad_proceso.cava c ON c.id = ppcr.id_cava
      WHERE ppcr.fecha_salida IS NULL
      GROUP BY c.id, c.nombre, c.orden
      ORDER BY c.orden NULLS LAST, c.nombre
    `);
    const porDia = await client.query(`
      SELECT c.nombre AS cava,
             to_char(p.fecha_insensibilizacion::date, 'YYYY-MM-DD') AS dia,
             COUNT(*)::int AS medias
      FROM trazabilidad_proceso.parte_producto_cava_riel ppcr
      JOIN trazabilidad_proceso.parte_producto pp
        ON pp.id = ppcr.id_parte_producto
       AND pp.id_producto::text = ppcr.id_producto::text
       AND pp.id_tipo_parte_producto IN (4, 5)
      JOIN trazabilidad_proceso.producto p ON p.id = pp.id_producto
      JOIN trazabilidad_proceso.cava c ON c.id = ppcr.id_cava
      WHERE ppcr.fecha_salida IS NULL
      GROUP BY c.nombre, p.fecha_insensibilizacion::date
    `);
    const clientes = await client.query(`
      SELECT pe.id_empresa::int AS id,
             TRIM(e.nombre) AS nombre,
             to_char(p.fecha_insensibilizacion::date, 'YYYY-MM-DD') AS dia,
             COUNT(*)::int AS medias
      FROM trazabilidad_proceso.parte_producto_cava_riel ppcr
      JOIN trazabilidad_proceso.parte_producto pp
        ON pp.id = ppcr.id_parte_producto
       AND pp.id_producto::text = ppcr.id_producto::text
       AND pp.id_tipo_parte_producto IN (4, 5)
      JOIN trazabilidad_proceso.producto p ON p.id = pp.id_producto
      JOIN trazabilidad_proceso.producto_empresa pe
        ON pe.id_producto = pp.id_producto AND pe.activo = true
      JOIN organizaciones.empresa e ON e.id = pe.id_empresa
      WHERE ppcr.fecha_salida IS NULL
      GROUP BY pe.id_empresa, TRIM(e.nombre), p.fecha_insensibilizacion::date
      ORDER BY 2, 3
    `);
    return {
      cavas: cavas.rows.map((r) => ({
        cava: r.cava,
        mc1: num(r.mc1),
        mc2: num(r.mc2),
        medias: num(r.medias),
      })),
      porCavaDia: porDia.rows.map((r) => ({
        cava: r.cava,
        dia: r.dia,
        medias: num(r.medias),
      })),
      clientesPorDia: clientes.rows.map((r) => ({
        id: num(r.id),
        nombre: r.nombre || 'Sin nombre',
        dia: r.dia,
        medias: num(r.medias),
      })),
    };
  } finally {
    client.release();
  }
}

async function consultarProgramado() {
  const client = await pool.connect();
  try {
    await client.query("SET statement_timeout = '60s'");
    const porDia = await client.query(`
      SELECT to_char(ppel.fecha_programacion_despacho::date, 'YYYY-MM-DD') AS dia,
             COUNT(DISTINCT (pp.id_producto, pp.id))::int AS medias
      FROM trazabilidad_proceso.parte_producto_cava_riel ppcr
      JOIN trazabilidad_proceso.parte_producto pp
        ON pp.id = ppcr.id_parte_producto
       AND pp.id_producto::text = ppcr.id_producto::text
       AND pp.id_tipo_parte_producto IN (4, 5)
      JOIN trazabilidad_proceso.parte_producto_empresa ppe
        ON ppe.id_parte_producto = pp.id
       AND ppe.id_producto::text = pp.id_producto::text
      JOIN trazabilidad_proceso.parte_producto_empresa_local ppel
        ON ppel.id_parte_producto_empresa = ppe.id
      LEFT JOIN organizaciones.sucursal s ON s.id = ppel.id_local
      LEFT JOIN trazabilidad_proceso.destino de ON de.id = s.id_destino
      WHERE ppcr.fecha_salida IS NULL
        AND ppel.fecha_programacion_despacho IS NOT NULL
        AND ppel.fecha_programacion_despacho::date >= (NOW() AT TIME ZONE 'America/Bogota')::date
        AND ppel.fecha_programacion_despacho::date < (NOW() AT TIME ZONE 'America/Bogota')::date + 8
        AND UPPER(COALESCE(TRIM(de.nombre), '')) NOT IN ('CAVA', 'PLANTA')
        AND UPPER(COALESCE(TRIM(s.nombre), '')) <> 'COLBEEF'
      GROUP BY 1
      ORDER BY 1
    `);
    const porCliente = await client.query(`
      SELECT TRIM(e.nombre) AS nombre,
             COUNT(DISTINCT (pp.id_producto, pp.id))::int AS medias
      FROM trazabilidad_proceso.parte_producto_cava_riel ppcr
      JOIN trazabilidad_proceso.parte_producto pp
        ON pp.id = ppcr.id_parte_producto
       AND pp.id_producto::text = ppcr.id_producto::text
       AND pp.id_tipo_parte_producto IN (4, 5)
      JOIN trazabilidad_proceso.parte_producto_empresa ppe
        ON ppe.id_parte_producto = pp.id
       AND ppe.id_producto::text = pp.id_producto::text
      JOIN trazabilidad_proceso.parte_producto_empresa_local ppel
        ON ppel.id_parte_producto_empresa = ppe.id
      JOIN trazabilidad_proceso.producto_empresa pe
        ON pe.id_producto = pp.id_producto AND pe.activo = true
      JOIN organizaciones.empresa e ON e.id = pe.id_empresa
      LEFT JOIN organizaciones.sucursal s ON s.id = ppel.id_local
      LEFT JOIN trazabilidad_proceso.destino de ON de.id = s.id_destino
      WHERE ppcr.fecha_salida IS NULL
        AND ppel.fecha_programacion_despacho::date = (NOW() AT TIME ZONE 'America/Bogota')::date
        AND UPPER(COALESCE(TRIM(de.nombre), '')) NOT IN ('CAVA', 'PLANTA')
        AND UPPER(COALESCE(TRIM(s.nombre), '')) <> 'COLBEEF'
      GROUP BY TRIM(e.nombre)
      ORDER BY medias DESC
    `);
    return {
      porDia: porDia.rows.map((r) => ({ dia: r.dia, medias: num(r.medias) })),
      porCliente: porCliente.rows.map((r) => ({ nombre: r.nombre, medias: num(r.medias) })),
    };
  } finally {
    client.release();
  }
}

function usoCava(clave) {
  return CAVAS_CANAL.find((c) => c.nombre === clave)?.uso || 'otra';
}

function diasEntre(desde, hasta) {
  if (!desde || !hasta) return null;
  const [y1, m1, d1] = String(desde).split('-').map(Number);
  const [y2, m2, d2] = String(hasta).split('-').map(Number);
  if (![y1, m1, d1, y2, m2, d2].every(Number.isFinite)) return null;
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

function clientesInventario(fuente, hoy, ayer) {
  const mapa = new Map();
  const filas = fuente.clientesPorDia?.length
    ? fuente.clientesPorDia
    : (fuente.clientes || []).map((c) => ({
      id: c.id,
      nombre: c.nombre,
      dia: c.desde || hoy,
      medias: c.medias,
      mediasAptas: c.mediasAptas,
      mediasFrescas: c.mediasFrescas,
    }));
  for (const row of filas) {
    const clave = row.id != null ? `id:${row.id}` : `n:${row.nombre}`;
    let prev = mapa.get(clave);
    if (!prev) {
      prev = {
        id: row.id,
        nombre: row.nombre || 'Sin nombre',
        medias: 0,
        mediasAptas: 0,
        mediasFrescas: 0,
        desde: row.dia || null,
      };
      mapa.set(clave, prev);
    }
    const medias = Number(row.medias) || 0;
    prev.medias += medias;
    if (row.mediasAptas != null || row.mediasFrescas != null) {
      prev.mediasAptas += Number(row.mediasAptas) || 0;
      prev.mediasFrescas += Number(row.mediasFrescas) || 0;
    } else if (row.dia) {
      if (row.dia <= ayer) prev.mediasAptas += medias;
      else if (row.dia === hoy) prev.mediasFrescas += medias;
      else if (row.dia > hoy) prev.mediasFrescas += medias;
      else prev.mediasAptas += medias;
    } else {
      prev.mediasAptas += medias;
    }
    if (row.dia && (!prev.desde || row.dia < prev.desde)) prev.desde = row.dia;
  }
  return [...mapa.values()]
    .map((c) => {
      const diasEnCava = diasEntre(c.desde, hoy);
      return {
        ...c,
        canales: c.medias / 2,
        canalesAptas: c.mediasAptas / 2,
        canalesFrescas: c.mediasFrescas / 2,
        diasEnCava,
        puedeDespachar: c.mediasAptas > 0,
        noPuedeDespachar: c.mediasFrescas > 0 && c.mediasAptas === 0,
      };
    })
    .sort((a, b) => b.medias - a.medias);
}

function armarInventario(inventario, dias, hoy) {
  const fuente = Array.isArray(inventario)
    ? { cavas: [], porCavaDia: [], clientes: inventario }
    : (inventario || { cavas: [], porCavaDia: [], clientes: [] });
  const ayer = sumarDias(hoy, -1);
  const manana = sumarDias(hoy, 1);
  const porClave = new Map();
  const sala = (nombre) => {
    const clave = claveCava(nombre) || nombre || 'Sin cava';
    let prev = porClave.get(clave);
    if (!prev) {
      prev = { clave, nombre: nombre || clave, medias: 0, mc1: 0, mc2: 0, puedenSalir: 0, seQuedan: 0 };
      porClave.set(clave, prev);
    }
    return prev;
  };
  for (const row of fuente.cavas || []) {
    const item = sala(row.cava);
    item.nombre = row.cava || item.nombre;
    item.medias += row.medias;
    item.mc1 += row.mc1;
    item.mc2 += row.mc2;
  }
  for (const row of fuente.porCavaDia || []) {
    const item = sala(row.cava);
    if (row.dia <= ayer) item.puedenSalir += row.medias;
    else item.seQuedan += row.medias;
  }
  const salas = [...porClave.values()];
  const suma = (uso, campo = 'medias') => salas
    .filter((s) => usoCava(s.clave) === uso)
    .reduce((s, c) => s + c[campo], 0);
  const total = salas.reduce((s, c) => s + c.medias, 0);
  const seQuedan = salas.reduce((s, c) => s + c.seQuedan, 0);
  const puedenSalir = salas.reduce((s, c) => s + c.puedenSalir, 0);
  const clientes = clientesInventario(fuente, hoy, ayer);
  const mediasAptasClientes = clientes.reduce((s, c) => s + c.mediasAptas, 0);
  const mediasFrescasClientes = clientes.reduce((s, c) => s + c.mediasFrescas, 0);
  const diaHoy = (dias || []).find((d) => d.dia === hoy);
  const diaManana = (dias || []).find((d) => d.dia === manana);
  const sacrificadasHoy = diaHoy?.reses || 0;
  const emergenciasHoy = diaHoy?.emergencias || 0;
  const programadasHoy = diaHoy?.programadas || 0;
  const faltanPlanHoy = Math.max(0, programadasHoy - Math.max(0, sacrificadasHoy - emergenciasHoy));
  const seQuedanCanales = seQuedan / 2;
  const amanecenCanales = Math.max(seQuedanCanales, sacrificadasHoy);
  const planManana = diaManana?.programadas || 0;
  return {
    medias: total,
    canales: total / 2,
    operativasMedias: suma('operativa'),
    operativasCanales: suma('operativa') / 2,
    contingenciaMedias: suma('contingencia'),
    contingenciaCanales: suma('contingencia') / 2,
    movimientoMedias: suma('excluida'),
    movimientoCanales: suma('excluida') / 2,
    otrasMedias: suma('otra'),
    puedenSalirMedias: puedenSalir,
    puedenSalirCanales: puedenSalir / 2,
    puedenSalirOperativas: suma('operativa', 'puedenSalir'),
    puedenSalirMovimiento: suma('excluida', 'puedenSalir'),
    seQuedanMedias: seQuedan,
    seQuedanCanales,
    mediasAptas: mediasAptasClientes || puedenSalir,
    canalesAptas: (mediasAptasClientes || puedenSalir) / 2,
    mediasFrescas: mediasFrescasClientes || seQuedan,
    canalesFrescas: (mediasFrescasClientes || seQuedan) / 2,
    salas,
    clientes,
    manana: {
      hoy,
      ayer,
      fecha: manana,
      nocheSiguiente: sumarDias(manana, 1),
      puedenSalirMedias: puedenSalir,
      puedenSalirCanales: puedenSalir / 2,
      seQuedanMedias: seQuedan,
      seQuedanCanales,
      sacrificadasHoy,
      programadasHoy,
      faltanPlanHoy,
      amanecenCanales,
      planManana,
      planMananaCerrado: planManana > 0,
    },
  };
}

async function consultarPlan() {
  const client = await pool.connect();
  try {
    await client.query("SET statement_timeout = '45s'");
    const res = await client.query(`
      SELECT to_char(pf.fecha_plan, 'YYYY-MM-DD') AS dia,
             COUNT(DISTINCT pfp.id_producto)::int AS programadas
      FROM trazabilidad_proceso.plan_faena pf
      JOIN trazabilidad_proceso.plan_faena_producto pfp
        ON pfp.id_plan_faena = pf.id
       AND pfp.fecha_fin_vigencia IS NOT NULL
      WHERE pf.fecha_plan >= DATE '${DESDE}'
        AND pf.fecha_plan < DATE '${HASTA}'
      GROUP BY pf.fecha_plan
    `);
    return res.rows.map((r) => ({ dia: r.dia, programadas: num(r.programadas) }));
  } finally {
    client.release();
  }
}

const FRIO_CTE = `
  WITH sac AS (
    SELECT p.id,
           pe.id_empresa,
           p.fecha_insensibilizacion::date AS dia
    FROM trazabilidad_proceso.producto p
    JOIN trazabilidad_proceso.producto_empresa pe
      ON pe.id_producto = p.id AND pe.activo = true
    WHERE p.fecha_insensibilizacion >= TIMESTAMP '${DESDE}'
      AND p.fecha_insensibilizacion < TIMESTAMP '${HASTA}'
  ),
  frio AS MATERIALIZED (
    SELECT sac.id_empresa,
           sac.dia,
           MIN(c.fecha_ingreso) AS ingreso,
           MAX(c.fecha_salida) AS salida,
           CASE
             WHEN MIN(c.fecha_ingreso) IS NOT NULL AND MAX(c.fecha_salida) IS NOT NULL
             THEN EXTRACT(EPOCH FROM (MAX(c.fecha_salida) - MIN(c.fecha_ingreso))) / 86400.0
             ELSE NULL
           END AS dias
    FROM sac
    JOIN trazabilidad_proceso.parte_producto pp
      ON pp.id_producto = sac.id
     AND pp.id_tipo_parte_producto IN (4, 5)
    LEFT JOIN trazabilidad_proceso.parte_producto_cava_riel c
      ON c.id_producto = pp.id_producto
     AND c.id_parte_producto = pp.id
    GROUP BY sac.id_empresa, sac.dia, pp.id_producto, pp.id
  )
`;

async function consultarFrio() {
  const res = await pool.query(`
    ${FRIO_CTE}
    SELECT json_build_object(
      'planta', (
        SELECT json_build_object(
          'medias', COUNT(*)::int,
          'despachadas', COUNT(*) FILTER (WHERE salida IS NOT NULL)::int,
          'en_cava', COUNT(*) FILTER (WHERE ingreso IS NOT NULL AND salida IS NULL)::int,
          'sin_cava', COUNT(*) FILTER (WHERE ingreso IS NULL)::int,
          'dias', ROUND(AVG(dias)::numeric, 2)
        ) FROM frio
      ),
      'perfil', (
        SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json) FROM (
          SELECT id_empresa::int AS id,
                 COUNT(*)::int AS medias,
                 COUNT(*) FILTER (WHERE salida IS NOT NULL)::int AS despachadas,
                 COUNT(*) FILTER (WHERE ingreso IS NOT NULL AND salida IS NULL)::int AS en_cava,
                 COUNT(*) FILTER (WHERE ingreso IS NULL)::int AS sin_cava,
                 ROUND(AVG(dias)::numeric, 2) AS dias,
                 COUNT(*) FILTER (WHERE dias IS NOT NULL AND dias < 1)::int AS d0,
                 COUNT(*) FILTER (WHERE dias >= 1 AND dias < 2)::int AS d1,
                 COUNT(*) FILTER (WHERE dias >= 2 AND dias < 3)::int AS d2,
                 COUNT(*) FILTER (WHERE dias >= 3 AND dias < 4)::int AS d3,
                 COUNT(*) FILTER (WHERE dias >= 4 AND dias < 5)::int AS d4,
                 COUNT(*) FILTER (WHERE dias >= 5)::int AS d5,
                 COUNT(*) FILTER (WHERE salida IS NOT NULL AND EXTRACT(DOW FROM salida) = 0)::int AS dow0,
                 COUNT(*) FILTER (WHERE salida IS NOT NULL AND EXTRACT(DOW FROM salida) = 1)::int AS dow1,
                 COUNT(*) FILTER (WHERE salida IS NOT NULL AND EXTRACT(DOW FROM salida) = 2)::int AS dow2,
                 COUNT(*) FILTER (WHERE salida IS NOT NULL AND EXTRACT(DOW FROM salida) = 3)::int AS dow3,
                 COUNT(*) FILTER (WHERE salida IS NOT NULL AND EXTRACT(DOW FROM salida) = 4)::int AS dow4,
                 COUNT(*) FILTER (WHERE salida IS NOT NULL AND EXTRACT(DOW FROM salida) = 5)::int AS dow5,
                 COUNT(*) FILTER (WHERE salida IS NOT NULL AND EXTRACT(DOW FROM salida) = 6)::int AS dow6
          FROM frio
          GROUP BY id_empresa
        ) t
      ),
      'porMes', (
        SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json) FROM (
          SELECT id_empresa::int AS id,
                 to_char(date_trunc('month', dia), 'YYYY-MM-DD') AS mes,
                 COUNT(*)::int AS medias,
                 COUNT(*) FILTER (WHERE salida IS NOT NULL)::int AS despachadas,
                 COUNT(*) FILTER (WHERE ingreso IS NOT NULL AND salida IS NULL)::int AS en_cava,
                 ROUND(AVG(dias)::numeric, 2) AS dias
          FROM frio
          GROUP BY 1, 2
        ) t
      ),
      'porDia', (
        SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json) FROM (
          SELECT id_empresa::int AS id,
                 to_char(dia, 'YYYY-MM-DD') AS dia,
                 COUNT(*)::int AS medias,
                 COUNT(*) FILTER (WHERE salida IS NOT NULL)::int AS ya_despachadas,
                 COUNT(*) FILTER (WHERE ingreso IS NOT NULL AND salida IS NULL)::int AS en_cava,
                 ROUND(AVG(dias)::numeric, 2) AS dias
          FROM frio
          GROUP BY 1, 2
        ) t
      ),
      'salidas', (
        SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json) FROM (
          SELECT to_char(salida::date, 'YYYY-MM-DD') AS dia,
                 COUNT(*)::int AS medias
          FROM frio
          WHERE salida IS NOT NULL
          GROUP BY 1
        ) t
      )
    ) AS data
  `);
  const data = res.rows[0].data;
  return {
    planta: data.planta,
    perfil: data.perfil,
    porMes: data.porMes,
    porDia: data.porDia,
    salidas: data.salidas,
  };
}

function histDe(row) {
  return {
    d0: num(row.d0),
    d1: num(row.d1),
    d2: num(row.d2),
    d3: num(row.d3),
    d4: num(row.d4),
    d5: num(row.d5),
  };
}

function semanaDe(row) {
  return [0, 1, 2, 3, 4, 5, 6].map((i) => num(row[`dow${i}`]));
}

function armar({ diasPlanta, diasCliente, especies, inventario, plan, frio, horas, programado, desposte }) {
  const planPorDia = new Map((plan || []).map((p) => [p.dia, p.programadas]));
  const salidasPorDia = new Map(frio.salidas.map((r) => [r.dia, num(r.medias)]));

  const clientesMap = new Map();
  const seriesLocal = new Map();

  for (const row of diasCliente) {
    let cliente = clientesMap.get(row.id);
    if (!cliente) {
      cliente = {
        id: row.id,
        nombre: row.nombre,
        nit: row.nit,
        reses: 0,
        kgPie: 0,
        kgCanal: 0,
        primera: row.dia,
        ultima: row.dia,
        diasActivos: 0,
        mesesMap: new Map(),
      };
      clientesMap.set(row.id, cliente);
      seriesLocal.set(row.id, {});
    }
    cliente.reses += row.reses;
    cliente.kgPie += row.kgPie;
    cliente.kgCanal += row.kgCanal;
    cliente.diasActivos += 1;
    if (row.dia < cliente.primera) cliente.primera = row.dia;
    if (row.dia > cliente.ultima) cliente.ultima = row.dia;
    const mes = `${row.dia.slice(0, 7)}-01`;
    const bloque = cliente.mesesMap.get(mes) || { mes, reses: 0, kgPie: 0, kgCanal: 0, medias: 0, despachadas: 0, enCava: 0, diasPromedio: null, _diasPeso: 0, _diasSuma: 0 };
    bloque.reses += row.reses;
    bloque.kgPie += row.kgPie;
    bloque.kgCanal += row.kgCanal;
    cliente.mesesMap.set(mes, bloque);
    seriesLocal.get(row.id)[row.dia] = {
      reses: row.reses,
      kgPie: row.kgPie,
      kgCanal: row.kgCanal,
      medias: 0,
      yaDespachadas: 0,
      enCava: 0,
      dias: null,
    };
  }

  const perfilPorId = new Map(frio.perfil.map((r) => [num(r.id), r]));
  for (const row of frio.porMes) {
    const cliente = clientesMap.get(num(row.id));
    if (!cliente) continue;
    const bloque = cliente.mesesMap.get(row.mes) || { mes: row.mes, reses: 0, kgPie: 0, kgCanal: 0, medias: 0, despachadas: 0, enCava: 0, diasPromedio: null, _diasPeso: 0, _diasSuma: 0 };
    bloque.medias += num(row.medias);
    bloque.despachadas += num(row.despachadas);
    bloque.enCava += num(row.en_cava);
    bloque.diasPromedio = numOrNull(row.dias);
    cliente.mesesMap.set(row.mes, bloque);
  }

  for (const row of frio.porDia) {
    const id = num(row.id);
    const serie = seriesLocal.get(id);
    if (!serie) continue;
    const actual = serie[row.dia] || { reses: 0, kgPie: 0, kgCanal: 0, medias: 0, yaDespachadas: 0, enCava: 0, dias: null };
    actual.medias = num(row.medias);
    actual.yaDespachadas = num(row.ya_despachadas);
    actual.enCava = num(row.en_cava);
    actual.dias = numOrNull(row.dias);
    serie[row.dia] = actual;
  }

  const clientes = [...clientesMap.values()].map((cliente) => {
    const perfil = perfilPorId.get(cliente.id);
    const meses = [...cliente.mesesMap.values()]
      .map((m) => ({
        mes: m.mes,
        etiqueta: mesLargo(m.mes),
        reses: m.reses,
        kgPie: m.kgPie,
        kgCanal: m.kgCanal,
        medias: m.medias,
        despachadas: m.despachadas,
        enCava: m.enCava,
        diasPromedio: m.diasPromedio,
      }))
      .sort((a, b) => a.mes.localeCompare(b.mes));
    return {
      id: cliente.id,
      nombre: cliente.nombre,
      nit: cliente.nit,
      reses: cliente.reses,
      kgPie: cliente.kgPie,
      kgCanal: cliente.kgCanal,
      primera: cliente.primera,
      ultima: cliente.ultima,
      diasActivos: cliente.diasActivos,
      promedioDia: cliente.diasActivos ? Math.round(cliente.reses / cliente.diasActivos) : 0,
      medias: perfil ? num(perfil.medias) : 0,
      despachadas: perfil ? num(perfil.despachadas) : 0,
      enCava: perfil ? num(perfil.en_cava) : 0,
      sinCava: perfil ? num(perfil.sin_cava) : 0,
      diasPromedio: perfil ? numOrNull(perfil.dias) : null,
      histograma: perfil ? histDe(perfil) : { d0: 0, d1: 0, d2: 0, d3: 0, d4: 0, d5: 0 },
      semana: perfil ? semanaDe(perfil) : [0, 0, 0, 0, 0, 0, 0],
      meses,
    };
  }).sort((a, b) => b.reses - a.reses);

  const diasMap = new Map();
  for (const d of diasPlanta) {
    diasMap.set(d.dia, {
      dia: d.dia,
      reses: d.reses,
      emergencias: d.emergencias || 0,
      kgPie: d.kgPie,
      kgCanal: d.kgCanal,
      programadas: planPorDia.get(d.dia) || 0,
      salidas: salidasPorDia.get(d.dia) || 0,
    });
  }
  for (const [dia, programadas] of planPorDia) {
    if (!diasMap.has(dia)) {
      diasMap.set(dia, { dia, reses: 0, emergencias: 0, kgPie: 0, kgCanal: 0, programadas, salidas: salidasPorDia.get(dia) || 0 });
    }
  }
  for (const [dia, salidas] of salidasPorDia) {
    if (!diasMap.has(dia)) {
      diasMap.set(dia, { dia, reses: 0, emergencias: 0, kgPie: 0, kgCanal: 0, programadas: planPorDia.get(dia) || 0, salidas });
    }
  }
  const dias = [...diasMap.values()].sort((a, b) => a.dia.localeCompare(b.dia));

  const mesesMap = new Map();
  for (const d of dias) {
    const mes = `${d.dia.slice(0, 7)}-01`;
    const anioMes = mes.slice(0, 4);
    if (Number(anioMes) < ANIO_INICIO) continue;
    const bloque = mesesMap.get(mes) || {
      mes,
      etiqueta: mesLargo(mes),
      reses: 0,
      kgPie: 0,
      kgCanal: 0,
      programadas: 0,
      salidas: 0,
    };
    bloque.reses += d.reses;
    bloque.kgPie += d.kgPie;
    bloque.kgCanal += d.kgCanal;
    bloque.programadas += d.programadas || 0;
    bloque.salidas += d.salidas || 0;
    mesesMap.set(mes, bloque);
  }

  for (const row of frio.porMes) {
    const bloque = mesesMap.get(row.mes);
    if (!bloque) continue;
    bloque.medias = (bloque.medias || 0) + num(row.medias);
    bloque.despachadas = (bloque.despachadas || 0) + num(row.despachadas);
    bloque.enCava = (bloque.enCava || 0) + num(row.en_cava);
  }

  const meses = [...mesesMap.values()].sort((a, b) => a.mes.localeCompare(b.mes)).map((m) => {
    const conDias = clientes.flatMap((c) => c.meses.filter((cm) => cm.mes === m.mes && cm.diasPromedio != null && cm.despachadas > 0));
    const peso = conDias.reduce((s, cm) => s + cm.despachadas, 0);
    const suma = conDias.reduce((s, cm) => s + cm.diasPromedio * cm.despachadas, 0);
    return {
      ...m,
      medias: m.medias || 0,
      despachadas: m.despachadas || 0,
      enCava: m.enCava || 0,
      diasPromedio: peso ? redondear(suma / peso) : null,
    };
  });

  const hoy = hoyBogota();
  sincronizarRangoAnios(hoy);
  const aniosDatos = [...new Set(dias.map((d) => String(d.dia).slice(0, 4)).filter(Boolean))];
  const listaAnios = [...new Set([...ANIOS, ...aniosDatos])]
    .filter((a) => Number(a) >= ANIO_INICIO && Number(a) <= Number(hoy.slice(0, 4)))
    .sort();
  const anioVigente = hoy.slice(0, 4);
  const anioDefault = listaAnios.includes(anioVigente) ? anioVigente : listaAnios[listaAnios.length - 1];
  const inventarioReal = armarInventario(inventario, dias, hoy);
  const espacio = armarEspacio({ inventario: inventarioReal, programado, desposte, dias, hoy });

  const anios = {};
  for (const anio of listaAnios) {
    anios[anio] = resumenOperacionAnio({
      anio,
      dias,
      meses,
      especies,
      horas: horas || [],
      clientes,
      planDisponible: Array.isArray(plan),
    });
  }
  const vigente = anios[anioDefault] || Object.values(anios)[0];

  return {
    series: seriesLocal,
    estudio: {
      generadoEn: new Date().toISOString(),
      hoy,
      aniosDisponibles: listaAnios,
      anioDefault,
      periodo: {
        desde: dias[0]?.dia || DESDE,
        hasta: dias[dias.length - 1]?.dia || hoy,
      },
      planDisponible: Array.isArray(plan),
      sinPropietario: vigente.sinPropietario,
      // Planta por defecto = año vigente; Operación/Clientes filtran con anios[].
      planta: vigente.planta,
      inventario: inventarioReal,
      espacio,
      meses,
      dias,
      horas: horas || [],
      clientes,
      anios,
      diasTodos: dias,
      mesesTodos: meses,
      clientesTodos: clientes,
    },
  };
}

function resumenOperacionAnio({ anio, dias, meses, especies, horas, clientes, planDisponible }) {
  const diasA = dias.filter((d) => d.dia.startsWith(anio));
  const mesesA = meses.filter((m) => m.mes.startsWith(anio));
  const especiesA = (especies || [])
    .filter((e) => !e.anio || e.anio === anio)
    .map(({ especie, reses, kgPie }) => ({ especie, reses, kgPie }))
    .sort((a, b) => b.reses - a.reses);
  const horasMap = new Map();
  for (const h of horas || []) {
    if (h.anio && h.anio !== anio) continue;
    horasMap.set(h.hora, (horasMap.get(h.hora) || 0) + h.reses);
  }
  const horasA = [...horasMap.entries()]
    .map(([hora, reses]) => ({ hora, reses }))
    .sort((a, b) => a.hora - b.hora);

  const clientesA = clientes
    .map((c) => clienteEnAnio(c, anio))
    .filter((c) => c.reses > 0)
    .sort((a, b) => b.reses - a.reses);

  const resesPlanta = diasA.reduce((s, d) => s + d.reses, 0);
  const resesClientes = clientesA.reduce((s, c) => s + c.reses, 0);
  const despachadas = mesesA.reduce((s, m) => s + (m.despachadas || 0), 0);
  const medias = mesesA.reduce((s, m) => s + (m.medias || 0), 0);
  const enCavaCohorte = mesesA.reduce((s, m) => s + (m.enCava || 0), 0);
  const pesoDias = mesesA.reduce((s, m) => s + ((m.diasPromedio != null && m.despachadas) ? m.despachadas : 0), 0);
  const sumaDias = mesesA.reduce((s, m) => s + ((m.diasPromedio != null && m.despachadas) ? m.diasPromedio * m.despachadas : 0), 0);
  const histograma = clientesA.reduce((h, c) => {
    h.d0 += c.histograma.d0;
    h.d1 += c.histograma.d1;
    h.d2 += c.histograma.d2;
    h.d3 += c.histograma.d3;
    h.d4 += c.histograma.d4;
    h.d5 += c.histograma.d5;
    return h;
  }, { d0: 0, d1: 0, d2: 0, d3: 0, d4: 0, d5: 0 });
  const semana = [0, 0, 0, 0, 0, 0, 0];
  for (const c of clientesA) c.semana.forEach((n, i) => { semana[i] += n; });

  return {
    anio,
    periodo: {
      desde: diasA[0]?.dia || `${anio}-01-01`,
      hasta: diasA[diasA.length - 1]?.dia || `${anio}-12-31`,
    },
    planDisponible: !!planDisponible,
    sinPropietario: Math.max(0, resesPlanta - resesClientes),
    planta: {
      reses: resesPlanta,
      kgPie: diasA.reduce((s, d) => s + d.kgPie, 0),
      kgCanal: diasA.reduce((s, d) => s + d.kgCanal, 0),
      medias,
      despachadas,
      enCavaCohorte,
      sinCava: 0,
      diasPromedio: pesoDias ? redondear(sumaDias / pesoDias) : null,
      histograma,
      semana,
      especies: especiesA,
      clientes: clientesA.length,
      diasConFaena: diasA.filter((d) => d.reses > 0).length,
    },
    meses: mesesA,
    dias: diasA,
    horas: horasA,
    clientes: clientesA,
  };
}

function clienteEnAnio(c, anio) {
  const meses = (c.meses || []).filter((m) => m.mes.startsWith(anio));
  const reses = meses.reduce((s, m) => s + (m.reses || 0), 0);
  const kgPie = meses.reduce((s, m) => s + (m.kgPie || 0), 0);
  const kgCanal = meses.reduce((s, m) => s + (m.kgCanal || 0), 0);
  const medias = meses.reduce((s, m) => s + (m.medias || 0), 0);
  const despachadas = meses.reduce((s, m) => s + (m.despachadas || 0), 0);
  const enCava = meses.reduce((s, m) => s + (m.enCava || 0), 0);
  const peso = meses.reduce((s, m) => s + ((m.diasPromedio != null && m.despachadas) ? m.despachadas : 0), 0);
  const suma = meses.reduce((s, m) => s + ((m.diasPromedio != null && m.despachadas) ? m.diasPromedio * m.despachadas : 0), 0);
  return {
    ...c,
    reses,
    kgPie,
    kgCanal,
    medias,
    despachadas,
    enCava,
    diasPromedio: peso ? redondear(suma / peso) : null,
    diasActivos: c.diasActivos,
    promedioDia: c.promedioDia || 0,
    meses,
    primera: meses[0]?.mes || c.primera,
    ultima: meses[meses.length - 1]?.mes || c.ultima,
  };
}

await cargarCache();
