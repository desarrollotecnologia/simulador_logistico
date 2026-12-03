import { calcularCapacidad, CAVAS_CANAL } from './capacidades.js';
import { obtenerEstudio, obtenerEstado, serieDe } from './estudio.service.js';
import { documentoReciente, documentosRelacionados, etiquetaExtension, extraerEnsenanza, listarDocumentos, obtenerMemoria, recordar, reglasRelacionadas } from './memoria.service.js';
import { DIAS, dow, fechaCorta, fechaLarga, finMes, hoyBogota, inicioMes, mesLargo, nombreDiaSemana, sumarDias } from './fechas.js';
import { simularOperacion, simularSalida, tablaDespachoClientes } from './simulacion.service.js';

const nf = new Intl.NumberFormat('es-CO');
const nf1 = new Intl.NumberFormat('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
const MIN_DIAS_CAVA = 1;

function diasDeSalida(dias) {
  return Math.max(MIN_DIAS_CAVA, Math.round(Number(dias) || 0));
}

function textoMinimoCava() {
  return 'Una canal permanece como mínimo un día en cava. Lo más pronto que se puede despachar es la noche del día siguiente; el mismo día del sacrificio no sale.';
}

const STOP = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'e', 'sa', 'sas', 's', 'a', 'cia', 'compania', 'empresa', 'cliente', 'clientes', 'en', 'el', 'por', 'para', 'con', 'sin', 'que', 'como', 'una', 'un', 'al', 'lo', 'su', 'sus', 'hoy', 'ayer', 'esta', 'este', 'ese', 'esa']);
const VOCAB = new Set(['comportado', 'comportamiento', 'despacha', 'despachan', 'despacho', 'despacharian', 'despachamos', 'sacrificio', 'sacrifican', 'sacrificamos', 'sacrificada', 'almacenamiento', 'almacen', 'operacion', 'frio', 'dias', 'dia', 'reses', 'cuando', 'cuanto', 'cuantos', 'ahora', 'cava', 'plan', 'semana', 'siguiente', 'ahorra', 'ahorrar', 'tiene', 'tienen', 'tuvieron', 'mas', 'menos', 'promedio', 'planta', 'faena', 'salida', 'salidas', 'proyeccion', 'medias', 'canal', 'canales', 'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre', 'mismo', 'otro', 'programado', 'programadas', 'cumple', 'cumpliendo']);

function normalizar(texto) {
  return String(texto || '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function fN(n) {
  return nf.format(Math.round(Number(n) || 0));
}

function fD(n) {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  return nf1.format(Number(n));
}
function fCanal(n) {
  const v = Number(n) || 0;
  if (Math.abs(v - Math.round(v)) < 0.05) return fN(v);
  return nf1.format(v);
}

function fKg(n) {
  const v = Number(n) || 0;
  if (Math.abs(v) >= 1000) return `${nf1.format(v / 1000)} t`;
  return `${fN(v)} kg`;
}

function diaHabitual(semana) {
  let mejor = -1;
  let max = 0;
  semana.forEach((n, i) => {
    if (n > max) {
      max = n;
      mejor = i;
    }
  });
  return mejor >= 0 ? { indice: mejor, nombre: nombreDiaSemana(mejor), salidas: max } : null;
}

function sumarRango(serie, desde, hasta) {
  const acc = { reses: 0, kgPie: 0, kgCanal: 0, medias: 0, yaDespachadas: 0, enCava: 0, diasSuma: 0, diasPeso: 0, diasActivos: 0 };
  if (!serie) return { ...acc, diasPromedio: null };
  for (const [dia, v] of Object.entries(serie)) {
    if (dia < desde || dia > hasta) continue;
    acc.reses += v.reses || 0;
    acc.kgPie += v.kgPie || 0;
    acc.kgCanal += v.kgCanal || 0;
    acc.medias += v.medias || 0;
    acc.yaDespachadas += v.yaDespachadas || 0;
    acc.enCava += v.enCava || 0;
    if (v.reses) acc.diasActivos += 1;
    if (v.dias != null && v.yaDespachadas) {
      acc.diasSuma += v.dias * v.yaDespachadas;
      acc.diasPeso += v.yaDespachadas;
    }
  }
  acc.diasPromedio = acc.diasPeso ? Math.round((acc.diasSuma / acc.diasPeso) * 100) / 100 : null;
  acc.promedioDia = acc.diasActivos ? Math.round(acc.reses / acc.diasActivos) : 0;
  return acc;
}

function sumarPlanta(estudio, desde, hasta) {
  const acc = { reses: 0, emergencias: 0, kgPie: 0, kgCanal: 0, programadas: 0, salidas: 0, diasFaena: 0 };
  for (const d of (estudio.diasTodos || estudio.dias || [])) {
    if (d.dia < desde || d.dia > hasta) continue;
    acc.reses += d.reses;
    acc.emergencias += d.emergencias || 0;
    acc.kgPie += d.kgPie;
    acc.kgCanal += d.kgCanal;
    acc.programadas += d.programadas || 0;
    acc.salidas += d.salidas || 0;
    if (d.reses) acc.diasFaena += 1;
  }
  return acc;
}

function recomendacionPlan(planta) {
  const prog = planta.programadas || 0;
  const emerg = planta.emergencias || 0;
  const dePlan = Math.max(0, (planta.reses || 0) - emerg);
  if (!prog) return '';
  const faltan = prog - dePlan;
  const textoEmerg = emerg === 0
    ? ''
    : emerg === 1
      ? ' La res de emergencia ya sacrificada no descuenta ese número.'
      : ` Las ${fN(emerg)} reses de emergencia ya sacrificadas no descuentan ese número.`;
  if (faltan > 0) return `Quedan ${fN(faltan)} reses del plan cerrado por sacrificar.${textoEmerg}`;
  if (faltan === 0) {
    return emerg
      ? `El plan cerrado de ${fN(prog)} reses ya se cubrió con sacrificio del plan. Hay ${fN(emerg)} de emergencia aparte, fuera de esa cuenta.`
      : `El plan cerrado de ${fN(prog)} reses ya se cubrió con lo sacrificado del plan.`;
  }
  return `Hay ${fN(-faltan)} reses del plan sacrificadas por encima de las ${fN(prog)} programadas.${textoEmerg}`;
}

function textoEmergencia(planta) {
  const n = planta.emergencias || 0;
  if (!n) return '';
  if (n === 1 && planta.reses === 1) {
    return 'Esa res es un sacrificio de emergencia: se faenó sin estar en el plan y no cuenta como cumplimiento de la programación.';
  }
  if (n === 1) {
    return '1 de esas reses es sacrificio de emergencia: se faenó sin estar en el plan y no cuenta como cumplimiento de la programación.';
  }
  return `${fN(n)} de esas reses son sacrificio de emergencia: se faenaron sin estar en el plan y no cuentan como cumplimiento de la programación.`;
}

function puntajeCliente(consulta, cliente) {
  const nombre = normalizar(cliente.nombre);
  const nit = normalizar(cliente.nit).replace(/\s/g, '');
  const q = consulta.replace(/\s+/g, ' ').trim();
  if (nit && q.replace(/\s/g, '').includes(nit) && nit.length >= 5) return 100;
  const partes = nombre.split(' ').filter((p) => p.length >= 4 && !STOP.has(p));
  const tokens = q.split(' ').filter((t) => t.length >= 4 && !STOP.has(t) && !VOCAB.has(t));
  if (!tokens.length || !partes.length) return 0;
  const hits = tokens.filter((token) => partes.some((parte) => parte === token || (token.length >= 5 && parte.startsWith(token))));
  if (!hits.length) return 0;
  return Math.min(99, 70 + hits.length * 8);
}

function buscarClientes(texto, clientes) {
  const q = normalizar(texto);
  return clientes
    .map((cliente) => ({ cliente, puntaje: puntajeCliente(q, cliente) }))
    .filter((r) => r.puntaje >= 55)
    .sort((a, b) => b.puntaje - a.puntaje || b.cliente.reses - a.cliente.reses);
}

function periodoDe(texto, estudio) {
  const t = normalizar(texto);
  const hoy = estudio.hoy || hoyBogota();
  const anoDesde = estudio.periodo.desde;
  const anoHasta = estudio.periodo.hasta;
  if (/\bhoy\b/.test(t)) return { desde: hoy, hasta: hoy, etiqueta: `hoy, ${fechaLarga(hoy)}` };
  if (/\bayer\b/.test(t)) {
    const ayer = sumarDias(hoy, -1);
    return { desde: ayer, hasta: ayer, etiqueta: `ayer, ${fechaLarga(ayer)}` };
  }
  if (/esta semana/.test(t)) {
    const indice = new Date(`${hoy}T12:00:00-05:00`).getUTCDay();
    const desde = sumarDias(hoy, -((indice + 6) % 7));
    return { desde, hasta: hoy, etiqueta: `esta semana (${fechaCorta(desde)} a ${fechaCorta(hoy)})` };
  }
  if (/semana pasada/.test(t)) {
    const indice = new Date(`${hoy}T12:00:00-05:00`).getUTCDay();
    const lunes = sumarDias(hoy, -((indice + 6) % 7));
    const desde = sumarDias(lunes, -7);
    const hasta = sumarDias(lunes, -1);
    return { desde, hasta, etiqueta: `la semana pasada (${fechaCorta(desde)} a ${fechaCorta(hasta)})` };
  }
  if (/este mes/.test(t)) {
    return { desde: inicioMes(hoy), hasta: hoy, etiqueta: mesLargo(hoy) };
  }
  if (/mes pasado|el mes anterior/.test(t)) {
    const previo = sumarDias(inicioMes(hoy), -1);
    return { desde: inicioMes(previo), hasta: finMes(previo), etiqueta: mesLargo(previo) };
  }
  const meses = {
    enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6,
    julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
  };
  for (const [nombre, numero] of Object.entries(meses)) {
    if (new RegExp(`\\b${nombre}\\b`).test(t)) {
      const mes = `${hoy.slice(0, 4)}-${String(numero).padStart(2, '0')}-01`;
      const fin = finMes(mes);
      return { desde: mes, hasta: fin > anoHasta ? anoHasta : fin, etiqueta: mesLargo(mes) };
    }
  }
  const iso = texto.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (iso) return { desde: iso[1], hasta: iso[1], etiqueta: fechaLarga(iso[1]) };
  const anioPedido = t.match(/\b(20\d{2})\b/);
  if (anioPedido) {
    const anio = anioPedido[1];
    const desde = `${anio}-01-01`;
    let hasta = `${anio}-12-31`;
    if (anoHasta.startsWith(anio)) hasta = anoHasta;
    else if (estudio.hoy?.startsWith(anio)) hasta = estudio.hoy;
    return { desde, hasta: hasta < desde ? desde : hasta, etiqueta: anio };
  }
  return { desde: anoDesde, hasta: anoHasta, etiqueta: estudio.anioDefault || anoDesde.slice(0, 4) };
}

function diasObjetivoDe(texto) {
  const t = normalizar(texto);
  if (/mismo dia|el mismo dia del sacrificio|sale hoy/.test(t)) return 0;
  if (/dia siguiente|al otro dia|noche siguiente|manana en la noche/.test(t)) return 1;
  const m = t.match(/(\d+)\s*dias?/);
  if (m && /despach|frio|almacen|salga|salir|retir/.test(t)) return Number(m[1]);
  return null;
}

function resesDe(texto) {
  const t = normalizar(texto);
  const medias = t.match(/(\d[\d\.]*)\s*(medias?|canales)/);
  if (medias) return { cantidad: Number(medias[1].replace(/\./g, '')), unidad: 'medias' };
  const reses = t.match(/(\d[\d\.]*)\s*(reses|animales|cabezas|ganado)?/);
  if (!reses) return null;
  const cantidad = Number(String(reses[1]).replace(/\./g, ''));
  if (!Number.isFinite(cantidad) || cantidad < 1 || cantidad > 20000) return null;
  if (cantidad === 2026) return null;
  if (!reses[2] && cantidad < 20 && /dias?/.test(t)) return null;
  return { cantidad, unidad: 'reses' };
}

function fueraDeAlcance() {
  return {
    tipo: 'ayuda',
    titulo: 'Esa consulta no está en la operación logística',
    parrafos: [
      'Este agente consulta sacrificio, almacenamiento en cava, despacho y el comportamiento de los clientes en 2026, con los movimientos de SIRT.',
      'Precios, cartera, nómina y costos de transporte no hacen parte de este estudio.',
    ],
    cifras: [],
    columnas: [],
    filas: [],
    sugerencias: [
      '¿Cómo va la operación de 2026?',
      '¿Qué hay ahora en cava?',
      '¿Qué clientes tienen más días de almacenamiento?',
    ],
  };
}

function sinEstudio() {
  const estado = obtenerEstado();
  return {
    tipo: 'espera',
    titulo: 'El estudio todavía se está armando',
    parrafos: [estado.error || `${estado.fase}. En un momento se puede preguntar por la operación y por los clientes.`],
    cifras: [],
    columnas: [],
    filas: [],
    sugerencias: [],
  };
}

function ayuda() {
  return {
    tipo: 'ayuda',
    titulo: 'Qué se puede consultar',
    parrafos: [
      'Pregunta por la operación logística o por un cliente. Las cifras salen del sacrificio, la cava y el despacho registrados en SIRT durante 2026.',
      'También se puede proyectar: si hoy se sacrifican tantas reses, o si el despacho se hace en menos días, el agente calcula el almacenamiento con el ritmo que ese cliente ya tuvo este año. El mínimo de la operación es un día en cava: la salida más temprana es la noche del día siguiente.',
      'Las cifras de la planta se actualizan solas desde SIRT. Lo que queda en la base del agente son las preguntas, las reglas que le enseñes y los archivos que adjuntas: Excel, CSV, TXT, PDF o una imagen.',
    ],
    cifras: [],
    columnas: ['Tema', 'Ejemplo'],
    filas: [
      ['Operación del año, un mes o un día', '¿Cómo va noviembre?'],
      ['Sacrificio frente al despacho', '¿Cómo se relaciona el sacrificio de hoy con las salidas?'],
      ['Plan de faena', '¿Se está cumpliendo el plan de esta semana?'],
      ['Inventario en cava', '¿Qué hay ahora en almacenamiento?'],
      ['Un cliente', '¿Cómo se ha comportado Olímpica?'],
      ['Comparar clientes', 'Compara Olímpica y Zuluaga'],
      ['Días de frío', '¿Qué clientes alargan más el almacenamiento?'],
      ['Proyección', 'Si hoy se sacrifican 400 reses, ¿cuándo se despachan?'],
      ['Quién puede despachar', '¿A quién se puede despachar hoy y a quién no?'],
      ['Simular salida', 'Si despacho 300 canales aptas, ¿cuántas reses puedo sacrificar?'],
      ['Lote con demora', 'Si entro 200 canales y demoran 3 días, ¿cómo queda la semana?'],
      ['Sacrificio constante', '¿Cómo manejo salidas para un sacrificio alto constante?'],
      ['Menos días en cava', 'Si Olímpica se despacha al día siguiente, ¿cuánto frío se ahorra?'],
      ['Enseñarle una regla', 'Recuerda que el despacho de Olímpica es el sábado'],
      ['Archivo o imagen', 'Adjunta un Excel, CSV, PDF o una foto y pregunta por lo que dice'],
      ['Capacidad de cava', '¿Cuántas reses caben al día y a qué hora se sacrifica?'],
    ],
    sugerencias: [
      '¿Cómo va la operación de 2026?',
      '¿Qué hay ahora en cava?',
      '¿A quién se puede despachar hoy y a quién no?',
    ],
  };
}

function respuesta(base) {
  return {
    cifras: [],
    columnas: [],
    filas: [],
    sugerencias: [],
    ...base,
  };
}

export async function responder(pregunta, contexto = {}) {
  const salida = await resolver(pregunta, contexto);
  return aplicarMemoria(salida, pregunta);
}

function citaDeArchivo(doc) {
  const texto = `Según el archivo ${doc.nombre}: ${doc.lineas.join(' / ')}`;
  return texto.length > 700 ? `${texto.slice(0, 697)}…` : texto;
}

function aplicarMemoria(salida, pregunta) {
  if (!salida || salida.tipo === 'memoria' || salida.tipo === 'archivo') return salida;
  const docs = documentosRelacionados(pregunta);
  if (docs.length && salida.titulo === 'No ubiqué esa consulta en los clientes ni en un periodo') {
    return respuesta({
      tipo: 'archivo',
      titulo: 'Esto está en los archivos guardados',
      parrafos: docs.map((d) => `Según el archivo ${d.nombre}:\n${d.lineas.join('\n')}`),
      nota: 'Estas son las líneas que coinciden con la pregunta. El texto completo está en la base del agente.',
      sugerencias: ['¿Qué archivos tienes en memoria?'],
    });
  }
  const relacionadas = reglasRelacionadas(`${pregunta} ${salida.titulo || ''}`);
  const nuevas = relacionadas
    .map((r) => r.texto)
    .filter((texto) => !JSON.stringify(salida).includes(texto.slice(0, 48)));
  const citas = docs
    .map(citaDeArchivo)
    .filter((texto) => !JSON.stringify(salida).includes(texto.slice(0, 48)));
  if (!nuevas.length && !citas.length) return salida;
  return { ...salida, nota: [salida.nota, ...nuevas, ...citas].filter(Boolean).join(' ') };
}

async function reglasGuardadas() {
  const data = await obtenerMemoria();
  return respuesta({
    tipo: 'memoria',
    titulo: 'Lo que el agente tiene en memoria',
    parrafos: [
      'Las cifras de sacrificio, cava y despacho salen de SIRT y se actualizan solas. Aquí queda lo que se le ha enseñado y se usa cuando la consulta tiene que ver con eso.',
      textoDocumentos(listarDocumentos()),
    ],
    columnas: ['Origen', 'Regla'],
    filas: data.reglas.map((r) => [r.fija ? 'Operación' : 'Enseñada', r.texto]),
    sugerencias: ['¿Cómo va la operación de hoy?', 'Recuerda que una canal no sale el mismo día del sacrificio'],
  });
}

function textoDocumentos(docs) {
  if (!docs.length) return 'Todavía no hay archivos en la base. En Preguntar se puede adjuntar Excel, CSV, TXT, PDF o una imagen.';
  const nombres = docs.slice(0, 12).map((d) => d.nombre).join(', ');
  const resto = docs.length > 12 ? ` y ${docs.length - 12} más` : '';
  return `En la base hay ${docs.length === 1 ? '1 archivo' : `${docs.length} archivos`}: ${nombres}${resto}.`;
}

function listarArchivos() {
  const docs = listarDocumentos();
  if (!docs.length) {
    return respuesta({
      tipo: 'memoria',
      titulo: 'Todavía no hay archivos en la base',
      parrafos: ['En Preguntar, Adjuntar recibe Excel, CSV, TXT, PDF o una imagen. El texto que se pueda leer queda escrito en la base del agente.'],
      sugerencias: ['¿Qué reglas tienes en memoria?'],
    });
  }
  return respuesta({
    tipo: 'memoria',
    titulo: 'Archivos en la base del agente',
    parrafos: [
      docs.length === 1
        ? 'Hay 1 archivo. Puedes preguntar qué es o qué contiene, y también por un dato que aparezca en el texto.'
        : `Hay ${docs.length} archivos. Puedes preguntar qué es o qué contiene, y también por un dato que aparezca en el texto.`,
    ],
    columnas: ['Archivo', 'Tipo', 'Caracteres', 'Comienzo'],
    filas: docs.slice(0, 30).map((d) => [
      d.nombre,
      etiquetaExtension(d.extension),
      nf.format(d.caracteres),
      (d.preview || '').replace(/\s+/g, ' ').trim().slice(0, 140) || 'Sin texto legible',
    ]),
    nota: docs.length > 30 ? `Se muestran 30 de ${docs.length}.` : 'El texto completo de cada archivo está en la base.',
    sugerencias: ['¿Qué reglas tienes en memoria?'],
  });
}

function esListadoArchivos(t) {
  return /^(que archivos|que documentos|que imagenes)\b/.test(t)
    || /\b(archivos tienes|documentos tienes|imagenes tienes|archivos en memoria|documentos en memoria|archivos guardados|documentos guardados|que has guardado)\b/.test(t)
    || (/\b(muestra|muestrame|lista|listar)\b/.test(t) && /\b(archivos|documentos|imagenes)\b/.test(t));
}

const RUIDO_ARCHIVO = new Set(['que', 'los', 'las', 'del', 'por', 'con', 'una', 'uno', 'unos', 'unas', 'mas', 'sus', 'son', 'fue', 'ser', 'ver', 'dia', 'hoy', 'mes', 'ano', 'sin', 'nos', 'les', 'hay', 'pero', 'todo', 'todos', 'toda', 'todas', 'desde', 'hasta', 'entre', 'esto', 'eso', 'ahi', 'alli', 'archivo', 'archivos', 'imagen', 'imagenes', 'foto', 'fotos', 'captura', 'pantallazo', 'excel', 'formato', 'pdf', 'documento', 'documentos', 'csv', 'hoja', 'hojas', 'contiene', 'contenido', 'dice', 'trae', 'trata', 'acabo', 'pasar', 'pasado', 'mande', 'mandar', 'enviar', 'enviado', 'adjuntar', 'adjunte', 'subir', 'observar', 'observa', 'puede', 'pueden', 'sobre', 'recien', 'acabas', 'para', 'como', 'donde', 'cuando', 'tiene', 'tienen', 'datos', 'informacion', 'cual', 'cuales', 'este', 'esta', 'ese', 'esa']);

function esPreguntaDeArchivo(t, { adjunto = false } = {}) {
  if (esListadoArchivos(t)) return false;
  const mencionaArchivo = /\b(archivo|archivos|imagen|imagenes|foto|fotos|captura|pantallazo|excel|formato|pdf|documento|documentos|csv|hoja|hojas)\b/.test(t);
  const deictico = /\b(esto|eso|ahi|alli)\b/.test(t) || /\bacabo de (pasar|mandar|enviar|adjuntar|subir)\b/.test(t);
  const planta = /\b(sacrif|faena|despach|inventario|operacion|reses|canales|medias|semana|promedio|cava|plan)\b/.test(t);
  if (mencionaArchivo) return true;
  if (deictico && !planta) return true;
  if (adjunto && !planta && /\b(que es|que dice|que contiene|que trae|de que trata|observ|explic|describ|resum|revisa|mira|muestra|leer|leiste|contenido)\b/.test(t)) return true;
  return false;
}

function documentoDeLaPregunta(t, adjunto) {
  const imagen = ['.png', '.jpg', '.jpeg', '.webp', '.gif'];
  const excel = ['.xlsx', '.xls'];
  if (/\b(imagen|imagenes|foto|fotos|captura|pantallazo)\b/.test(t)) return documentoReciente(imagen) || adjunto || null;
  if (/\b(excel|xlsx|xls|formato)\b/.test(t)) return documentoReciente(excel) || adjunto || null;
  if (/\bpdf\b/.test(t)) return documentoReciente(['.pdf']) || adjunto || null;
  if (/\bcsv\b/.test(t)) return documentoReciente(['.csv']) || adjunto || null;
  return adjunto || documentoReciente() || null;
}

function sinArchivoAdjunto() {
  return respuesta({
    tipo: 'archivo',
    titulo: 'No hay un archivo para revisar',
    parrafos: ['Adjunta el Excel, CSV, PDF o la imagen en Preguntar y pregunta qué es o qué contiene. El texto que se pueda leer queda en la base y se usa en esa respuesta.'],
    sugerencias: ['¿Qué archivos tienes en memoria?'],
  });
}

function cuandoDelArchivo(creado) {
  const fecha = new Date(creado || 0);
  if (Number.isNaN(fecha.getTime()) || !creado) return '';
  return new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', dateStyle: 'medium', timeStyle: 'short' }).format(fecha);
}

function limpiarLineaArchivo(linea) {
  return String(linea || '').replace(/\t+/g, ' ').replace(/\s+/g, ' ').trim();
}

function hojasDeTexto(texto) {
  const crudo = String(texto || '');
  if (!/^Hoja: /m.test(crudo)) return [{ nombre: '', lineas: crudo.split('\n') }];
  return crudo.split(/\n(?=Hoja: )/).map((bloque) => {
    const lineas = bloque.split('\n');
    return {
      nombre: lineas[0].replace(/^Hoja:\s*/, '').trim(),
      lineas: lineas.slice(1).filter((l) => l.replace(/\t/g, '').trim()),
    };
  });
}

function tablaDeHoja(lineas) {
  const celdas = (linea) => String(linea).split('\t').map((c) => c.trim());
  const idx = lineas.findIndex((l) => celdas(l).filter(Boolean).length >= 3);
  if (idx < 0) return null;
  return {
    columnas: celdas(lineas[idx]),
    filas: lineas.slice(idx + 1).map(celdas).filter((f) => f.some(Boolean)),
    intro: lineas.slice(0, idx).map(limpiarLineaArchivo).filter(Boolean),
  };
}

function columnasVisibles(columnas) {
  const normas = columnas.map((h) => normalizar(h));
  const quiere = ['propietario cliente', 'propietario', 'cliente', 'zona destino', 'cava', 'estado', 'descripcion', 'peso', 'opl'];
  const usados = new Set();
  const idx = [];
  for (const buscada of quiere) {
    const i = normas.findIndex((h, n) => !usados.has(n) && h.includes(buscada));
    if (i >= 0) {
      usados.add(i);
      idx.push(i);
    }
    if (idx.length >= 5) break;
  }
  const elegidas = idx.length ? idx : columnas.slice(0, 5).map((_, i) => i);
  return {
    idx: elegidas,
    nombres: elegidas.map((i) => columnas[i] || `Columna ${i + 1}`),
  };
}

function lineasCoincidentes(doc, t) {
  const tokens = [...new Set(normalizar(t).split(' ').filter((w) => w.length >= 3 && !RUIDO_ARCHIVO.has(w)))];
  if (!tokens.length) return [];
  const vistos = new Set();
  const salida = [];
  for (const linea of String(doc.texto || '').split('\n')) {
    const limpia = limpiarLineaArchivo(linea);
    if (limpia.length < 3 || limpia.length > 220) continue;
    const n = ` ${normalizar(limpia)} `;
    if (!tokens.some((w) => n.includes(` ${w} `))) continue;
    if (vistos.has(n)) continue;
    vistos.add(n);
    salida.push(limpia);
    if (salida.length >= 4) break;
  }
  return salida;
}

function explicarDocumento(doc, t) {
  const tipo = etiquetaExtension(doc.extension);
  const cuando = cuandoDelArchivo(doc.creado);
  const guardado = cuando ? ` ${tipo === 'Imagen' ? 'guardada' : 'guardado'} el ${cuando}` : '';
  if (!String(doc.texto || '').trim()) {
    return respuesta({
      tipo: 'archivo',
      titulo: `${doc.nombre} no tiene texto legible`,
      parrafos: [
        `Guardé ${tipo === 'Imagen' ? 'la imagen' : `el ${tipo}`}${guardado}, pero no pude leerle texto.`,
        tipo === 'Imagen'
          ? 'Si es una foto de una pantalla, adjúntala de nuevo más nítida y pregunta qué se lee.'
          : 'Si es un PDF escaneado, adjúntalo como imagen.',
      ],
      sugerencias: ['¿Qué archivos tienes en memoria?'],
    });
  }
  const coinciden = lineasCoincidentes(doc, t);
  const hojas = hojasDeTexto(doc.texto)
    .map((h) => ({ ...h, tabla: tablaDeHoja(h.lineas) }))
    .filter((h) => h.tabla);
  if (hojas.length) return explicarTabla(doc, tipo, guardado, hojas, coinciden);
  return explicarProsa(doc, tipo, guardado, coinciden);
}

function explicarTabla(doc, tipo, guardado, hojas, coinciden) {
  const principal = hojas[0];
  const { columnas, filas, intro } = principal.tabla;
  const nombres = hojas.map((h) => h.nombre).filter(Boolean);
  const resto = hojas.slice(1);
  const filasResto = resto.reduce((s, h) => s + h.tabla.filas.length, 0);
  const parteElMismoCorte = resto.length > 0 && filasResto === filas.length;
  const parrafos = [
    nombres.length > 1
      ? `Es un ${tipo}${guardado}, con ${nombres.length} hojas: ${nombres.join(', ')}.`
      : `Es un ${tipo}${guardado}${principal.nombre ? `, hoja ${principal.nombre}` : ''}.`,
    ...intro.slice(0, 3),
    parteElMismoCorte
      ? `La hoja ${principal.nombre || 'principal'} reúne ${nf.format(filas.length)} filas. Las demás parten ese mismo corte: ${resto.map((h) => `${h.nombre} ${nf.format(h.tabla.filas.length)}`).join(', ')}.`
      : hojas.map((h) => `${h.nombre || 'Datos'}: ${nf.format(h.tabla.filas.length)} filas`).join(' · '),
    `Columnas de ${principal.nombre || 'la hoja'}: ${columnas.filter(Boolean).join(', ')}.`,
  ];
  if (coinciden.length) parrafos.push(`También aparece esto, que coincide con la pregunta: ${coinciden.join(' | ')}`);
  const visibles = columnasVisibles(columnas);
  return respuesta({
    tipo: 'archivo',
    titulo: `Qué contiene ${doc.nombre}`,
    parrafos,
    cifras: [
      { etiqueta: 'Formato', valor: tipo, tono: 'verde' },
      { etiqueta: 'Filas', valor: nf.format(parteElMismoCorte ? filas.length : hojas.reduce((s, h) => s + h.tabla.filas.length, 0)), tono: 'rojo' },
      { etiqueta: 'Hojas', valor: nf.format(hojas.length), tono: 'neutro' },
    ],
    columnas: visibles.nombres,
    filas: filas.slice(0, 6).map((f) => visibles.idx.map((i) => String(f[i] || '').replace(/\s+/g, ' ').trim().slice(0, 42))),
    nota: `La tabla muestra ${Math.min(6, filas.length)} filas de ${principal.nombre || 'la primera hoja'}. El texto completo está en la base. Sacrificio, plan y despacho de la planta siguen saliendo de SIRT.`,
    sugerencias: ['¿Qué archivos tienes en memoria?'],
  });
}

function explicarProsa(doc, tipo, guardado, coinciden) {
  const lineas = String(doc.texto || '').split('\n').map(limpiarLineaArchivo).filter((l) => l.length > 1);
  const muestra = (coinciden.length ? coinciden : lineas).slice(0, 12);
  const imagen = tipo === 'Imagen';
  const presentacion = imagen ? `Es una imagen${guardado}` : `Es un ${tipo}${guardado}`;
  const sigue = imagen
    ? 'Esto es el texto que pude leer. Si la foto es de una pantalla, la lectura puede quedar incompleta.'
    : 'Esto es el texto que quedó en la base.';
  const base = presentacion.trimEnd();
  const parrafos = [`${base}${base.endsWith('.') ? ' ' : '. '}${sigue}`];
  if (!muestra.length) parrafos.push('No salió texto legible.');
  else parrafos.push(...muestra.map((l) => l.slice(0, 280)));
  if (!coinciden.length && lineas.length > muestra.length) parrafos.push(`Se muestran ${muestra.length} de ${lineas.length} líneas.`);
  return respuesta({
    tipo: 'archivo',
    titulo: imagen ? `Qué se lee en ${doc.nombre}` : `Qué contiene ${doc.nombre}`,
    parrafos,
    cifras: [
      { etiqueta: 'Formato', valor: tipo, tono: 'verde' },
      { etiqueta: 'Caracteres leídos', valor: nf.format(doc.caracteres || lineas.join('').length), tono: 'rojo' },
    ],
    nota: doc.recorte ? 'El archivo trae más texto y guardé hasta el tope.' : 'Sacrificio, plan y despacho de la planta siguen saliendo de SIRT.',
    sugerencias: ['¿Qué archivos tienes en memoria?'],
  });
}

function resolver(pregunta, contexto = {}) {
  const texto = String(pregunta || '').trim();
  const t = normalizar(texto);
  if (!t) return ayuda();
  if (esListadoArchivos(t)) return listarArchivos();
  const estudio = obtenerEstudio();
  if (!estudio) return sinEstudio();
  if (/\b(precio|precios|factura|facturas|cartera|nomina|sueldo|empleado|empleados|costo de transporte)\b/.test(t)) {
    return fueraDeAlcance();
  }
  if (/^(ayuda|que puedes|que sabes|como te pregunto)\b/.test(t) || /que puedes consultar|que puedo preguntar/.test(t)) {
    return ayuda();
  }
  const ensenanza = extraerEnsenanza(texto);
  if (ensenanza) {
    return recordar(ensenanza).then((regla) => respuesta({
      tipo: 'memoria',
      titulo: 'Quedó en la memoria del agente',
      parrafos: [
        regla.texto,
        'La voy a usar cuando una consulta tenga que ver con eso. Las cifras de la planta siguen saliendo de SIRT y se actualizan solas.',
      ],
      sugerencias: ['¿Qué reglas tienes en memoria?', '¿Cómo va la operación de hoy?'],
    }));
  }
  if (/\b(que reglas|reglas que|que has aprendido|que recuerdas|que tienes en memoria|reglas tienes)\b/.test(t)) {
    return reglasGuardadas();
  }

  if (esPreguntaDeArchivo(t, { adjunto: !!contexto.documento })) {
    const doc = documentoDeLaPregunta(t, contexto.documento);
    if (doc) return explicarDocumento(doc, t);
    return sinArchivoAdjunto();
  }

  if (esDespachoClientes(t)) return explicarDespachoClientes(estudio);
  if (esSimLote(t)) return explicarSimLote(estudio, texto);
  if (esSimSalida(t)) return explicarSimSalida(estudio, texto);
  if (esSacrificioConstante(t)) return explicarSacrificioConstante(estudio, texto);

  if (esOpciones(t)) {
    const cantidad = resesDe(texto);
    if (cantidad && /\bsemana\b/.test(t)) return explicarSemanaObjetivo(estudio, cantidad);
    return explicarOpciones(estudio, cantidad);
  }

  if (/\bmanana\b/.test(t) && /\b(cava|inventario|despach|sale|salen|ocup|simul|proyect|queda|quedan)\b/.test(t)) {
    return explicarManana(estudio);
  }

  if (esCapacidad(t)) return explicarCapacidad(estudio);

  const periodo = periodoDe(texto, estudio);
  const encontrados = buscarClientes(texto, estudio.clientes);
  const objetivo = diasObjetivoDe(texto);
  const cantidad = resesDe(texto);
  const esSimulacion = /\b(si hoy|si manana|que pasa si|como seria|como quedaria|proyecta|simula|escenario)\b/.test(t)
    || (objetivo != null && /\b(despach|frio|almacen|sacrif|reses|canales|medias)\b/.test(t))
    || (cantidad && /\b(si|proyect|sacrific|despach)\b/.test(t) && /\b(reses|animales|cabezas|canales|medias)\b/.test(t));

  if (esSimulacion) return simular({ estudio, periodo, encontrados, objetivo, cantidad, texto });
  if (/\bcompar/.test(t)) return comparar(encontrados, periodo, estudio);
  if (esRanking(t, encontrados)) return ranking(t, periodo, estudio);
  if (/\b(mejorar|mejora|reducir|bajar los dias|menos dias|optimiz)\b/.test(t)) return mejorar(estudio, periodo);
  if (/\b(plan de faena|plan de la|programad|predestin|previsto|se cumple el plan|cumpliendo el plan)\b/.test(t) || (/\bplan\b/.test(t) && /\b(faena|sacrif|operacion|hoy|semana|mes)\b/.test(t))) {
    return plan(estudio, periodo);
  }
  if (encontrados.length > 1 && encontrados[0].puntaje - encontrados[1].puntaje < 8 && encontrados[0].puntaje < 96) {
    return aclarar(encontrados);
  }
  if (encontrados.length >= 1 && encontrados[0].puntaje >= 70) {
    return ficha(encontrados[0].cliente, periodo, estudio);
  }
  if (/\b(cava|inventario|almacen|en frio)\b/.test(t) && /\b(ahora|actual|hoy|hay|queda|tiene|cuanto)\b/.test(t)) {
    return inventario(estudio);
  }
  if (esPromedioMensual(t)) return explicarMeses(estudio, t);
  if (esConsultaDeAnio(t)) {
    return resumen(estudio, { desde: estudio.periodo.desde, hasta: estudio.periodo.hasta, etiqueta: '2026' });
  }
  if (/\b(operacion|resumen|como va|como va el|como esta|como ha|relacion|frente al despacho|sacrificio y despacho)\b/.test(t) || periodo.etiqueta !== '2026') {
    return resumen(estudio, periodo);
  }
  if (encontrados.length === 1) return ficha(encontrados[0].cliente, periodo, estudio);
  return respuesta({
    tipo: 'ayuda',
    titulo: 'No ubiqué esa consulta en los clientes ni en un periodo',
    parrafos: [
      'Puedo responder por la operación de sacrificio, almacenamiento y despacho, o por el nombre de un cliente de 2026.',
      'Prueba con el apellido, la razón social, un mes, o una proyección de reses.',
    ],
    sugerencias: [
      '¿Cómo va la operación de 2026?',
      '¿Cómo se ha comportado Olímpica?',
      'Si hoy se sacrifican 400 reses, ¿cuándo se despachan?',
    ],
  });
}

function canalesSimDe(texto) {
  const t = normalizar(texto);
  const canales = t.match(/(\d[\d\.]*)\s*canales/);
  if (canales) return Number(String(canales[1]).replace(/\./g, ''));
  const medias = t.match(/(\d[\d\.]*)\s*medias/);
  if (medias) return Number(String(medias[1]).replace(/\./g, '')) / 2;
  const reses = t.match(/(\d[\d\.]*)\s*(reses|animales|cabezas)/);
  if (reses) return Number(String(reses[1]).replace(/\./g, ''));
  return null;
}

function demoraDe(texto) {
  const t = normalizar(texto);
  const m = t.match(/(\d+)\s*dias?/);
  if (m && /\b(demora|demoran|demoras|tardan|tarda|tardar|permanec|quedan|frio|almacen)/.test(t)) return Math.max(1, Number(m[1]));
  return null;
}

function esDespachoClientes(t) {
  if (/\b(quien|a quien|que cliente|que clientes)\b/.test(t) && /\b(despach|puede salir|pueden salir|sale|salen)\b/.test(t)) return true;
  if (/\b(no se (le )?puede|no cumplen|no cumple|no apt|bloquead)\b/.test(t) && /\b(despach|frio|dia)\b/.test(t)) return true;
  if (/\b(aptas|aptos|pueden despachar|puede despachar)\b/.test(t) && /\b(cliente|hoy|cava)\b/.test(t)) return true;
  return false;
}

function esSimSalida(t) {
  if (/\b(si despacho|si salen|si saco|si sale|despacho las aptas|despacho lo apto|sale lo apto)\b/.test(t)) return true;
  if (/\b(simula|simul|escenario)\b/.test(t) && /\b(despach|salida|salen)\b/.test(t)) return true;
  return false;
}

function esSimLote(t) {
  if (/\b(si entro|si entran|si pongo|si meto|lote de|lote hipot)\b/.test(t) && /\b(canal|reses|medias)\b/.test(t)) return true;
  if (/\b(demoran|demora|tardan)\b/.test(t) && /\b(canal|reses|dias)\b/.test(t) && /\b(si |como queda|semana|cava)\b/.test(t)) return true;
  return false;
}

function esSacrificioConstante(t) {
  if (/\b(sacrificio|faena)\b/.test(t) && /\b(constante|sostenible|alto constante|estable)\b/.test(t)) return true;
  if (/\b(manejar|manejo|como deberia)\b/.test(t) && /\b(salida|salidas|despach|almacen)\b/.test(t) && /\b(semana|constante|alto)\b/.test(t)) return true;
  return false;
}

function explicarDespachoClientes(estudio) {
  const tabla = tablaDespachoClientes(estudio);
  if (!tabla.clientes.length) {
    return respuesta({
      tipo: 'simulacion',
      titulo: 'No hay clientes en el inventario abierto',
      parrafos: ['Hay que actualizar el estudio para leer quién tiene medias en cava.'],
    });
  }
  const aptos = tabla.aptos.slice(0, 12);
  const bloqueados = tabla.bloqueados.slice(0, 8);
  const parrafos = [
    `En cava hay ${fCanal(tabla.ocupadas)} canales operativos. Aptas para despachar esta noche (ya cumplieron el día mínimo): ${fCanal(tabla.aptas)} canales. Frescas de hoy, que no se pueden despachar: ${fCanal(tabla.frescas)} canales.`,
    aptos.length
      ? `Se puede despachar de: ${aptos.map((c) => `${c.nombre} (${fCanal(c.canalesAptas)} aptas, ${c.diasEnCava == null ? 'sin días' : `${fD(c.diasEnCava)} días`})`).join('; ')}.`
      : 'Ningún cliente tiene medias aptas todavía.',
  ];
  if (bloqueados.length) {
    parrafos.push(`No se puede despachar todavía (no cumplen el día de frío): ${bloqueados.map((c) => `${c.nombre} (${fCanal(c.canalesFrescas)} frescas)`).join('; ')}.`);
  }
  parrafos.push('El espacio que se cuenta para sacrificar hoy sigue siendo solo lo programado en SIRT, salvo que simules una salida de esas aptas.');
  return respuesta({
    tipo: 'simulacion',
    titulo: 'Quién puede despachar hoy',
    parrafos,
    cifras: [
      { etiqueta: 'Aptas', valor: fCanal(tabla.aptas), tono: 'verde' },
      { etiqueta: 'Frescas (no salen)', valor: fCanal(tabla.frescas), tono: 'rojo' },
      { etiqueta: 'Ocupadas', valor: fCanal(tabla.ocupadas), tono: 'amar' },
      { etiqueta: 'Programado hoy', valor: fCanal(tabla.programadoCanales), tono: 'neutro' },
    ],
    columnas: ['Cliente', 'En cava', 'Aptas', 'Frescas', 'Días', 'Programadas'],
    filas: tabla.clientes.slice(0, 20).map((c) => [
      c.nombre,
      fCanal(c.canales),
      fCanal(c.canalesAptas),
      fCanal(c.canalesFrescas),
      c.diasEnCava == null ? '—' : fD(c.diasEnCava),
      c.programadasHoy ? fN(c.programadasHoy) : '—',
    ]),
    recomendacion: tabla.aptas > 0
      ? `Coordinar la salida de hasta ${fCanal(tabla.aptas)} canales aptas. Las frescas esperan como pronto a mañana en la noche.`
      : 'Hoy no hay producto apto: no se puede liberar cupo por despacho hasta que cumpla el día mínimo.',
    sugerencias: [
      'Si despacho las aptas, ¿cuántas reses puedo sacrificar?',
      '¿Cómo manejo salidas para un sacrificio alto constante?',
    ],
  });
}

function explicarSimSalida(estudio, texto) {
  const t = normalizar(texto);
  const usarAptas = /\b(aptas|apto|lo apto|todas las aptas)\b/.test(t) || canalesSimDe(texto) == null;
  const salidaCanales = usarAptas ? null : canalesSimDe(texto);
  const sim = simularSalida(estudio, { usarAptas, salidaCanales });
  const parrafos = [
    `Inventario operativo: ${fCanal(sim.ocupadas)} canales. Aptas (sí se pueden despachar): ${fCanal(sim.aptas)}. Frescas (no cumplen el día de frío): ${fCanal(sim.frescas)}.`,
    `En este escenario salen ${fCanal(sim.salida)} canales${usarAptas ? ' (todas las aptas)' : ''}. Quedan ${fCanal(sim.quedan)} ocupados y caben ${fN(sim.caben)} reses para sacrificar hoy.`,
    sim.planHoy
      ? (sim.planCabe
        ? `El plan de hoy (${fN(sim.planHoy)} reses) cabe con esa salida.`
        : `El plan de hoy (${fN(sim.planHoy)} reses) no cabe: sobran ${fN(sim.sobranPlan)} frente a ese cupo.`)
      : 'No hay plan cerrado de faena para hoy en los datos.',
  ];
  if (sim.bloqueados.length) {
    parrafos.push(`No se despacha lo fresco: ${sim.bloqueados.slice(0, 5).map((c) => `${c.nombre} (${fCanal(c.canalesFrescas)})`).join('; ')}.`);
  }
  const sost = sim.despachoSostenible;
  parrafos.push(`Si esa salida se cumple y cada noche sale el lote del día anterior (también el domingo), un sacrificio alto constante ronda ${fN(sost.diario)} reses/día (${fN(sost.totalSemana)} en la semana de faena, sin contar domingo: ese día no hay sacrificio ni plan).`);
  return respuesta({
    tipo: 'simulacion',
    titulo: `Si salen ${fCanal(sim.salida)} canales`,
    parrafos,
    cifras: [
      { etiqueta: 'Salen', valor: fCanal(sim.salida), tono: 'verde' },
      { etiqueta: 'Caben para sacrificar', valor: fN(sim.caben), tono: 'rojo' },
      { etiqueta: 'Quedan en cava', valor: fCanal(sim.quedan), tono: 'amar' },
      { etiqueta: 'Constante/día', valor: fN(sost.diario), tono: 'neutro' },
    ],
    columnas: ['Día', 'Sale', 'Caben', 'Sacrificio simulado'],
    filas: (sim.semana || []).map((d) => [
      `${d.nombre} ${fechaCorta(d.fecha)}`,
      fCanal(d.sale),
      fN(d.caben),
      fN(d.sacrificio),
    ]),
    nota: 'Las frescas de hoy no salen en este escenario. Cava 7 no suma cupo. Oreo es solo contingencia.',
    recomendacion: `Despachar ${fCanal(sim.salida)} canales aptas y armar el plan hasta ${fN(sim.caben)} reses. Para mantener el ritmo, la noche siguiente tiene que salir ese lote.`,
    sugerencias: [
      '¿A quién se puede despachar hoy y a quién no?',
      '¿Cómo manejo salidas para un sacrificio alto constante?',
    ],
  });
}

function explicarSimLote(estudio, texto) {
  const lote = canalesSimDe(texto) ?? 0;
  const demora = demoraDe(texto) || 1;
  const sim = simularOperacion(estudio, {
    loteCanales: lote,
    demoraDias: demora,
    usarAptas: true,
  });
  if (sim.error) {
    return respuesta({ tipo: 'simulacion', titulo: 'No se pudo simular', parrafos: [sim.error] });
  }
  const parrafos = [
    `Escenario: entran ${fCanal(sim.lote)} canales el ${fechaCorta(sim.entra)}. Con el mínimo de 1 día saldrían como pronto la noche del ${fechaCorta(sim.salidaMinima)}. Con ${fN(sim.demora)} días de demora salen el ${fechaCorta(sim.salidaConDemora)}.`,
    `Antes, si salen las aptas (${fCanal(sim.salida)} canales), caben ${fN(sim.caben)} reses hoy. El lote nuevo ocupa cupo desde hoy y no se despacha hasta cumplir la demora.`,
  ];
  return respuesta({
    tipo: 'simulacion',
    titulo: `Lote de ${fCanal(sim.lote)} canales · ${fN(sim.demora)} días`,
    parrafos,
    cifras: [
      { etiqueta: 'Entran', valor: fCanal(sim.lote), tono: 'verde' },
      { etiqueta: 'Demora', valor: `${fN(sim.demora)} días`, tono: 'amar' },
      { etiqueta: 'Salida con demora', valor: fechaCorta(sim.salidaConDemora), tono: 'rojo' },
      { etiqueta: 'Caben hoy tras aptas', valor: fN(sim.caben), tono: 'neutro' },
    ],
    columnas: ['Día', 'Sale', 'Sale del lote', 'Caben'],
    filas: (sim.impacto || []).map((d) => [
      `${d.nombre} ${fechaCorta(d.fecha)}`,
      fCanal(d.sale),
      fCanal(d.saleLote),
      fN(d.caben),
    ]),
    nota: 'No se inventa hora de pistoleo ni de camión: solo el día en que el lote ya puede salir.',
    recomendacion: demora === 1
      ? `Con demora mínima, el lote sale la noche del ${fechaCorta(sim.salidaMinima)}. Ese día hay que tener despacho listo para no acumular tres jornadas.`
      : `Con ${fN(demora)} días el lote ocupa cava más tiempo: el sacrificio de esos días debe bajar o el despacho de lo demás debe subir para no pasar las ${fN(sim.operativa)} canales.`,
    sugerencias: [
      'Si despacho las aptas, ¿cuántas reses puedo sacrificar?',
      '¿Cómo manejo salidas para un sacrificio alto constante?',
    ],
  });
}

function explicarSacrificioConstante(estudio, texto) {
  const cantidad = resesDe(texto);
  if (cantidad && /\bsemana\b/.test(normalizar(texto))) {
    return explicarSemanaObjetivo(estudio, cantidad);
  }
  const sim = simularSalida(estudio, { usarAptas: true });
  const sost = sim.despachoSostenible;
  const parrafos = [
    `Partiendo del inventario de hoy (${fCanal(sim.ocupadas)} canales) y sacando las aptas (${fCanal(sim.salida)}), quedan ${fCanal(sim.quedan)}. Con salida nocturna del lote anterior, el sacrificio alto constante que cabe es ${fN(sost.diario)} reses al día (${fN(sost.totalSemana)} en la semana de faena).`,
    `Tope si solo conviven dos jornadas: ${fN(sost.topeNoche)} reses/día. Tope con el frío observado de ${fD(sim.diasFrio)} días: ${fN(sost.topeFrio)} reses/día. Se usa el menor.`,
    sost.debenSalirAntes > 0
      ? `Para arrancar ese ritmo hay que sacar además ${fN(sost.debenSalirAntes)} canales de lo que sigue ocupando después de las aptas.`
      : 'Con las aptas ya hay margen para arrancar ese ritmo el próximo día de faena.',
    'Manejo: cada noche despachar el lote del día anterior; no dejar frescas sin programar al día siguiente; Cava 7 solo para mover; Oreo no cuenta como cupo de plan.',
  ];
  if (sim.aptos.length) {
    parrafos.push(`Priorizar salida de: ${sim.aptos.slice(0, 6).map((c) => `${c.nombre} (${fCanal(c.canalesAptas)})`).join('; ')}.`);
  }
  return respuesta({
    tipo: 'simulacion',
    titulo: 'Sacrificio alto constante',
    parrafos,
    cifras: [
      { etiqueta: 'Reses/día sostenibles', valor: fN(sost.diario), tono: 'verde' },
      { etiqueta: 'Semana de faena', valor: fN(sost.totalSemana), tono: 'rojo' },
      { etiqueta: 'Sacar aptas hoy', valor: fCanal(sim.salida), tono: 'amar' },
      { etiqueta: 'Extra antes de arrancar', valor: fN(sost.debenSalirAntes), tono: 'neutro' },
    ],
    columnas: ['Día', 'Reses', 'Medias', 'Despacho de esa noche'],
    filas: (sost.fechas || []).map((f) => [
      `${f.nombre} ${fechaCorta(f.fecha)}`,
      fN(f.reses),
      fN(f.medias),
      fN(f.despachoNoche),
    ]),
    nota: sost.nota,
    recomendacion: `Armar el plan cerca de ${fN(sost.diario)} reses por día de faena, sacar las aptas hoy y programar cada noche la salida del lote anterior.`,
    sugerencias: [
      '¿A quién se puede despachar hoy y a quién no?',
      'Si quiero sacrificar 2500 reses la próxima semana, ¿cómo debería funcionar?',
    ],
  });
}

function esOpciones(t) {
  if (/\b(opcion|opciones|solucion|soluciones|que debo|que no debo|que deberia|que no deberia|a quien aviso|a que cliente|notificar|avisar)\b/.test(t)) return true;
  if (/\b(cuantas|cuantos|cuanto)\b/.test(t) && /\b(sacrif|faen|caben|cabe|puedo)\b/.test(t)) return true;
  if (/\b(semana|pronostico)\b/.test(t) && /\b(sacrif|despach|cava|operacion)\b/.test(t)) return true;
  if (/\b(a que hora|que hora)\b/.test(t) && /\b(sacrif|empiez|empezar|faena)\b/.test(t)) return true;
  if (/\b(espacio|cupo|desposte)\b/.test(t)) return true;
  if (/\b(como se deberia|como deberia)\b/.test(t) && /\b(despach|sacrif|cava|operacion)\b/.test(t)) return true;
  return false;
}

function ventanaHoras(estudio) {
  const horas = (estudio.horas || []).filter((h) => h.reses > 0);
  const total = horas.reduce((s, h) => s + h.reses, 0);
  const principales = horas.filter((h) => h.reses >= total * 0.05).sort((a, b) => a.hora - b.hora);
  if (!principales.length) return 'La hora para empezar hoy no está en los datos. Depende de que salga el despacho que libera el cupo.';
  const desde = String(principales[0].hora).padStart(2, '0');
  const hasta = String(principales[principales.length - 1].hora).padStart(2, '0');
  return `La insensibilización registrada en 2026 se concentra de las ${desde}:00 a las ${hasta}:00. La hora de hoy no está guardada: el sacrificio por encima de lo que ya cabe empieza cuando hayan salido las medias que liberan ese cupo.`;
}

function fechasDeFaena(estudio, hoy) {
  const cuenta = Array(7).fill(0);
  const suma = Array(7).fill(0);
  for (const d of estudio.dias || []) {
    if (!d.reses) continue;
    const i = dow(d.dia);
    cuenta[i] += 1;
    suma[i] += d.reses;
  }
  const hastaLunes = ((8 - dow(hoy)) % 7) || 7;
  const lunes = sumarDias(hoy, hastaLunes);
  const fechas = [];
  for (let i = 0; i < 6; i += 1) {
    const fecha = sumarDias(lunes, i);
    const indice = dow(fecha);
    if (indice === 0) continue; // domingo: no hay faena
    const promedio = cuenta[indice] ? Math.round(suma[indice] / cuenta[indice]) : 0;
    if (promedio >= 80) fechas.push({ fecha, nombre: DIAS[indice], promedio });
  }
  return fechas.length ? fechas : [0, 1, 2, 3, 4, 5].map((i) => {
    const fecha = sumarDias(lunes, i);
    return { fecha, nombre: DIAS[dow(fecha)], promedio: 0 };
  }).filter((f) => dow(f.fecha) !== 0);
}

function repartirReses(total, n) {
  const base = Math.floor(total / n);
  const extra = total % n;
  return Array.from({ length: n }, (_, i) => base + (i < extra ? 1 : 0));
}

function explicarSemanaObjetivo(estudio, cantidad) {
  const esp = estudio.espacio;
  const cap = esp?.operativa || calcularCapacidad(estudio).operativa;
  const ocupadas = esp?.ocupadas ?? calcularCapacidad(estudio).ocupadas;
  const diasFrio = Number(estudio.planta?.diasPromedio) || 2.65;
  const total = cantidad.unidad === 'medias' ? Math.round(cantidad.cantidad / 2) : cantidad.cantidad;
  const fechas = fechasDeFaena(estudio, estudio.hoy);
  const partes = repartirReses(total, fechas.length);
  const diario = Math.max(...partes);
  const cupoConSalidaNocturna = Math.floor(cap / 2);
  const cupoConFrioObservado = Math.floor(cap / diasFrio);
  const debenSalirAntes = Math.max(0, Math.ceil(ocupadas + partes[0] - cap));
  const stockAlEntrar = ocupadas - debenSalirAntes;
  const programadoSemana = (esp?.porDia || []).filter((d) => d.dia >= fechas[0].fecha && d.dia <= fechas[fechas.length - 1].fecha)
    .reduce((s, d) => s + d.medias, 0);
  const avisos = (esp?.avisar || []).slice(0, 4).map((c) => `${c.nombre} (${fN(c.medias)} medias desde el ${fechaCorta(c.desde)})`);
  const siguiente = sumarDias(fechas[fechas.length - 1].fecha, 2);
  const parrafos = [
    `${fN(total)} reses en la semana del ${fechaCorta(fechas[0].fecha)} al ${fechaCorta(fechas[fechas.length - 1].fecha)} son ${fN(diario)} reses en el día más alto, repartidas en ${fN(fechas.length)} días en los que la planta sí faena. Cada res es 1 canal y 2 medias.`,
    `A favor: con la salida de cada noche, en cava conviven el día anterior y el día que entra. ${fN(diario)} más ${fN(diario)} son ${fN(diario * 2)} canales, y la capacidad operativa es ${fN(cap)}. Cabe, y el ritmo queda por debajo de las ${fN(cupoConSalidaNocturna)} reses diarias que aguantan ese esquema. También está cerca del día observado, no es un salto inventado.`,
    `En contra: ahora hay ${fCanal(ocupadas)} canales ocupados. ${debenSalirAntes > 0 ? `Para que el primer día quepa hay que sacar antes al menos ${fN(debenSalirAntes)} canales (${fN(debenSalirAntes * 2)} medias).` : 'El primer día cabe con lo que hay libre hoy.'} Esa primera noche tiene que salir el resto de lo que hoy está en cava: el día siguiente ya carga el lote nuevo y los tres juntos no caben. En SIRT, para esa semana, ${programadoSemana ? `solo hay ${fN(programadoSemana)} ${programadoSemana === 1 ? 'media' : 'medias'} programadas` : 'no hay despacho programado'}. ${esp?.desposte?.conectada ? `Desposte aporta ${fN(esp.desposte.medias)} medias.` : 'La base de desposte no está conectada, así que esa salida no se está contando.'}`,
    `Despacho: lo sacrificado un día sale como pronto la noche siguiente. Cada noche tiene que salir el lote del día anterior, ${fN(diario)} reses, ${fN(diario * 2)} medias. Si una noche no sale, al otro día se juntan tres jornadas y se pasan las ${fN(cap)} canales. Oreo no se usa para este plan: es contingencia. Cava 7 es tránsito: las canales pueden quedarse un momento para moverlas de un lado a otro, y no suma cupo.`,
    `Para repetir un número parecido la semana del ${fechaCorta(siguiente)}, la cava no puede cerrar llena. Tiene que amanecer con una sola jornada, cerca de ${fN(diario)} canales. Con el frío observado de ${fD(diasFrio)} días, ${fN(diario)} reses al día ocupan ${fCanal(diario * diasFrio)} canales y dejan poco margen: ${fN(cupoConFrioObservado)} reses al día es el tope si el producto se queda ese tiempo. Pasarse de ahí una semana llena la cava y la siguiente no puede arrancar igual.`,
  ];
  if (avisos.length) {
    parrafos.push(`El almacenamiento de hoy lo ocupan clientes que ya pueden salir y no tienen esa programación. Para liberar el arranque hay que coordinar primero a ${avisos.join('; ')}.`);
  }
  parrafos.push(ventanaHoras(estudio));
  const filas = fechas.map((f, i) => [
    `${f.nombre} ${fechaCorta(f.fecha)}`,
    fN(partes[i]),
    fN(partes[i] * 2),
    i === 0 ? `Antes, ${fN(debenSalirAntes)} canales. Esa noche, el resto de lo que hay hoy.` : `El lote del ${fechas[i - 1].nombre}, ${fN(partes[i - 1])} reses`,
  ]);
  return respuesta({
    tipo: 'simulacion',
    titulo: `${fN(total)} reses en la semana del ${fechaCorta(fechas[0].fecha)}`,
    parrafos,
    cifras: [
      { etiqueta: 'Reses en el día más alto', valor: fN(diario), tono: 'verde' },
      { etiqueta: 'Canales a sacar antes', valor: fN(debenSalirAntes), tono: 'rojo' },
      { etiqueta: 'Ocupan dos jornadas', valor: fN(diario * 2), tono: 'amar' },
      { etiqueta: 'Capacidad operativa', valor: fN(cap), tono: 'neutro' },
    ],
    columnas: ['Día', 'Reses', 'Medias', 'Despacho de esa noche'],
    filas,
    nota: `Al entrar el lunes quedarían ${fCanal(stockAlEntrar)} canales de lo que hay hoy más las reses nuevas. El despacho de la semana no está programado en SIRT: es la condición para que el número quepa y se pueda repetir.`,
    recomendacion: `Repartir las ${fN(total)} reses en los ${fN(fechas.length)} días de faena, sacar al menos ${fN(debenSalirAntes)} canales antes del ${fechaCorta(fechas[0].fecha)} y, cada noche, despachar la jornada anterior. No sacrificar las ${fN(total)} en menos días ni dejar el producto los ${fD(diasFrio)} días observados: la semana siguiente se queda sin cupo.`,
    sugerencias: ['¿A qué cliente hay que avisar para que despache?', '¿Cuántas reses caben hoy si sale lo programado?'],
  });
}

function explicarOpciones(estudio, cantidad) {
  const esp = estudio.espacio;
  if (!esp) {
    return respuesta({
      tipo: 'simulacion',
      titulo: 'Todavía no está el cálculo de espacio',
      parrafos: ['Hay que actualizar el estudio para cruzar el inventario con lo programado para despacho.'],
    });
  }
  const pedidas = cantidad?.unidad === 'medias' ? cantidad.cantidad / 2 : cantidad?.cantidad;
  const planHoy = (estudio.dias || []).find((d) => d.dia === estudio.hoy)?.programadas || 0;
  const tipico = Math.round((estudio.planta?.reses || 0) / (estudio.planta?.diasConFaena || 1));
  const faltan = pedidas != null ? Math.max(0, pedidas - esp.caben) : Math.max(0, planHoy - esp.caben);
  const referencia = pedidas != null ? pedidas : planHoy;
  const parrafos = [
    `En las cavas operativas hay ${fCanal(esp.ocupadas)} canales. Lo registrado para salir hoy son ${fN(esp.programadoMedias)} medias, ${fCanal(esp.programadoCanales)} canales. ${esp.desposte?.conectada ? `A desposte salen ${fN(esp.desposte.medias)} medias.` : esp.desposte?.motivo || 'La base de desposte no está conectada.'}`,
    `Por eso el espacio que se puede contar hoy es ese. Si sale lo programado${esp.desposte?.conectada ? ' y lo de desposte' : ''}, quedan ${fCanal(esp.quedan)} canales ocupados y caben ${fN(esp.caben)} reses. Si esa salida no se hace, caben ${fN(esp.cabenSinSalida)}. Las medias que ya cumplieron el día mínimo pueden salir, pero no se cuentan como espacio hasta que estén programadas o pasen a desposte.`,
  ];
  if (pedidas != null) {
    parrafos.push(pedidas <= esp.caben
      ? `${fCanal(pedidas)} reses caben hoy si sale lo registrado.`
      : `${fCanal(pedidas)} reses no caben con lo registrado. Faltan ${fCanal(faltan)} canales, ${fN(faltan * 2)} medias más por sacar, además de las ${fN(esp.programadoMedias)} ya programadas.`);
  } else if (planHoy) {
    parrafos.push(planHoy <= esp.caben
      ? `El plan de hoy, ${fN(planHoy)} reses, cabe si sale lo programado.`
      : `El plan de hoy, ${fN(planHoy)} reses, no cabe si solo sale lo programado. Sobran ${fN(planHoy - esp.caben)} reses frente a ese cupo. Sin la salida registrada, el plan tampoco cabe: el cupo bajaría a ${fN(esp.cabenSinSalida)}.`);
  }
  const avisos = (esp.avisar || []).slice(0, 5).map((c) => {
    const extra = c.programadasHoy
      ? `, ${fN(c.programadasHoy)} ya programadas hoy`
      : ', sin programación de salida hoy';
    return `${c.nombre} (${fN(c.medias)} medias desde el ${fechaCorta(c.desde)}${extra})`;
  });
  if (avisos.length) {
    parrafos.push(`Para liberar más espacio hay que avisar a quien ya tiene canales en frío y no las está sacando: ${avisos.join('; ')}.`);
  }
  parrafos.push(ventanaHoras(estudio));
  const manana = esp.semana?.[1];
  if (manana) {
    parrafos.push(manana.caben > 0
      ? `Si hoy se sacrifican las ${fN(esp.caben)} que caben, mañana ${fechaCorta(manana.fecha)} el cupo registrado queda en ${fN(manana.caben)} reses, porque lo de hoy no sale hasta mañana en la noche y el despacho programado de ese día es ${fCanal(manana.sale)} canales.`
      : `Si hoy se llena el cupo, mañana ${fechaCorta(manana.fecha)} no hay espacio contable: no hay despacho programado que vuelva a abrir cava. No se puede repetir el mismo sacrificio al día siguiente sin una salida nueva.`);
  }
  const filas = (esp.semana || []).map((d) => [
    fechaCorta(d.fecha),
    d.plan ? fN(d.plan) : 'Sin plan',
    fCanal(d.sale),
    fN(d.caben),
  ]);
  return respuesta({
    tipo: 'simulacion',
    titulo: pedidas != null ? `Opciones para ${fCanal(pedidas)} reses` : 'Opciones para la operación de hoy',
    parrafos,
    cifras: [
      { etiqueta: 'Caben si sale lo registrado', valor: fN(esp.caben), tono: 'verde' },
      { etiqueta: 'Caben si no sale', valor: fN(esp.cabenSinSalida), tono: 'rojo' },
      { etiqueta: 'Programadas para salir', valor: fN(esp.programadoMedias), tono: 'amar' },
      { etiqueta: 'Desposte', valor: esp.desposte?.conectada ? fN(esp.desposte.medias) : 'Sin base', tono: 'neutro' },
    ],
    columnas: ['Día', 'Plan', 'Sale registrado', 'Caben'],
    filas,
    nota: 'El cupo de cada día siguiente supone que hoy se sacrificó lo que cabía y que solo sale lo que está programado. Oreo no entra en ese cupo.',
    recomendacion: referencia && referencia > esp.caben
      ? `No sacrificar ${fCanal(referencia)} reses con el despacho que hay registrado. El número que sí cabe es ${fN(esp.caben)}, y solo después de que salgan las ${fN(esp.programadoMedias)} medias programadas. Para subir de ahí, primero tiene que salir producto de los clientes que lo tienen en cava.`
      : `Sacrificar hasta ${fN(esp.caben)} reses, después de que salgan las ${fN(esp.programadoMedias)} medias programadas. No contar como libres las canales que siguen en cava sin programación.`,
    sugerencias: ['¿A qué cliente hay que avisar para que despache?', '¿Cómo queda la semana si se sacrifica lo que cabe?'],
  });
}

function esCapacidad(t) {
  if (/\b(capacidad|capacidades|oreo|contingencia)\b/.test(t)) return true;
  if (/\b(a que hora|que horas|horario|en que horas|a que horas)\b/.test(t)) return true;
  if (/\b(como deberia|como se deberia|cuando se deberia)\b/.test(t) && /\b(despach|sacrific)\b/.test(t)) return true;
  return /\b(cuantas|cuantos|cuanto)\b/.test(t) && /\b(caben|cabe|puedo|puede|capacidad|almacen)\b/.test(t);
}

function horaTxt(hora) {
  return `${String(hora).padStart(2, '0')}:00`;
}

function explicarCapacidad(estudio) {
  const cap = calcularCapacidad(estudio);
  const habitual = diaHabitual(estudio.planta.semana);
  const ocupadas = Math.round(cap.ocupadas * 10) / 10;
  const libre = Math.round(cap.libre * 10) / 10;
  const parrafos = [
    `La tabla de canales deja ${fN(cap.operativa)} en capacidad operativa: cavas 1, 2, 3, 4, 5, 6A, 6B, 8, 9 y 10. Oreo suma ${fN(cap.contingencia)} y es solo contingencia. Cava 7 es de tránsito, con espacio para ${fN(cap.excluida)} canales que pueden quedarse un momento mientras se mueven de un lado a otro. Ese inventario se muestra y no se suma a la capacidad operativa ni a Oreo.`,
    textoInventarioReal(estudio, cap, ocupadas, libre),
  ];
  if (cap.dias && cap.faenaConFrioObservado != null) {
    parrafos.push(`Con el frío observado de ${fD(cap.dias)} días, la faena que llena esas ${fN(cap.operativa)} canales sin pasarlas es ${fN(cap.faenaConFrioObservado)} reses al día. Si todo saliera en el mínimo de 1 día, la noche siguiente, el tope de la capacidad operativa sería ${fN(cap.faenaMinimoUnDia)} reses al día. Sumando Oreo, con el mismo frío observado, el tope sube a ${fN(cap.faenaConContingencia)} reses al día.`);
  }
  if (cap.diaTipico) {
    parrafos.push(`Un día con faena en 2026 promedia ${fN(cap.diaTipico)} reses. Ese es el ritmo registrado, no una meta.`);
  }
  const horas = (cap.horas || []).filter((h) => h.reses > 0);
  if (horas.length) {
    const totalHoras = horas.reduce((s, h) => s + h.reses, 0);
    const pico = [...horas].sort((a, b) => b.reses - a.reses)[0];
    const principales = horas
      .filter((h) => h.reses >= totalHoras * 0.05)
      .sort((a, b) => a.hora - b.hora);
    const lista = (principales.length ? principales : [pico])
      .map((h) => `${horaTxt(h.hora)} (${fN(h.reses)} reses)`)
      .join(', ');
    parrafos.push(`La hora de insensibilización con más reses en 2026 es las ${horaTxt(pico.hora)}, con ${fN(pico.reses)}. Las horas que concentran al menos el 5% del año son ${lista}. Eso es lo registrado; la tabla de cavas no trae un turno. El despacho no tiene hora en esos datos: lo más pronto es la noche del día siguiente.`);
  } else {
    parrafos.push('Esta lectura todavía no trae la hora de insensibilización. La tabla de cavas no define un horario de despacho; la salida más temprana es la noche del día siguiente.');
  }
  if (habitual) {
    parrafos.push(`El día con más salidas de cava registradas es el ${habitual.nombre}, con ${fN(habitual.salidas)} medias.`);
  }
  const hoy = (estudio.dias || []).find((d) => d.dia === estudio.hoy);
  let recomendacion = `Despachar como pronto la noche del día siguiente y no pasar de ${fN(cap.faenaConFrioObservado || cap.faenaMinimoUnDia)} reses al día si se quiere permanecer en las ${fN(cap.operativa)} canales operativas con el frío observado.`;
  if (hoy?.programadas) {
    const faltan = hoy.programadas - Math.max(0, (hoy.reses || 0) - (hoy.emergencias || 0));
    if (faltan > 0) {
      recomendacion += ` El plan cerrado de hoy todavía tiene ${fN(faltan)} reses por sacrificar. Con ${fD(libre)} canales operativos libres, ese pendiente cabe en la cava.`;
    }
  }
  return respuesta({
    tipo: 'capacidad',
    titulo: 'Capacidad de cava y faena que cabe',
    parrafos,
    cifras: [
      { etiqueta: 'Capacidad operativa', valor: fN(cap.operativa), tono: 'verde' },
      { etiqueta: 'Contingencia Oreo', valor: fN(cap.contingencia), tono: 'amar' },
      { etiqueta: 'Faena que cabe al día', valor: fN(cap.faenaConFrioObservado || 0), tono: 'rojo' },
      { etiqueta: 'Canales libres', valor: fD(libre), tono: 'neutro' },
    ],
    columnas: ['Cava', 'Canales', 'Uso'],
    filas: cap.cavas.map((c) => [c.nombre, fN(c.canales), c.uso === 'operativa' ? 'Operativa' : c.uso === 'contingencia' ? 'Contingencia' : 'Tránsito']),
    sugerencias: ['¿Cómo va el plan de hoy?', '¿Qué hay ahora en cava?'],
    nota: 'Cava 5 cuenta como operativa, con 168 canales. Cava 7 es tránsito: las canales pueden quedarse un momento y ese inventario no se suma a la capacidad.',
    recomendacion,
  });
}

function esRanking(t, encontrados) {
  const palabras = /\b(ranking|top|quienes|quien tiene|cuales clientes|los que mas|los que menos|mas dias|menos dias|mayor almacenamiento|clientes con mas)\b/.test(t);
  if (!palabras) return false;
  if (encontrados.length === 1 && encontrados[0].puntaje >= 80 && !/\b(quienes|cuales|ranking|top|los que)\b/.test(t)) return false;
  return true;
}

function aclarar(encontrados) {
  const lista = encontrados.slice(0, 5);
  return respuesta({
    tipo: 'aclarar',
    titulo: 'Hay varios clientes parecidos',
    parrafos: ['Elige el cliente para ver cómo se ha movido en 2026.'],
    columnas: ['Cliente', 'Reses 2026'],
    filas: lista.map((r) => [r.cliente.nombre, fN(r.cliente.reses)]),
    sugerencias: lista.map((r) => `¿Cómo se ha comportado ${r.cliente.nombre}?`),
  });
}

function esPromedioMensual(t) {
  const pideMes = /\b(mes|meses|mensual|mensuales)\b/.test(t);
  const pideCifra = /\b(promedio|promedios|grafica|graficas|grafico|graficos|tabla|cada|por)\b/.test(t);
  return pideMes && pideCifra;
}

function esConsultaDeAnio(t) {
  return /\b(este ano|el ano|durante el ano|en el ano|al ano|por ano)\b/.test(t)
    || (/\b2026\b/.test(t) && /\b(reses|sacrific|faena|operacion|total|cuant)\b/.test(t));
}

function explicarMeses(estudio, t) {
  const meses = estudio.meses || [];
  const dias = estudio.dias || [];
  const conReses = meses.filter((m) => m.reses > 0);
  const promedioMes = conReses.length
    ? Math.round(conReses.reduce((s, m) => s + m.reses, 0) / conReses.length)
    : 0;
  const corte = estudio.hoy;
  const filas = meses.map((m) => {
    const clave = m.mes.slice(0, 7);
    const deFaena = dias.filter((d) => d.dia.startsWith(clave) && d.reses > 0);
    const promedioDia = deFaena.length ? Math.round(m.reses / deFaena.length) : null;
    const parcial = Boolean(corte && corte.startsWith(clave) && corte < finMes(m.mes));
    const nombre = parcial ? `${m.etiqueta} hasta el ${fechaCorta(corte)}` : m.etiqueta;
    return [nombre, fN(m.reses), promedioDia == null ? '—' : fN(promedioDia), deFaena.length ? fN(deFaena.length) : '—'];
  });
  const hoy = hoyBogota();
  const avisoCorte = corte && hoy > corte
    ? `Estos datos llegan hasta el ${fechaLarga(corte)}. Lo posterior a esa fecha no está en el estudio.`
    : `Estos datos llegan hasta el ${fechaLarga(corte)}.`;
  const pideGrafica = /\bgrafic/.test(t);
  return respuesta({
    tipo: 'resumen',
    titulo: 'Sacrificio de cada mes en 2026',
    parrafos: [
      `En los ${fN(conReses.length)} meses con faena, el promedio es ${fN(promedioMes)} reses por mes. ${avisoCorte}`,
      pideGrafica
        ? 'En el chat no se dibuja una gráfica. La tabla trae las reses de cada mes y el promedio de los días en que sí hubo faena.'
        : 'La tabla trae las reses de cada mes y el promedio de los días en que sí hubo faena.',
    ],
    cifras: [
      { etiqueta: 'Promedio por mes', valor: fN(promedioMes), tono: 'verde' },
      { etiqueta: 'Reses en 2026', valor: fN(estudio.planta?.reses || 0), tono: 'rojo' },
    ],
    columnas: ['Mes', 'Reses', 'Promedio por día de faena', 'Días de faena'],
    filas,
    nota: 'El mes que todavía no cierra entra con los días que ya están leídos, y por eso baja el promedio de los meses.',
    sugerencias: ['¿Cómo va la operación de 2026?', '¿Cuántas reses se sacrificaron hoy?'],
  });
}

function resumen(estudio, periodo) {
  const planta = sumarPlanta(estudio, periodo.desde, periodo.hasta);
  const clientesPeriodo = estudio.clientes.map((c) => ({ cliente: c, acc: sumarRango(serieDe(c.id), periodo.desde, periodo.hasta) }));
  const medias = clientesPeriodo.reduce((s, r) => s + r.acc.medias, 0);
  const despachadas = clientesPeriodo.reduce((s, r) => s + r.acc.yaDespachadas, 0);
  const enCava = clientesPeriodo.reduce((s, r) => s + r.acc.enCava, 0);
  const diasPeso = clientesPeriodo.reduce((s, r) => s + (r.acc.diasPeso || 0), 0);
  const diasSuma = clientesPeriodo.reduce((s, r) => s + (r.acc.diasSuma || 0), 0);
  const dias = diasPeso ? diasSuma / diasPeso : estudio.planta.diasPromedio;
  const cobertura = planta.reses ? Math.round((planta.salidas / (planta.reses * 2)) * 100) : 0;
  const habitual = diaHabitual(estudio.planta.semana);
  const unDia = periodo.desde === periodo.hasta;

  const cuantas = planta.reses === 1 ? '1 res' : `${fN(planta.reses)} reses`;
  const verbo = planta.reses === 1 ? 'sacrificó' : 'sacrificaron';
  const cuando = /^(hoy|ayer)/.test(periodo.etiqueta)
    ? periodo.etiqueta.charAt(0).toUpperCase() + periodo.etiqueta.slice(1)
    : `El ${periodo.etiqueta}`;
  const parrafos = [
    unDia
      ? `${cuando} se ${verbo} ${cuantas} (${fKg(planta.kgPie)} en pie). Ese mismo día salieron de cava ${fN(planta.salidas)} medias canal de lo sacrificado en 2026.`
      : `En ${periodo.etiqueta} se ${verbo} ${cuantas} en ${fN(planta.diasFaena)} días de faena, con ${fKg(planta.kgPie)} en pie y ${fKg(planta.kgCanal)} en canal.`,
    `De esas reses quedaron registradas ${fN(medias)} medias canal. Ya se despacharon ${fN(despachadas)} y ${fN(enCava)} siguen en cava. El frío de lo que ya salió promedia ${fD(dias)} días.`,
    `La salida del calendario no es el mismo lote del sacrificio del día. ${textoMinimoCava()} Con ${fD(dias)} días de almacenamiento, lo que se despacha hoy suele venir de la faena de unos ${fN(diasDeSalida(dias))} días atrás. ${habitual ? `El despacho se concentra los ${habitual.nombre}.` : ''}`,
  ];
  const avisoEmergencia = textoEmergencia(planta);
  if (avisoEmergencia) parrafos.push(avisoEmergencia);
  if (estudio.planDisponible && planta.programadas) {
    const dePlan = planta.reses - (planta.emergencias || 0);
    const dif = dePlan - planta.programadas;
    const signo = dif === 0 ? 'igual al plan' : dif > 0 ? `${fN(dif)} reses de plan por encima de lo programado` : `${fN(Math.abs(dif))} reses de plan por debajo de lo programado`;
    parrafos.push(`El plan de faena cerrado para ese periodo marca ${fN(planta.programadas)} reses. Sin contar la emergencia, lo sacrificado quedó ${signo}.`);
  }

  const top = clientesPeriodo
    .filter((r) => r.acc.reses > 0)
    .sort((a, b) => b.acc.reses - a.acc.reses)
    .slice(0, 5);

  return respuesta({
    tipo: 'resumen',
    titulo: `Operación ${periodo.etiqueta}`,
    parrafos: parrafos.map((p) => p.replace(/\s+/g, ' ').trim()),
    cifras: [
      { etiqueta: planta.reses && planta.emergencias === planta.reses ? 'Reses de emergencia' : 'Reses sacrificadas', valor: fN(planta.reses), tono: 'rojo' },
      { etiqueta: 'Días promedio en cava', valor: fD(dias), tono: 'amar' },
      { etiqueta: 'Medias despachadas', valor: fN(despachadas), tono: 'verde' },
      { etiqueta: 'Medias aún en cava', valor: fN(enCava), tono: 'neutro' },
    ],
    columnas: ['Cliente', 'Reses', 'Kg en pie'],
    filas: top.map((r) => [r.cliente.nombre, fN(r.acc.reses), fKg(r.acc.kgPie)]),
    sugerencias: [
      top[0] ? `¿Cómo se ha comportado ${top[0].cliente.nombre}?` : '¿Qué clientes tienen más días de almacenamiento?',
      '¿Qué hay ahora en cava?',
      '¿Qué clientes tienen más días de almacenamiento?',
    ],
    nota: cobertura ? `Las salidas del periodo equivalen al ${cobertura}% de dos medias por res sacrificada. Es una relación de calendario, no del mismo lote.` : '',
    recomendacion: recomendacionPlan(planta),
  });
}

function ficha(cliente, periodo, estudio) {
  const acc = sumarRango(serieDe(cliente.id), periodo.desde, periodo.hasta);
  const anual = periodo.etiqueta === '2026';
  const dias = anual ? cliente.diasPromedio : acc.diasPromedio;
  const habitual = diaHabitual(cliente.semana);
  const enCava = anual ? cliente.enCava : acc.enCava;
  const medias = anual ? cliente.medias : acc.medias;
  const despachadas = anual ? cliente.despachadas : acc.yaDespachadas;
  const promedio = acc.promedioDia || cliente.promedioDia;
  const parrafos = [];

  if (!acc.reses && !medias) {
    parrafos.push(`${cliente.nombre} no tiene sacrificio registrado en ${periodo.etiqueta}. En el año lleva ${fN(cliente.reses)} reses, entre el ${fechaCorta(cliente.primera)} y el ${fechaCorta(cliente.ultima)}.`);
  } else {
    parrafos.push(`${cliente.nombre} en ${periodo.etiqueta}: ${fN(acc.reses)} reses, ${fKg(acc.kgPie)} en pie y ${fKg(acc.kgCanal)} en canal. Son ${fN(medias)} medias canal, de las cuales ${fN(despachadas)} ya salieron de cava y ${fN(enCava)} siguen en frío.`);
    if (dias != null) {
      parrafos.push(`Lo que ya se despachó estuvo en promedio ${fD(dias)} días en almacenamiento. ${habitual ? `El día de salida más frecuente es el ${habitual.nombre} (${fN(habitual.salidas)} medias en el año).` : ''}`);
    } else {
      parrafos.push('Todavía no hay salidas de cava suficientes para calcular los días de almacenamiento de este periodo.');
    }
    if (habitual && dias != null) {
      parrafos.push(`Dato observado: el día con más salidas es el ${habitual.nombre} (${fN(habitual.salidas)} medias) y el frío de lo ya despachado promedia ${fD(dias)} días.${promedio ? ` Un día con faena de este cliente promedia ${fN(promedio)} reses.` : ''}`);
    }
  }
  const anticipo = dias != null ? diasDeSalida(dias) : null;
  const recomendacionCliente = habitual && anticipo
    ? `Faenar a ${cliente.nombre} ${anticipo} día${anticipo === 1 ? '' : 's'} antes del ${habitual.nombre}. Ese plazo es el promedio observado de ${fD(dias)} días, con el mínimo de 1 día porque la salida más temprana es la noche siguiente. No hay en estos datos un pedido futuro ya fechado.`
    : '';

  const meses = cliente.meses.filter((m) => m.mes.slice(0, 7) >= periodo.desde.slice(0, 7) && m.mes.slice(0, 7) <= periodo.hasta.slice(0, 7));
  return respuesta({
    tipo: 'ficha',
    titulo: cliente.nombre,
    parrafos: parrafos.map((p) => p.replace(/\s+/g, ' ').trim()),
    cifras: [
      { etiqueta: 'Reses', valor: fN(acc.reses), tono: 'rojo' },
      { etiqueta: 'Días en cava', valor: fD(dias), tono: 'amar' },
      { etiqueta: 'Despachadas', valor: fN(despachadas), tono: 'verde' },
      { etiqueta: 'Aún en cava', valor: fN(enCava), tono: 'neutro' },
    ],
    columnas: ['Mes', 'Reses', 'Días en cava', 'Despachadas', 'En cava'],
    filas: meses.map((m) => [m.etiqueta, fN(m.reses), fD(m.diasPromedio), fN(m.despachadas), fN(m.enCava)]),
    sugerencias: [
      promedio ? `Si hoy se sacrifican ${fN(promedio)} reses de ${cliente.nombre}, ¿cuándo se despachan?` : `¿Cómo va el plan de hoy?`,
      '¿Qué clientes tienen más días de almacenamiento?',
    ],
    recomendacion: recomendacionCliente,
  });
}

function ranking(t, periodo, estudio) {
  const porDias = /\bdias|frio|almacen|demor/.test(t);
  const porCava = /\bcava|inventario|sin despach|pendient/.test(t) && !porDias;
  const porKg = /\bkg|peso|kilos/.test(t);
  const asc = /\bmenos\b/.test(t) && !/\bmas\b/.test(t);
  const filasBase = estudio.clientes.map((c) => ({ c, acc: sumarRango(serieDe(c.id), periodo.desde, periodo.hasta) }));
  let lista = filasBase.filter((r) => r.acc.reses >= (porDias ? 30 : 1));
  if (porDias) lista = lista.filter((r) => (periodo.etiqueta === '2026' ? r.c.diasPromedio : r.acc.diasPromedio) != null);
  const enCavaAhora = new Map((estudio.inventario?.clientes || []).map((c) => [c.id, c.medias]));
  const valor = (r) => {
    if (porCava && enCavaAhora.size) return enCavaAhora.get(r.c.id) || 0;
    if (porCava) return periodo.etiqueta === '2026' ? r.c.enCava : r.acc.enCava;
    if (porKg) return r.acc.kgPie;
    if (porDias) return periodo.etiqueta === '2026' ? r.c.diasPromedio : r.acc.diasPromedio;
    return r.acc.reses;
  };
  lista.sort((a, b) => asc ? valor(a) - valor(b) : valor(b) - valor(a));
  const top = lista.slice(0, 12);
  const titulo = porDias
    ? `Clientes con ${asc ? 'menos' : 'más'} días de almacenamiento`
    : porCava
      ? 'Clientes con más producto aún en cava'
      : porKg
        ? 'Clientes por peso en pie'
        : 'Clientes por reses sacrificadas';
  return respuesta({
    tipo: 'ranking',
    titulo: `${titulo} · ${periodo.etiqueta}`,
    parrafos: [
      porDias
        ? 'El orden usa clientes con al menos 30 reses en el periodo, para no destacar un lote pequeño. Los días son el promedio entre el ingreso a cava y la salida, en medias canal 1 y 2.'
        : 'El listado sale del sacrificio de 2026 asignado al propietario activo del animal.',
    ],
    columnas: ['Cliente', 'Reses', 'Días en cava', 'En cava', 'Despachadas'],
    filas: top.map((r) => {
      const dias = periodo.etiqueta === '2026' ? r.c.diasPromedio : r.acc.diasPromedio;
      const enCava = periodo.etiqueta === '2026' ? r.c.enCava : r.acc.enCava;
      const desp = periodo.etiqueta === '2026' ? r.c.despachadas : r.acc.yaDespachadas;
      return [r.c.nombre, fN(r.acc.reses), fD(dias), fN(enCava), fN(desp)];
    }),
    sugerencias: top[0] ? [`¿Cómo se ha comportado ${top[0].c.nombre}?`, '¿Cómo se puede bajar los días de almacenamiento?'] : [],
  });
}

function comparar(encontrados, periodo, estudio) {
  if (encontrados.length < 2) {
    return respuesta({
      tipo: 'aclarar',
      titulo: 'Falta el otro cliente',
      parrafos: ['Nombra los dos clientes. Por ejemplo: compara Olímpica y Zuluaga.'],
      sugerencias: estudio.clientes.slice(0, 2).length === 2
        ? [`Compara ${estudio.clientes[0].nombre} y ${estudio.clientes[1].nombre}`]
        : [],
    });
  }
  const [a, b] = [encontrados[0].cliente, encontrados[1].cliente];
  const aa = sumarRango(serieDe(a.id), periodo.desde, periodo.hasta);
  const bb = sumarRango(serieDe(b.id), periodo.desde, periodo.hasta);
  const da = periodo.etiqueta === '2026' ? a.diasPromedio : aa.diasPromedio;
  const db = periodo.etiqueta === '2026' ? b.diasPromedio : bb.diasPromedio;
  const ha = diaHabitual(a.semana);
  const hb = diaHabitual(b.semana);
  return respuesta({
    tipo: 'comparar',
    titulo: `${a.nombre} y ${b.nombre}`,
    parrafos: [
      `En ${periodo.etiqueta}, ${a.nombre} lleva ${fN(aa.reses)} reses y ${b.nombre} ${fN(bb.reses)}.`,
      `El almacenamiento promedio es ${fD(da)} días para el primero y ${fD(db)} para el segundo. ${ha ? `${a.nombre} sale sobre todo el ${ha.nombre}.` : ''} ${hb ? `${b.nombre} sale sobre todo el ${hb.nombre}.` : ''}`,
    ],
    columnas: ['', a.nombre, b.nombre],
    filas: [
      ['Reses', fN(aa.reses), fN(bb.reses)],
      ['Peso en pie', fKg(aa.kgPie), fKg(bb.kgPie)],
      ['Días en cava', fD(da), fD(db)],
      ['Medias despachadas', fN(periodo.etiqueta === '2026' ? a.despachadas : aa.yaDespachadas), fN(periodo.etiqueta === '2026' ? b.despachadas : bb.yaDespachadas)],
      ['Aún en cava', fN(periodo.etiqueta === '2026' ? a.enCava : aa.enCava), fN(periodo.etiqueta === '2026' ? b.enCava : bb.enCava)],
      ['Día habitual de salida', ha?.nombre || '—', hb?.nombre || '—'],
    ],
    sugerencias: [
      `Si hoy se sacrifican ${fN(a.promedioDia)} reses de ${a.nombre}, ¿cuándo se despachan?`,
      `¿Cómo se ha comportado ${b.nombre}?`,
    ],
  });
}

function salasInventario(estudio) {
  const orden = new Map(CAVAS_CANAL.map((c, i) => [c.nombre, i]));
  return [...(estudio.inventario?.salas || [])].sort((a, b) => (orden.get(a.clave) ?? 99) - (orden.get(b.clave) ?? 99));
}

function textoInventarioReal(estudio, cap, ocupadas, libre) {
  const inv = estudio.inventario || {};
  if (!inv.salas) {
    return `${cap.equivalencia} Ahora hay ${fN(inv.medias || 0)} medias en cava, equivalentes a ${fD(ocupadas)} reses. En la capacidad operativa quedan ${fD(libre)} canales libres.`;
  }
  const pasadas = salasInventario(estudio).filter((s) => {
    const def = CAVAS_CANAL.find((c) => c.nombre === s.clave && c.uso === 'operativa');
    return def && s.medias / 2 > def.canales + 0.05;
  });
  const detalle = pasadas.length
    ? ` Por cava, pasan su propio cupo ${pasadas.map((s) => `${s.clave} (${fCanal(s.medias / 2)} de ${fN(CAVAS_CANAL.find((c) => c.nombre === s.clave).canales)})`).join(', ')}.`
    : '';
  return `${cap.equivalencia} En las cavas operativas hay ${fN(inv.operativasMedias)} medias, ${fCanal(inv.operativasCanales)} canales. En la capacidad operativa de ${fN(cap.operativa)} quedan ${fCanal(libre)} canales libres.${detalle} Cava 7 tiene ${fN(inv.movimientoMedias)} medias en tránsito. Pueden quedarse un momento para moverlas de un lado a otro, y no se suman.`;
}

function inventario(estudio) {
  const inv = estudio.inventario || {};
  const salas = salasInventario(estudio).filter((s) => s.medias > 0);
  const lista = (inv.clientes || []).slice(0, 8);
  if (!salas.length) {
    return respuesta({
      tipo: 'inventario',
      titulo: 'Almacenamiento actual en cava',
      parrafos: ['El estudio todavía no trae la cava física de cada media. Hay que actualizarlo para leer el inventario real.'],
    });
  }
  return respuesta({
    tipo: 'inventario',
    titulo: 'Inventario real en cava',
    parrafos: [
      `Hay ${fN(inv.operativasMedias)} medias en las cavas operativas, ${fCanal(inv.operativasCanales)} canales. Es el mismo corte del inventario: medias con el movimiento abierto, sin salida.`,
      `Cava 7 tiene ${fN(inv.movimientoMedias)} medias en tránsito. Pueden quedarse un momento mientras se mueven de un lado a otro, y quedan fuera de ese total. ${inv.contingenciaMedias ? `Oreo tiene ${fN(inv.contingenciaMedias)} medias.` : 'Oreo no tiene medias con el movimiento abierto.'}`,
      (inv.canalesAptas != null || inv.puedenSalirCanales != null)
        ? `Aptas para despachar esta noche: ${fCanal(inv.canalesAptas ?? inv.puedenSalirCanales)} canales. Frescas de hoy (no salen): ${fCanal(inv.canalesFrescas ?? inv.seQuedanCanales)}.`
        : '',
      lista.length ? `Los clientes con más medias en ese inventario son ${lista.map((c) => `${c.nombre} (${fN(c.medias)})`).join(', ')}.` : '',
    ].filter(Boolean),
    cifras: [
      { etiqueta: 'Canales en operativas', valor: fCanal(inv.operativasCanales), tono: 'amar' },
      { etiqueta: 'Aptas', valor: fCanal(inv.canalesAptas ?? inv.puedenSalirCanales), tono: 'verde' },
      { etiqueta: 'Frescas', valor: fCanal(inv.canalesFrescas ?? inv.seQuedanCanales), tono: 'rojo' },
      { etiqueta: 'Medias en Cava 7', valor: fN(inv.movimientoMedias), tono: 'neutro' },
    ],
    columnas: ['Cava', 'Medias', 'Canales'],
    filas: salas.map((s) => [s.clave, fN(s.medias), fCanal(s.medias / 2)]),
    sugerencias: ['¿A quién se puede despachar hoy y a quién no?', 'Si despacho las aptas, ¿cuántas reses puedo sacrificar?'],
    nota: 'Canales = medias ÷ 2. La capacidad operativa no incluye Cava 7 ni Oreo.',
  });
}

function explicarManana(estudio) {
  const inv = estudio.inventario || {};
  const m = inv.manana;
  if (!m || !inv.salas) {
    return respuesta({
      tipo: 'simulacion',
      titulo: 'El inventario real todavía no está en el estudio',
      parrafos: ['Hay que actualizar el estudio para leer en qué cava está cada media y qué se puede despachar.'],
    });
  }
  const cap = calcularCapacidad(estudio);
  const amanecen = m.amanecenCanales;
  const conPlan = m.planMananaCerrado ? amanecen + m.planManana : null;
  const libreConPlan = conPlan == null ? null : cap.operativa - conPlan;
  const siNoSale = inv.operativasCanales + Math.max(0, m.sacrificadasHoy - m.seQuedanCanales) + (m.planMananaCerrado ? m.planManana : 0);
  const parrafos = [
    `Ahora hay ${fN(inv.operativasMedias)} medias en las cavas operativas (${fCanal(inv.operativasCanales)} canales) y ${fN(inv.movimientoMedias)} en Cava 7, en tránsito. Pueden quedarse un momento para moverlas de un lado a otro y no entran en el inventario operativo.`,
    `Esta noche, ${fechaLarga(m.hoy)}, se pueden despachar ${fN(inv.puedenSalirOperativas)} medias de las operativas y ${fN(inv.puedenSalirMovimiento)} de Cava 7. Son lo sacrificado hasta el ${fechaCorta(m.ayer)}: ya cumplió el día mínimo. Lo de hoy no sale esta noche; lo más pronto es la noche del ${fechaCorta(m.fecha)}.`,
    estudio.espacio
      ? `De esas, el espacio que se puede contar es solo lo registrado para salir: ${fN(estudio.espacio.programadoMedias)} medias. Con esa salida caben ${fN(estudio.espacio.caben)} reses hoy. El resto sigue ocupando hasta que el cliente lo despache o pase a desposte.`
      : '',
  ].filter(Boolean);
  if (m.sacrificadasHoy > 0) {
    parrafos.push(`Hoy van ${fN(m.sacrificadasHoy)} reses sacrificadas. Si esta noche sale lo que ya puede salir, mañana ${fechaLarga(m.fecha)} amanecen ${fCanal(amanecen)} canales de ese sacrificio. Esas salen como pronto mañana en la noche.`);
  } else {
    parrafos.push(`Hoy todavía no hay sacrificio registrado. Si esta noche sale lo que ya puede salir, las cavas operativas amanecen vacías de ese inventario.`);
  }
  if (m.faltanPlanHoy > 0) {
    parrafos.push(`El plan cerrado de hoy todavía tiene ${fN(m.faltanPlanHoy)} reses por sacrificar. Si se faenan hoy, tampoco se despachan esta noche: se suman a lo que amanece mañana.`);
  }
  if (m.planMananaCerrado) {
    parrafos.push(`El plan cerrado de mañana son ${fN(m.planManana)} reses. Entran el ${fechaCorta(m.fecha)} y se despachan como pronto la noche del ${fechaCorta(m.nocheSiguiente)}. Si esta noche salió lo que ya podía salir, mañana habría ${fCanal(conPlan)} canales de lo de hoy más ese plan, frente a ${fN(cap.operativa)} de capacidad operativa. ${libreConPlan >= 0 ? `Quedarían ${fCanal(libreConPlan)} canales libres.` : `Eso pasa la capacidad operativa en ${fCanal(-libreConPlan)} canales.`}`);
  } else {
    parrafos.push(`El plan cerrado de mañana todavía no está en los datos, así que no hay cifra de cuántas reses entrarían el ${fechaCorta(m.fecha)}.`);
  }
  parrafos.push(`Si esta noche no se despacha, siguen las ${fCanal(inv.operativasCanales)} canales operativas y mañana se les suma lo que entre. En ese caso la ocupación parte de ${fCanal(siNoSale)} canales${m.planMananaCerrado ? ', con el plan de mañana incluido' : ''}.`);
  const salas = salasInventario(estudio).filter((s) => s.medias > 0);
  return respuesta({
    tipo: 'simulacion',
    titulo: `Día de mañana · ${fechaLarga(m.fecha)}`,
    parrafos,
    cifras: [
      { etiqueta: 'Pueden salir esta noche', valor: fCanal(m.puedenSalirCanales), tono: 'verde' },
      { etiqueta: 'En operativas ahora', valor: fCanal(inv.operativasCanales), tono: 'amar' },
      { etiqueta: 'Amanecen si sale lo que puede', valor: fCanal(amanecen), tono: 'neutro' },
      { etiqueta: 'Plan de mañana', valor: m.planMananaCerrado ? fN(m.planManana) : 'Sin plan', tono: 'rojo' },
    ],
    columnas: ['Cava', 'Medias ahora', 'Pueden salir', 'Se quedan'],
    filas: salas.map((s) => [s.clave, fN(s.medias), fN(s.puedenSalir), fN(s.seQuedan)]),
    nota: 'La cava sale del movimiento abierto en SIRT. No es un acomodo calculado. Cava 7 muestra lo que está en tránsito y no entra en la capacidad operativa.',
    recomendacion: `Despachar esta noche las ${fN(inv.puedenSalirOperativas)} medias de las cavas operativas. En Cava 7 hay ${fN(inv.puedenSalirMovimiento)} medias que ya pueden salir y están ahí de paso. Lo sacrificado hoy sale como pronto la noche del ${fechaCorta(m.fecha)}.`,
    sugerencias: ['¿Qué hay ahora en cava?', '¿Cómo va el plan de hoy?'],
  });
}

function plan(estudio, periodo) {
  if (!estudio.planDisponible) {
    return respuesta({
      tipo: 'plan',
      titulo: 'Plan de faena no disponible',
      parrafos: ['No se pudo leer el plan de faena en esta consulta. El sacrificio, la cava y el despacho sí están en el estudio.'],
    });
  }
  const planta = sumarPlanta(estudio, periodo.desde, periodo.hasta);
  const diasPlan = estudio.dias.filter((d) => d.dia >= periodo.desde && d.dia <= periodo.hasta && (d.programadas || d.reses));
  const recientes = diasPlan.filter((d) => d.programadas >= 50);
  const promedioPlan = recientes.length ? recientes.reduce((s, d) => s + d.programadas, 0) / recientes.length : 0;
  const dePlan = planta.reses - (planta.emergencias || 0);
  const dif = dePlan - planta.programadas;
  const cuandoPlan = /^(hoy|ayer)/.test(periodo.etiqueta)
    ? periodo.etiqueta.charAt(0).toUpperCase() + periodo.etiqueta.slice(1)
    : `En ${periodo.etiqueta}`;
  const parrafos = [
    `${cuandoPlan} el plan cerrado suma ${fN(planta.programadas)} reses y se sacrificaron ${fN(planta.reses)}.`,
    planta.programadas
      ? `Sin contar la emergencia, la diferencia es ${dif === 0 ? 'cero' : dif > 0 ? `${fN(dif)} reses de plan por encima de lo programado` : `${fN(Math.abs(dif))} reses de plan por debajo de lo programado`}.`
      : 'No hay plan cerrado en ese periodo.',
  ];
  const avisoEmergencia = textoEmergencia(planta);
  if (avisoEmergencia) parrafos.push(avisoEmergencia);
  const hoy = estudio.dias.find((d) => d.dia === estudio.hoy);
  if (hoy && periodo.desde <= estudio.hoy && periodo.hasta >= estudio.hoy && promedioPlan && hoy.programadas < promedioPlan) {
    parrafos.push(`En los días de 2026 con plan cerrado de al menos 50 reses, el promedio programado es ${fN(Math.round(promedioPlan))}. Hoy el plan cerrado tiene ${fN(hoy.programadas)}. El dato no dice si todavía falta por cerrar programación.`);
  }
  const cola = [...diasPlan].reverse().slice(0, 10).reverse();
  return respuesta({
    tipo: 'plan',
    titulo: `Plan de faena · ${periodo.etiqueta}`,
    parrafos,
    cifras: [
      { etiqueta: 'Programadas', valor: fN(planta.programadas), tono: 'amar' },
      { etiqueta: 'Sacrificadas', valor: fN(planta.reses), tono: 'rojo' },
      dif < 0
        ? { etiqueta: 'Pendiente del plan', valor: fN(Math.abs(dif)), tono: 'rojo' }
        : { etiqueta: dif > 0 ? 'Sobre el plan' : 'Diferencia del plan', valor: fN(dif), tono: dif > 0 ? 'verde' : 'neutro' },
    ],
    columnas: ['Día', 'Programadas', 'Sacrificadas', 'Salidas de cava'],
    filas: cola.map((d) => [fechaCorta(d.dia), fN(d.programadas), fN(d.reses), fN(d.salidas)]),
    sugerencias: [
      'Si hoy se sacrifica lo programado, ¿cómo queda el almacenamiento?',
      '¿Cómo va la operación de hoy?',
    ],
    recomendacion: recomendacionPlan(planta),
  });
}

function mejorar(estudio, periodo) {
  const diasPlanta = estudio.planta.diasPromedio || 0;
  const candidatos = estudio.clientes
    .filter((c) => c.reses >= 100 && c.diasPromedio != null && c.diasPromedio > diasPlanta)
    .sort((a, b) => (b.diasPromedio - diasPlanta) * b.despachadas - (a.diasPromedio - diasPlanta) * a.despachadas)
    .slice(0, 8);
  const ahorroMedia = candidatos.reduce((s, c) => s + (c.diasPromedio - diasPlanta) * c.despachadas, 0);
  const ahorroUnDia = estudio.clientes
    .filter((c) => c.diasPromedio != null && c.diasPromedio > 1 && c.despachadas > 0)
    .reduce((s, c) => s + (c.diasPromedio - 1) * c.despachadas, 0);
  const habitual = diaHabitual(estudio.planta.semana);
  return respuesta({
    tipo: 'mejora',
    titulo: 'Dónde se pueden bajar los días de almacenamiento',
    parrafos: [
      `En 2026 el frío promedio de la planta es ${fD(diasPlanta)} días. ${habitual ? `El día con más salidas registradas es el ${habitual.nombre} (${fN(habitual.salidas)} medias).` : ''} La cuenta usa medias canal que ya salieron de cava.`,
      `Sobre lo ya despachado, no sobre un lote futuro: si los clientes de la tabla hubieran estado ${fD(diasPlanta)} días en vez de su promedio, la ocupación habría sido ${fN(Math.round(ahorroMedia))} días-media menor. Si todo lo ya despachado hubiera salido al mínimo de 1 día, la diferencia sería ${fN(Math.round(ahorroUnDia))} días-media.`,
      `${textoMinimoCava()} La forma de acercar la faena a esa salida es sacrificar cada cliente con la anticipación de sus propios días de frío, apuntando a su día habitual de salida.`,
    ],
    columnas: ['Cliente', 'Días', 'Reses', 'Día de salida', 'Días-media sobre el promedio'],
    filas: candidatos.map((c) => {
      const dia = diaHabitual(c.semana);
      const extra = Math.round((c.diasPromedio - diasPlanta) * c.despachadas);
      return [c.nombre, fD(c.diasPromedio), fN(c.reses), dia?.nombre || '—', fN(extra)];
    }),
    sugerencias: candidatos[0]
      ? [`¿Cómo se ha comportado ${candidatos[0].nombre}?`, `Si ${candidatos[0].nombre} se despacha al día siguiente, ¿cuánto frío se ahorra?`]
      : [],
    nota: 'Los días-media salen de multiplicar las medias ya despachadas por la diferencia de días. No es un pronóstico.',
    recomendacion: candidatos[0]
      ? `El mayor exceso registrado frente al promedio de la planta es ${candidatos[0].nombre}: ${fD(candidatos[0].diasPromedio)} días y ${fN(Math.round((candidatos[0].diasPromedio - diasPlanta) * candidatos[0].despachadas))} días-media por encima, en ${fN(candidatos[0].despachadas)} medias ya despachadas.`
      : '',
  });
}

function simular({ estudio, periodo, encontrados, objetivo, cantidad, texto }) {
  const t = normalizar(texto);
  if (/\bmanana\b/.test(t) && !cantidad && objetivo == null) return explicarManana(estudio);
  if (/\b(lo programado|el plan|la programacion)\b/.test(t)) {
    const hoy = estudio.dias.find((d) => d.dia === (periodo.desde === periodo.hasta ? periodo.desde : estudio.hoy));
    const programadas = hoy?.programadas || 0;
    if (!programadas) {
      return respuesta({
        tipo: 'simulacion',
        titulo: 'No hay un plan cerrado para proyectar',
        parrafos: ['Ese día no tiene reses en el plan de faena cerrado, así que la proyección usa el ritmo observado y no una programación.'],
        sugerencias: ['¿Cómo va el plan de esta semana?', 'Si hoy se sacrifican 400 reses, ¿cuándo se despachan?'],
      });
    }
    return proyectar({
      estudio,
      cliente: encontrados[0]?.puntaje >= 70 ? encontrados[0].cliente : null,
      reses: programadas,
      unidad: 'reses',
      objetivo,
      origen: `el plan cerrado del ${fechaCorta(hoy.dia)} (${fN(programadas)} reses)`,
    });
  }

  const cliente = encontrados[0]?.puntaje >= 70 ? encontrados[0].cliente : null;
  let reses = null;
  let unidad = 'reses';
  let origen = 'el ritmo de 2026';
  if (cantidad?.unidad === 'medias') {
    unidad = 'medias';
    reses = cantidad.cantidad;
    origen = `${fN(cantidad.cantidad)} medias canal`;
  } else if (cantidad?.unidad === 'reses') {
    reses = cantidad.cantidad;
    origen = `${fN(cantidad.cantidad)} reses`;
  } else if (cliente) {
    reses = cliente.promedioDia || 0;
    origen = `un día típico de ${cliente.nombre} (${fN(reses)} reses)`;
  } else {
    const activos = estudio.planta.diasConFaena || 1;
    reses = Math.round(estudio.planta.reses / activos);
    origen = `un día típico de la planta (${fN(reses)} reses)`;
  }
  if (!reses) {
    return respuesta({
      tipo: 'simulacion',
      titulo: 'Falta la cantidad a proyectar',
      parrafos: ['Indica cuántas reses se sacrificarían, o el cliente para usar su día típico.'],
      sugerencias: ['Si hoy se sacrifican 400 reses, ¿cuándo se despachan?'],
    });
  }
  return proyectar({ estudio, cliente, reses, unidad, objetivo, origen });
}

function proyectar({ estudio, cliente, reses, unidad, objetivo, origen }) {
  const base = cliente || null;
  const diasHist = base?.diasPromedio ?? estudio.planta.diasPromedio ?? 0;
  const ratio = base && base.reses ? base.medias / base.reses : (estudio.planta.reses ? estudio.planta.medias / estudio.planta.reses : 2);
  const medias = unidad === 'medias' ? reses : Math.round(reses * (ratio || 2));
  const resesRef = unidad === 'medias' ? Math.round(medias / (ratio || 2)) : reses;
  const salidaHist = sumarDias(estudio.hoy, diasDeSalida(diasHist));
  const ocupacionHist = medias * diasHist;
  const parrafos = [
    `La cuenta usa ${origen}${base ? ` y el promedio observado de ${base.nombre.replace(/\.$/, '')}` : ' y el promedio observado de la planta'}: ${fD(diasHist)} días en cava. Aplicado a una faena de hoy, con ese promedio redondeado y con mínimo de 1 día, la salida cae el ${fechaLarga(salidaHist)}.`,
    `${textoMinimoCava()} La relación observada es ${fD(ratio || 2)} medias por res, así que el escenario son ${fN(medias)} medias. A ${fD(diasHist)} días ocupan ${fN(Math.round(ocupacionHist))} días-media. No es un despacho ya programado.`,
  ];
  const filas = [[
    'Como viene la operación',
    fD(diasHist),
    fN(medias),
    fN(Math.round(ocupacionHist)),
    fechaCorta(salidaHist),
  ]];
  const cifras = [
    { etiqueta: 'Reses del escenario', valor: fN(resesRef), tono: 'rojo' },
    { etiqueta: 'Días de frío observados', valor: fD(diasHist), tono: 'amar' },
    { etiqueta: 'Salida estimada', valor: fechaCorta(salidaHist), tono: 'verde' },
    { etiqueta: 'Días-media de frío', valor: fN(Math.round(ocupacionHist)), tono: 'neutro' },
  ];
  if (objetivo != null && (objetivo < MIN_DIAS_CAVA || Math.abs(objetivo - diasHist) > 0.05)) {
    const aplicable = Math.max(MIN_DIAS_CAVA, objetivo);
    const salidaNueva = sumarDias(estudio.hoy, diasDeSalida(aplicable));
    const ocupacionNueva = medias * aplicable;
    const diferencia = ocupacionHist - ocupacionNueva;
    filas.push([
      aplicable === 1 ? 'Despacho la noche del día siguiente' : `Despacho a los ${aplicable} días`,
      fD(aplicable),
      fN(medias),
      fN(Math.round(ocupacionNueva)),
      fechaCorta(salidaNueva),
    ]);
    if (objetivo < MIN_DIAS_CAVA) {
      parrafos.push(`Ese escenario pedía salir el mismo día, y la operación no lo permite. ${textoMinimoCava()} Con esa salida, el frío queda en ${fN(Math.round(ocupacionNueva))} días-media${diferencia > 0 ? `, ${fN(Math.round(diferencia))} menos que el ritmo actual` : ''}, alrededor del ${fechaLarga(salidaNueva)}.`);
    } else if (diferencia > 0) {
      parrafos.push(`Si el despacho se hace en ${aplicable === 1 ? 'la noche del día siguiente' : `${fD(aplicable)} días`}, el frío baja a ${fN(Math.round(ocupacionNueva))} días-media. Son ${fN(Math.round(diferencia))} días-media menos que el ritmo actual, y la salida quedaría alrededor del ${fechaLarga(salidaNueva)}.`);
    } else {
      parrafos.push(`Ese plazo es más largo que el ritmo observado, así que el almacenamiento sube a ${fN(Math.round(ocupacionNueva))} días-media.`);
    }
  }
  const nombre = base?.nombre;
  return respuesta({
    tipo: 'simulacion',
    titulo: nombre ? `Proyección · ${nombre}` : 'Proyección de la operación',
    parrafos,
    cifras,
    columnas: ['Escenario', 'Días de frío', 'Medias', 'Días-media', 'Salida'],
    filas,
    sugerencias: nombre
      ? [`¿Cómo se ha comportado ${nombre}?`, `Si ${nombre} se despacha al día siguiente, ¿cuánto frío se ahorra?`]
      : ['¿Qué clientes tienen más días de almacenamiento?', '¿Cómo va la operación de hoy?'],
    nota: base && base.reses < 30 ? 'Este cliente tiene poco volumen en 2026: el promedio de días puede moverse con pocos lotes.' : '',
  });
}
