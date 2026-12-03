import { CAVAS_CANAL } from './capacidades.js';
import { DIAS, dow, sumarDias } from './fechas.js';

const OPERATIVA = CAVAS_CANAL.filter((c) => c.uso === 'operativa').reduce((s, c) => s + c.canales, 0);
const MIN_DIAS = 1;

function num(n) {
  const v = Number(n);
  return Number.isFinite(v) ? v : 0;
}

function floor0(n) {
  return Math.max(0, Math.floor(n));
}

/** Domingo: no hay faena ni plan; el despacho sí opera. */
function esDomingo(fecha) {
  return dow(fecha) === 0;
}

function diasEntre(desde, hasta) {
  if (!desde || !hasta) return null;
  const [y1, m1, d1] = String(desde).split('-').map(Number);
  const [y2, m2, d2] = String(hasta).split('-').map(Number);
  if (![y1, m1, d1, y2, m2, d2].every(Number.isFinite)) return null;
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

function normalizarClienteInv(c, hoy, ayer) {
  let mediasAptas = num(c.mediasAptas);
  let mediasFrescas = num(c.mediasFrescas);
  const medias = num(c.medias);
  if (c.mediasAptas == null && c.mediasFrescas == null && medias) {
    const dias = diasEntre(c.desde, hoy);
    if (c.desde && c.desde <= ayer) {
      mediasAptas = medias;
      mediasFrescas = 0;
    } else if (c.desde === hoy || (dias != null && dias < 1)) {
      mediasAptas = 0;
      mediasFrescas = medias;
    } else {
      mediasAptas = medias;
      mediasFrescas = 0;
    }
  }
  const diasEnCava = c.diasEnCava != null ? c.diasEnCava : diasEntre(c.desde, hoy);
  return {
    ...c,
    medias,
    mediasAptas,
    mediasFrescas,
    canales: medias / 2,
    canalesAptas: mediasAptas / 2,
    canalesFrescas: mediasFrescas / 2,
    diasEnCava,
  };
}

function clientesConPrograma(estudio) {
  const hoy = estudio.hoy;
  const ayer = sumarDias(hoy, -1);
  const programadas = new Map();
  for (const c of estudio.espacio?.porCliente || []) {
    programadas.set(c.nombre, c.medias || 0);
  }
  for (const c of estudio.espacio?.avisar || []) {
    if (!programadas.has(c.nombre)) programadas.set(c.nombre, c.programadasHoy || 0);
  }
  return (estudio.inventario?.clientes || []).map((raw) => {
    const c = normalizarClienteInv(raw, hoy, ayer);
    const programadasHoy = programadas.get(c.nombre) || 0;
    return {
      id: c.id,
      nombre: c.nombre,
      medias: c.medias || 0,
      canales: c.canales,
      mediasAptas: c.mediasAptas || 0,
      canalesAptas: c.canalesAptas,
      mediasFrescas: c.mediasFrescas || 0,
      canalesFrescas: c.canalesFrescas,
      desde: c.desde || null,
      diasEnCava: c.diasEnCava,
      programadasHoy,
      puedeDespachar: (c.mediasAptas || 0) > 0,
      motivoNo: (c.mediasAptas || 0) > 0
        ? null
        : ((c.mediasFrescas || 0) > 0
          ? 'No cumple el día mínimo de frío: es sacrificio de hoy y sale como pronto mañana en la noche.'
          : 'No tiene medias aptas en cava.'),
    };
  });
}

function estadoBase(estudio) {
  const inv = estudio.inventario || {};
  const esp = estudio.espacio || {};
  const ocupadas = num(esp.ocupadas ?? inv.operativasCanales);
  const clientes = clientesConPrograma(estudio);
  const aptasClientes = clientes.reduce((s, c) => s + c.canalesAptas, 0);
  const frescasClientes = clientes.reduce((s, c) => s + c.canalesFrescas, 0);
  const aptasOperativas = num(inv.puedenSalirOperativas) / 2;
  const frescasOperativas = (inv.salas || [])
    .filter((s) => (CAVAS_CANAL.find((c) => c.nombre === s.clave)?.uso || 'otra') === 'operativa')
    .reduce((s, c) => s + num(c.seQuedan), 0) / 2;
  // El cupo solo usa cavas operativas; Cava 7 y Oreo no suman a 1.205.
  const aptas = Math.min(
    ocupadas,
    aptasOperativas || aptasClientes || num(inv.canalesAptas ?? inv.puedenSalirCanales),
  );
  const frescas = frescasOperativas || Math.min(ocupadas, frescasClientes || num(inv.canalesFrescas ?? inv.seQuedanCanales));
  const programadoCanales = num(esp.programadoCanales);
  const desposteCanales = num(esp.desposte?.canales);
  const planHoy = (estudio.dias || []).find((d) => d.dia === estudio.hoy)?.programadas || 0;
  return {
    hoy: estudio.hoy,
    operativa: OPERATIVA,
    ocupadas,
    aptas,
    frescas,
    programadoCanales,
    programadoMedias: num(esp.programadoMedias),
    desposteCanales,
    desposteConectada: !!esp.desposte?.conectada,
    planHoy,
    diasFrio: num(estudio.planta?.diasPromedio) || 2.65,
  };
}

export function tablaDespachoClientes(estudio) {
  const clientes = clientesConPrograma(estudio)
    .filter((c) => c.medias > 0)
    .sort((a, b) => {
      if (b.canalesAptas !== a.canalesAptas) return b.canalesAptas - a.canalesAptas;
      return b.medias - a.medias;
    });
  const base = estadoBase(estudio);
  return {
    ...base,
    clientes,
    aptos: clientes.filter((c) => c.puedeDespachar),
    bloqueados: clientes.filter((c) => !c.puedeDespachar && c.mediasFrescas > 0),
  };
}

/**
 * @param {object} estudio
 * @param {{ salidaCanales?: number|null, usarAptas?: boolean, nombresClientes?: string[] }} opts
 */
export function simularSalida(estudio, opts = {}) {
  const base = estadoBase(estudio);
  const tabla = tablaDespachoClientes(estudio);
  let topeAptas = base.aptas;
  if (Array.isArray(opts.nombresClientes) && opts.nombresClientes.length) {
    const buscados = new Set(opts.nombresClientes.map((n) => String(n).toLowerCase()));
    topeAptas = tabla.clientes
      .filter((c) => buscados.has(String(c.nombre).toLowerCase()) || [...buscados].some((b) => String(c.nombre).toLowerCase().includes(b)))
      .reduce((s, c) => s + c.canalesAptas, 0);
  }
  let salida;
  if (opts.usarAptas || opts.salidaCanales == null || opts.salidaCanales === '') {
    salida = Math.min(topeAptas, base.ocupadas);
  } else {
    salida = Math.min(topeAptas, base.ocupadas, Math.max(0, num(opts.salidaCanales)));
  }
  const quedan = Math.max(0, base.ocupadas - salida);
  const cupoFisico = floor0(base.operativa - quedan);
  const domingo = esDomingo(estudio.hoy);
  // Domingo no se sacrifica: el cupo de plan/faena es 0; el despacho sí corre.
  const caben = domingo ? 0 : cupoFisico;
  const cabenSinSalida = domingo ? 0 : floor0(base.operativa - base.ocupadas);
  const planHoy = domingo ? 0 : base.planHoy;
  const semana = proyectarSemana(estudio, {
    stockInicial: base.ocupadas,
    salidaHoy: salida,
    sacrificioHoy: caben,
  });
  return {
    ...base,
    topeAptas,
    salida,
    quedan,
    caben,
    cupoFisico,
    cabenSinSalida,
    domingo,
    planHoy,
    planCabe: planHoy <= caben,
    sobranPlan: Math.max(0, planHoy - caben),
    clientes: tabla.clientes,
    aptos: tabla.aptos,
    bloqueados: tabla.bloqueados,
    semana,
    despachoSostenible: sacrificioConstante(estudio, quedan),
  };
}

function fechasFaena(estudio, desde, dias = 7) {
  const cuenta = Array(7).fill(0);
  const suma = Array(7).fill(0);
  for (const d of estudio.dias || []) {
    if (d.reses < 50) continue;
    const i = dow(d.dia);
    cuenta[i] += 1;
    suma[i] += d.reses;
  }
  const out = [];
  let cursor = desde;
  for (let guard = 0; out.length < dias && guard < 28; guard += 1) {
    const i = dow(cursor);
    // Domingo nunca es día de faena.
    if (i === 0) {
      cursor = sumarDias(cursor, 1);
      continue;
    }
    const promedio = cuenta[i] ? suma[i] / cuenta[i] : 0;
    if (promedio >= 80 || out.length === 0) {
      out.push({ fecha: cursor, nombre: DIAS[i], promedio: Math.round(promedio) });
    }
    cursor = sumarDias(cursor, 1);
  }
  if (!out.length) {
    const fallback = [];
    let f = desde;
    for (let guard = 0; fallback.length < Math.min(6, dias) && guard < 14; guard += 1) {
      if (dow(f) !== 0) fallback.push({ fecha: f, nombre: DIAS[dow(f)], promedio: 0 });
      f = sumarDias(f, 1);
    }
    return fallback;
  }
  return out;
}

function proyectarSemana(estudio, { stockInicial, salidaHoy, sacrificioHoy }) {
  const base = estadoBase(estudio);
  const porDia = new Map((estudio.espacio?.porDia || []).map((d) => [d.dia, (d.medias || 0) / 2]));
  const filas = [];
  let stock = num(stockInicial);
  for (let i = 0; i < 7; i += 1) {
    const fecha = sumarDias(estudio.hoy, i);
    const domingo = esDomingo(fecha);
    const plan = domingo ? 0 : ((estudio.dias || []).find((d) => d.dia === fecha)?.programadas || 0);
    let sale;
    if (i === 0) sale = Math.min(stock, num(salidaHoy));
    else {
      // Lo sacrificado el día anterior sale como pronto esta noche (también el domingo).
      const delAnterior = filas[i - 1]?.sacrificio || 0;
      const programado = porDia.get(fecha) || 0;
      sale = Math.min(stock, Math.max(delAnterior, programado));
    }
    const despuesSalida = Math.max(0, stock - sale);
    const cupo = floor0(base.operativa - despuesSalida);
    const caben = domingo ? 0 : cupo;
    const sacrificio = domingo ? 0 : (i === 0 ? num(sacrificioHoy) : caben);
    const lleno = despuesSalida + sacrificio;
    filas.push({
      fecha,
      nombre: DIAS[dow(fecha)],
      stock,
      sale,
      caben,
      plan,
      sacrificio,
      domingo,
      llenoDespues: lleno,
    });
    stock = lleno;
  }
  return filas;
}

function sacrificioConstante(estudio, stockTrasSalidaHoy) {
  const base = estadoBase(estudio);
  const fechas = fechasFaena(estudio, sumarDias(estudio.hoy, 1), 6);
  // Con salida nocturna del lote anterior, conviven 2 jornadas → tope floor(cap/2)
  const topeNoche = floor0(base.operativa / 2);
  const topeFrio = floor0(base.operativa / Math.max(MIN_DIAS, base.diasFrio));
  const diario = Math.min(topeNoche, topeFrio);
  const debenSalirAntes = Math.max(0, Math.ceil(num(stockTrasSalidaHoy) + diario - base.operativa));
  const partes = fechas.map((f) => ({
    ...f,
    reses: diario,
    medias: diario * 2,
    despachoNoche: diario,
  }));
  return {
    diario,
    topeNoche,
    topeFrio,
    debenSalirAntes,
    totalSemana: diario * fechas.length,
    fechas: partes,
    nota: `Para un sacrificio alto constante, cada noche debe salir el lote del día anterior (${diario} canales), también el domingo. El domingo no hay faena ni plan. Oreo no entra. Cava 7 es tránsito y no suma cupo.`,
  };
}

/**
 * Lote hipotético que entra hoy y demora N días en cava.
 * @param {object} estudio
 * @param {{ loteCanales: number, demoraDias?: number, salidaCanales?: number|null, usarAptas?: boolean }} opts
 */
export function simularLote(estudio, opts = {}) {
  const lote = Math.max(0, num(opts.loteCanales));
  const demora = Math.max(MIN_DIAS, Math.round(num(opts.demoraDias) || MIN_DIAS));
  const salida = simularSalida(estudio, opts);
  const entra = estudio.hoy;
  const salidaMinima = sumarDias(entra, MIN_DIAS); // noche del día siguiente = disponible desde esa fecha
  const salidaConDemora = sumarDias(entra, demora);
  const impacto = [];
  let stock = salida.quedan;
  for (let i = 0; i < 7; i += 1) {
    const fecha = sumarDias(estudio.hoy, i);
    const domingo = esDomingo(fecha);
    if (i === 0) stock += lote; // entra hoy
    let saleLote = 0;
    if (fecha >= salidaConDemora) {
      // sale el lote completo la noche en que cumple la demora (primer día >= demora)
      if (fecha === salidaConDemora) saleLote = lote;
    }
    const saleBase = salida.semana[i]?.sale || 0;
    const sale = Math.min(stock, saleBase + saleLote);
    const despues = Math.max(0, stock - sale);
    const cupo = floor0(OPERATIVA - despues);
    const caben = domingo ? 0 : cupo;
    const sacrificio = domingo ? 0 : (i === 0 ? Math.min(salida.caben, caben) : caben);
    impacto.push({
      fecha,
      nombre: DIAS[dow(fecha)],
      stock,
      sale,
      saleLote,
      caben,
      sacrificio,
      domingo,
      llenoDespues: despues + sacrificio,
    });
    stock = despues + sacrificio;
  }
  return {
    ...salida,
    lote,
    demora,
    entra,
    salidaMinima,
    salidaConDemora,
    impacto,
  };
}

export function simularOperacion(estudio, opts = {}) {
  if (!estudio?.inventario) {
    return { error: 'El inventario todavía no está en el estudio.' };
  }
  const lote = num(opts.loteCanales);
  if (lote > 0) {
    return { tipo: 'lote', ...simularLote(estudio, opts) };
  }
  return { tipo: 'salida', ...simularSalida(estudio, opts) };
}
