const nf = new Intl.NumberFormat('es-CO');
const nf1 = new Intl.NumberFormat('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
const TITULOS = {
  operacion: ['Operación', 'Sacrificio, almacenamiento y despacho de 2026'],
  cavas: ['Cavas', 'Inventario real y lo que se puede despachar mañana'],
  clientes: ['Clientes', 'Cómo se movió cada cliente en sacrificio, frío y despacho'],
  preguntar: ['Preguntar', 'Consulta la operación, adjunta archivos o proyecta'],
};
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const DIAS_CORTOS = ['D', 'L', 'M', 'X', 'J', 'V', 'S'];

const state = {
  vista: 'operacion',
  estudio: null,
  fase: 'Preparando el estudio 2026',
  actualizando: false,
  error: null,
  clienteId: null,
  filtro: '',
  chat: [],
  actualizado: null,
  cavaModo: 'ahora',
  cavaReses: null,
};
let pollTimer = null;

const $ = (id) => document.getElementById(id);

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fN(n) { return nf.format(Math.round(Number(n) || 0)); }
function fD(n) {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  return nf1.format(Number(n));
}
function fRes(n) {
  const v = Number(n) || 0;
  if (Math.abs(v - Math.round(v)) < 0.05) return fN(v);
  return nf1.format(v);
}
function fKg(n) {
  const v = Number(n) || 0;
  if (Math.abs(v) >= 1000) return `${nf1.format(v / 1000)} t`;
  return `${fN(v)} kg`;
}
function fechaCorta(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  return `${Number(d)} ${meses[Number(m) - 1]} ${y}`;
}
function panelEspacio(e) {
  const esp = e.espacio;
  if (!esp) return '';
  const avisos = (esp.avisar || []).slice(0, 6).map((c) => `<tr><td>${esc(c.nombre)}</td><td class="num">${fN(c.medias)}</td><td>${esc(fechaCorta(c.desde))}</td><td class="num">${c.programadasHoy ? fN(c.programadasHoy) : '—'}</td></tr>`).join('');
  const dias = (esp.semana || []).map((d) => `<tr><td>${esc(fechaCorta(d.fecha))}</td><td class="num">${d.plan ? fN(d.plan) : '—'}</td><td class="num">${fRes(d.sale)}</td><td class="num">${fN(d.caben)}</td></tr>`).join('');
  return `<section class="panel">
    <h2>Espacio que se puede contar</h2>
    <p class="nota-inline">Hay ${fRes(esp.ocupadas)} canales en las cavas operativas. Lo registrado para salir hoy son ${fN(esp.programadoMedias)} medias (${fRes(esp.programadoCanales)} canales). ${esc(esp.desposte?.motivo || '')} Si sale lo registrado, quedan ${fRes(esp.quedan)} ocupados y caben ${fN(esp.caben)} reses. Si no sale, caben ${fN(esp.cabenSinSalida)}. Lo que ya cumplió el día mínimo no se cuenta como espacio hasta que esté programado o pase a desposte.</p>
    <div class="grid-2">
      <div class="tabla-wrap">
        <table>
          <thead><tr><th>Cliente a avisar</th><th class="num">Medias</th><th>Desde</th><th class="num">Programadas hoy</th></tr></thead>
          <tbody>${avisos}</tbody>
        </table>
      </div>
      <div class="tabla-wrap">
        <table>
          <thead><tr><th>Día</th><th class="num">Plan</th><th class="num">Sale</th><th class="num">Caben</th></tr></thead>
          <tbody>${dias}</tbody>
        </table>
      </div>
    </div>
  </section>`;
}

function panelCapacidad(cap) {
  if (!cap) return '';
  const uso = { operativa: 'Operativa', contingencia: 'Contingencia', excluida: 'Tránsito' };
  return `<section class="panel">
    <h2>Capacidad de canales</h2>
    <div class="tabla-wrap">
      <table>
        <thead><tr><th>Cava</th><th class="num">Canales</th><th>Uso</th></tr></thead>
        <tbody>
          ${cap.cavas.map((c) => `<tr class="cava-${esc(c.uso)}"><td>${esc(c.nombre)}</td><td class="num">${fN(c.canales)}</td><td>${esc(uso[c.uso] || c.uso)}${c.nota ? ` · ${esc(c.nota)}` : ''}</td></tr>`).join('')}
        </tbody>
      </table>
    </div>
    <p class="nota-inline">${esc(cap.equivalencia)} Capacidad operativa ${fN(cap.operativa)} canales. Con ${cap.dias == null ? 'el frío observado' : `${fD(cap.dias)} días observados`} caben ${fN(cap.faenaConFrioObservado || 0)} reses al día. Oreo, ${fN(cap.contingencia)} canales, solo entra como contingencia.</p>
  </section>`;
}

function sugerenciaHoy(e) {
  const hoy = (e.dias || []).find((d) => d.dia === e.hoy);
  if (!hoy || !hoy.programadas) return '';
  const emerg = hoy.emergencias || 0;
  const dePlan = Math.max(0, (hoy.reses || 0) - emerg);
  const faltan = hoy.programadas - dePlan;
  let texto = '';
  if (faltan > 0) {
    const extra = emerg === 1
      ? ' La res de emergencia ya sacrificada no descuenta ese pendiente.'
      : emerg
        ? ` Las ${fN(emerg)} reses de emergencia ya sacrificadas no descuentan ese pendiente.`
        : '';
    texto = `Quedan ${fN(faltan)} reses del plan cerrado de hoy por sacrificar.${extra}`;
  } else if (faltan === 0) {
    texto = `El plan cerrado de hoy, ${fN(hoy.programadas)} reses, ya se cubrió con sacrificio del plan.`;
  } else {
    texto = `Hay ${fN(-faltan)} reses del plan sacrificadas por encima de las ${fN(hoy.programadas)} programadas hoy.`;
  }
  const esp = e.espacio;
  const salida = esp
    ? ` Con lo programado para salir hoy, ${fN(esp.programadoMedias)} medias, caben ${fN(esp.caben)} reses. Si esa salida no se hace, caben ${fN(esp.cabenSinSalida)}.`
    : '';
  return `<p class="recomendacion"><strong>Sugerencia de operación</strong>${esc(texto + salida)} El número sale del plan cerrado, de lo ya insensibilizado y del inventario abierto. No incluye un ritmo de línea ni una hora de cierre.</p>`;
}

function diaHabitual(semana) {
  let mejor = -1;
  let max = 0;
  semana.forEach((n, i) => { if (n > max) { max = n; mejor = i; } });
  return mejor >= 0 ? DIAS[mejor] : '—';
}

document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => irVista(btn.dataset.vista));
});
$('btn-actualizar').addEventListener('click', actualizar);
$('vista-cavas').addEventListener('click', (ev) => {
  const modo = ev.target.closest('[data-cava-modo]');
  if (modo) {
    state.cavaModo = modo.dataset.cavaModo;
    renderCavas();
    return;
  }
  const dia = ev.target.closest('[data-cava-reses]');
  if (!dia) return;
  state.cavaReses = dia.dataset.cavaReses;
  state.cavaModo = dia.dataset.cavaModo || 'entran';
  renderCavas();
});
$('vista-cavas').addEventListener('change', (ev) => {
  if (ev.target.id !== 'cava-reses') return;
  state.cavaReses = ev.target.value;
  if (state.cavaModo === 'ahora') state.cavaModo = 'entran';
  renderCavas();
});
$('chat-archivo').addEventListener('change', () => {
  const file = $('chat-archivo').files[0];
  $('archivo-nombre').textContent = file ? file.name : '';
});
$('chat-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const input = $('chat-input');
  const texto = input.value.trim();
  const file = $('chat-archivo').files[0];
  if (file) {
    input.value = '';
    enviarArchivo(file, texto);
    return;
  }
  if (!texto) return;
  input.value = '';
  enviar(texto);
});

function irVista(vista) {
  state.vista = vista;
  document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.vista === vista));
  document.querySelectorAll('.vista').forEach((v) => v.classList.toggle('active', v.id === `vista-${vista}`));
  const [titulo, sub] = TITULOS[vista];
  $('pg-title').textContent = titulo;
  $('pg-sub').textContent = sub;
  if (vista === 'preguntar') $('chat-input').focus();
}

async function boot() {
  await Promise.all([salud(), cargarEstudio(), cargarMemoria()]);
  poll();
}

async function cargarMemoria() {
  try {
    const res = await fetch('/api/memoria');
    const data = await res.json();
    state.chat = [];
    for (const c of data.consultas || []) {
      state.chat.push({ rol: 'user', texto: c.pregunta });
      state.chat.push({ rol: 'agente', ...c.respuesta });
    }
  } catch {
    state.chat = [];
  }
  pintarChat();
}

async function salud() {
  try {
    const res = await fetch('/api/salud');
    const data = await res.json();
    $('conn-dot').className = `conn-dot ${data.ok ? 'ok' : 'err'}`;
    $('conn-txt').textContent = data.ok ? 'SIRT en línea' : 'SIRT sin conexión';
    $('conn-badge').classList.toggle('mal', !data.ok);
  } catch {
    $('conn-dot').className = 'conn-dot err';
    $('conn-txt').textContent = 'Sin conexión';
    $('conn-badge').classList.add('mal');
  }
}

async function cargarEstudio() {
  const res = await fetch('/api/estudio');
  const data = await res.json();
  state.fase = data.fase;
  state.actualizando = data.actualizando;
  state.error = data.error;
  const cambio = !!(data.estudio && data.actualizado !== state.actualizado);
  if (data.estudio) {
    state.estudio = data.estudio;
    state.actualizado = data.actualizado;
    if (!state.clienteId && data.estudio.clientes[0]) state.clienteId = data.estudio.clientes[0].id;
  }
  if (data.actualizando) {
    $('last-upd').textContent = 'Actualizando estudio…';
  } else if (data.actualizado) {
    const cuando = new Date(data.actualizado).toLocaleString('es-CO', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: 'short' });
    $('last-upd').textContent = `Estudio ${cuando}`;
  }
  $('btn-actualizar').disabled = !!data.actualizando;
  if (cambio || !document.querySelector('#vista-operacion .kpis')) render();
  return data;
}

function poll() {
  clearInterval(pollTimer);
  const rapido = !state.estudio || state.actualizando;
  pollTimer = setInterval(async () => {
    await cargarEstudio().catch(() => {});
    if ((!state.estudio || state.actualizando) !== rapido) poll();
  }, rapido ? 1500 : 15000);
}

async function actualizar() {
  $('btn-actualizar').disabled = true;
  state.actualizando = true;
  state.fase = 'Actualizando el estudio desde SIRT';
  render();
  await fetch('/api/estudio/actualizar', { method: 'POST' });
  poll();
}

function render() {
  renderOperacion();
  renderClientes();
  if (document.activeElement?.id !== 'cava-reses') renderCavas();
}

function cargaHtml() {
  if (state.estudio) return '';
  if (state.error) {
    return `<div class="empty"><strong>No se pudo leer SIRT.</strong><br>${esc(state.error)}</div>`;
  }
  return `<div class="cargando"><strong>${esc(state.fase)}</strong><br>La primera lectura de 2026 tarda un momento. Los tres flujos quedan listos para consultar.</div>`;
}

function resesSugeridas(e) {
  const hoy = (e.dias || []).find((d) => d.dia === e.hoy);
  const tipico = e.capacidad?.diaTipico || 0;
  if (!hoy) return tipico;
  const faltan = (hoy.programadas || 0) - Math.max(0, (hoy.reses || 0) - (hoy.emergencias || 0));
  if (faltan > 0) return faltan;
  if (hoy.reses > 0) return hoy.reses;
  return tipico;
}

function resesElegidas(e) {
  if (state.cavaReses == null || state.cavaReses === '') return resesSugeridas(e);
  const n = Number(state.cavaReses);
  return Number.isFinite(n) && n >= 0 ? n : resesSugeridas(e);
}

function acomodar(reses, cavas) {
  let resto = Math.max(0, Number(reses) || 0);
  const puestos = (cavas || []).map((c) => ({ ...c, usadas: 0 }));
  for (const uso of ['operativa', 'contingencia']) {
    for (const p of puestos) {
      if (p.uso !== uso) continue;
      const toma = Math.min(p.canales, resto);
      p.usadas = toma;
      resto -= toma;
    }
  }
  const enOperativa = puestos.filter((p) => p.uso === 'operativa').reduce((s, p) => s + p.usadas, 0);
  const enOreo = puestos.filter((p) => p.uso === 'contingencia').reduce((s, p) => s + p.usadas, 0);
  return { puestos, sinCupo: resto, enOperativa, enOreo };
}

function salasReales(cap, inv) {
  const porClave = new Map((inv?.salas || []).map((s) => [s.clave, s]));
  return (cap.cavas || []).map((c) => {
    const real = porClave.get(c.nombre) || { medias: 0, puedenSalir: 0, seQuedan: 0 };
    return {
      ...c,
      medias: real.medias || 0,
      usadas: (real.medias || 0) / 2,
      puedenSalir: (real.puedenSalir || 0) / 2,
      seQuedan: (real.seQuedan || 0) / 2,
    };
  });
}

function tarjetaCava(c, modo) {
  const usoTxt = { operativa: 'Operativa', contingencia: 'Contingencia', excluida: 'Tránsito' };
  const sobre = c.uso !== 'excluida' && c.usadas > c.canales + 0.05;
  const pct = c.canales ? Math.min(100, (c.usadas / c.canales) * 100) : 0;
  const libre = c.canales - c.usadas;
  let cifra = fRes(c.usadas);
  let pie = `${fRes(c.usadas)} de ${fN(c.canales)} · ${libre >= 0 ? `libres ${fRes(libre)}` : `pasa ${fRes(-libre)}`}`;
  if (c.uso === 'excluida') {
    cifra = fRes(c.usadas);
    pie = `${fN(c.medias)} medias en tránsito. Pueden quedarse un momento y no suman al inventario operativo.`;
  }
  if (modo === 'manana') {
    cifra = fRes(c.puedenSalir);
    pie = c.uso === 'excluida'
      ? `${fRes(c.puedenSalir)} pueden salir · ${fN(c.medias)} medias en tránsito`
      : `${fRes(c.puedenSalir)} pueden salir esta noche · se quedan ${fRes(c.seQuedan)}`;
  }
  return `<article class="cava-sala ${esc(c.uso)}${sobre ? ' sobre' : ''}">
    <header><strong>${esc(c.nombre)}</strong><span>${esc(usoTxt[c.uso] || c.uso)}</span></header>
    <div class="cava-camara">
      <div class="cava-nivel${sobre ? ' sobre' : ''}" style="height:${pct.toFixed(1)}%"></div>
      <div class="cava-cifra">${cifra}</div>
    </div>
    <footer>${pie}</footer>
  </article>`;
}

function renderCavas() {
  const root = $('vista-cavas');
  const e = state.estudio;
  if (!e) { root.innerHTML = cargaHtml(); return; }
  const cap = e.capacidad;
  if (!cap) { root.innerHTML = '<div class="empty">La capacidad de las cavas todavía no está en el estudio.</div>'; return; }
  const inv = e.inventario || {};
  const real = Boolean(inv.salas);
  const m = inv.manana;
  const elegidas = resesElegidas(e);
  const dias = cap.dias;
  const modo = state.cavaModo;
  let explicacion = '';
  let kpis = '';
  let salas = '';
  let extra = '';
  if ((modo === 'ahora' || modo === 'manana') && real) {
    const puestos = salasReales(cap, inv);
    salas = puestos.map((c) => tarjetaCava(c, modo)).join('');
    if (modo === 'manana' && m) {
      const ocupan = m.amanecenCanales + (m.planMananaCerrado ? m.planManana : 0);
      const libre = cap.operativa - ocupan;
      explicacion = `Esta noche se pueden despachar ${fN(inv.puedenSalirOperativas)} medias de las cavas operativas y ${fN(inv.puedenSalirMovimiento)} de Cava 7: lo sacrificado hasta el ${fechaCorta(m.ayer)}. Si esa salida se hace, mañana ${fechaCorta(m.fecha)} amanecen ${fRes(m.amanecenCanales)} canales de lo sacrificado hoy.`;
      if (m.planMananaCerrado) {
        explicacion += ` El plan de mañana son ${fN(m.planManana)} reses: entran ese día y salen como pronto la noche del ${fechaCorta(m.nocheSiguiente)}. Con la salida de esta noche, la ocupación quedaría en ${fRes(ocupan)} canales y ${libre >= 0 ? `sobran ${fRes(libre)}` : `faltan ${fRes(-libre)}`} frente a ${fN(cap.operativa)}.`;
      } else {
        explicacion += ' El plan cerrado de mañana todavía no está en los datos.';
      }
      if (m.faltanPlanHoy > 0) explicacion += ` El plan de hoy todavía tiene ${fN(m.faltanPlanHoy)} reses por sacrificar; si se faenan hoy, tampoco salen esta noche.`;
      kpis = `
        <article class="kpi verde"><div class="kpi-l">Pueden salir esta noche</div><div class="kpi-n">${fRes(m.puedenSalirCanales)}</div><div class="kpi-s">${fN(m.puedenSalirMedias)} medias, operativas y Cava 7</div></article>
        <article class="kpi amar"><div class="kpi-l">En operativas ahora</div><div class="kpi-n">${fRes(inv.operativasCanales)}</div><div class="kpi-s">${fN(inv.operativasMedias)} medias</div></article>
        <article class="kpi neutro"><div class="kpi-l">Amanecen si sale</div><div class="kpi-n">${fRes(m.amanecenCanales)}</div><div class="kpi-s">lo sacrificado hoy, sale mañana en la noche</div></article>
        <article class="kpi ${m.planMananaCerrado ? 'verde' : 'neutro'}"><div class="kpi-l">Plan de mañana</div><div class="kpi-n">${m.planMananaCerrado ? fN(m.planManana) : '—'}</div><div class="kpi-s">${m.planMananaCerrado ? 'reses del plan cerrado' : 'todavía no hay plan cerrado'}</div></article>`;
    } else {
      explicacion = `Esto es el inventario abierto: ${fN(inv.operativasMedias)} medias en las cavas operativas, ${fRes(inv.operativasCanales)} canales. Cava 7 tiene ${fN(inv.movimientoMedias)} medias en tránsito: pueden quedarse un momento para moverlas de un lado a otro, y no entran en las ${fN(cap.operativa)} del inventario operativo.`;
      const libre = cap.operativa - inv.operativasCanales;
      kpis = `
        <article class="kpi verde"><div class="kpi-l">En operativas</div><div class="kpi-n">${fRes(inv.operativasCanales)}</div><div class="kpi-s">${fN(inv.operativasMedias)} medias · de ${fN(cap.operativa)}</div></article>
        <article class="kpi amar"><div class="kpi-l">Libres en el total</div><div class="kpi-n">${fRes(libre)}</div><div class="kpi-s">${libre >= 0 ? 'canales operativos sin ocupar' : 'canales por encima del total operativo'}</div></article>
        <article class="kpi neutro"><div class="kpi-l">Cava 7 en tránsito</div><div class="kpi-n">${fRes(inv.movimientoCanales)}</div><div class="kpi-s">${fN(inv.movimientoMedias)} medias, un momento. No suman al inventario</div></article>
        <article class="kpi neutro"><div class="kpi-l">Oreo</div><div class="kpi-n">${fRes(inv.contingenciaCanales)}</div><div class="kpi-s">contingencia de ${fN(cap.contingencia)}</div></article>`;
    }
  } else if (modo === 'ahora' || modo === 'manana') {
    explicacion = 'El estudio se está actualizando con la cava en la que está cada media.';
    salas = '';
  } else {
    const canalesCalc = modo === 'permanecen' && dias ? elegidas * dias : elegidas;
    let explicacion = `Este cálculo no es el inventario de hoy. Acomoda ${fRes(elegidas)} reses, que son ${fRes(elegidas)} canales y ${fN(elegidas * 2)} medias, como si las cavas empezaran vacías.`;
    if (modo === 'permanecen' && dias) {
      explicacion = `${fRes(elegidas)} reses al día son ${fN(elegidas * 2)} medias. Por ${fD(dias)} días de frío ocupan ${fRes(canalesCalc)} canales a la vez. No son ${fRes(canalesCalc)} reses.`;
    }
    const puesto = acomodar(canalesCalc, cap.cavas);
    const usoTxt = { operativa: 'Operativa', contingencia: 'Contingencia', excluida: 'Tránsito' };
    salas = puesto.puestos.map((c) => {
      const transito = c.uso === 'excluida';
      const mostradas = transito ? (inv.movimientoCanales || 0) : c.usadas;
      const pct = c.canales ? Math.min(100, (mostradas / c.canales) * 100) : 0;
      const libre = Math.max(0, c.canales - c.usadas);
      const pie = transito
        ? `${fN(inv.movimientoMedias || 0)} medias en tránsito ahora. Pueden quedarse un momento para moverlas de un lado a otro. Este cálculo no las guarda aquí ni las suma al inventario operativo.`
        : `${fRes(c.usadas)} de ${fN(c.canales)} · libres ${fRes(libre)}`;
      return `<article class="cava-sala ${esc(c.uso)}">
        <header><strong>${esc(c.nombre)}</strong><span>${esc(usoTxt[c.uso] || c.uso)}</span></header>
        <div class="cava-camara"><div class="cava-nivel" style="height:${pct.toFixed(1)}%"></div><div class="cava-cifra">${fRes(mostradas)}</div></div>
        <footer>${pie}</footer>
      </article>`;
    }).join('');
    kpis = `
      <article class="kpi verde"><div class="kpi-l">${modo === 'permanecen' ? 'Canales a la vez' : 'Reses'}</div><div class="kpi-n">${fRes(modo === 'permanecen' ? canalesCalc : elegidas)}</div><div class="kpi-s">${modo === 'permanecen' ? `${fRes(elegidas)} reses × ${fD(dias)} días` : `${fN(elegidas * 2)} medias · 1 canal = 1 res`}</div></article>
      <article class="kpi verde"><div class="kpi-l">En operativas</div><div class="kpi-n">${fRes(puesto.enOperativa)}</div><div class="kpi-s">de ${fN(cap.operativa)} canales</div></article>
      <article class="kpi amar"><div class="kpi-l">En Oreo</div><div class="kpi-n">${fRes(puesto.enOreo)}</div><div class="kpi-s">contingencia de ${fN(cap.contingencia)}</div></article>
      <article class="kpi ${puesto.sinCupo > 0 ? 'rojo' : 'neutro'}"><div class="kpi-l">Sin cupo</div><div class="kpi-n">${fRes(puesto.sinCupo)}</div><div class="kpi-s">por encima de operativa y Oreo</div></article>`;
    const diasRecientes = (e.dias || []).filter((d) => d.dia <= e.hoy).slice(-8).reverse();
    extra = `<div class="cava-dias">
      <button class="chip" type="button" data-cava-reses="${e.capacidad.diaTipico || 0}" data-cava-modo="entran">Día típico · ${fN(e.capacidad.diaTipico || 0)} reses</button>
      <button class="chip" type="button" data-cava-reses="${resesSugeridas(e)}" data-cava-modo="entran">Hoy · ${fN(resesSugeridas(e))} reses</button>
      ${diasRecientes.map((d) => {
        const etiqueta = d.reses > 0 ? `${fN(d.reses)} reses` : `plan ${fN(d.programadas || 0)}`;
        const valor = d.reses > 0 ? d.reses : (d.programadas || 0);
        return `<button class="chip" type="button" data-cava-reses="${valor}" data-cava-modo="entran">${esc(fechaCorta(d.dia))} · ${etiqueta}</button>`;
      }).join('')}
    </div>`;
  }
  const valorInput = state.cavaReses == null ? String(resesSugeridas(e)) : state.cavaReses;
  const pideNumero = modo === 'entran' || modo === 'permanecen';
  root.innerHTML = `
    <div class="cava-controles">
      <button class="btn-ghost ${modo === 'ahora' ? 'is-on' : ''}" type="button" data-cava-modo="ahora">Lo que hay ahora</button>
      <button class="btn-ghost ${modo === 'manana' ? 'is-on' : ''}" type="button" data-cava-modo="manana">Día de mañana</button>
      <button class="btn-ghost ${modo === 'entran' ? 'is-on' : ''}" type="button" data-cava-modo="entran">Si entran estas reses</button>
      <button class="btn-ghost ${modo === 'permanecen' ? 'is-on' : ''}" type="button" data-cava-modo="permanecen" ${dias ? '' : 'disabled'}>Si permanecen ${dias ? fD(dias) : 'el frío'} días</button>
      ${pideNumero ? `<label class="cava-campo"><span>Reses</span><input id="cava-reses" type="number" min="0" step="1" value="${esc(valorInput)}"></label>` : ''}
    </div>
    <p class="nota">${esc(explicacion)}</p>
    <div class="kpis">${kpis}</div>
    <section class="panel" style="margin-top:1rem">
      <h2>${modo === 'manana' ? 'Lo que puede salir esta noche, por cava' : modo === 'ahora' ? 'Inventario por cava' : 'Cálculo de cupo'}</h2>
      <div class="cava-mapa">${salas}</div>
      ${extra}
    </section>
    ${modo === 'ahora' ? panelEspacio(e) : ''}`;
}

function renderOperacion() {
  const root = $('vista-operacion');
  const e = state.estudio;
  if (!e) { root.innerHTML = cargaHtml(); return; }
  const p = e.planta;
  const maxRes = Math.max(...e.meses.map((m) => m.reses), 1);
  const maxSal = Math.max(...e.meses.map((m) => m.salidas / 2), 1);
  const techo = Math.max(maxRes, maxSal);
  const maxEsp = Math.max(...p.especies.map((x) => x.reses), 1);
  const recientes = [...e.dias].reverse().filter((d) => d.dia <= e.hoy).slice(0, 14);
  const top = e.clientes.slice(0, 6);
  root.innerHTML = `
    ${state.actualizando ? cargaHtml() : ''}
    <div class="kpis">
      <article class="kpi rojo"><div class="kpi-l">Sacrificio</div><div class="kpi-n">${fN(p.reses)}</div><div class="kpi-s">reses en 2026 · ${fKg(p.kgPie)} en pie</div></article>
      <article class="kpi amar"><div class="kpi-l">Almacenamiento</div><div class="kpi-n">${fD(p.diasPromedio)}</div><div class="kpi-s">días promedio en cava de lo ya despachado</div></article>
      <article class="kpi verde"><div class="kpi-l">Despacho</div><div class="kpi-n">${fN(p.despachadas)}</div><div class="kpi-s">medias canal que ya salieron de la faena 2026</div></article>
      <article class="kpi neutro"><div class="kpi-l">En cava ahora</div><div class="kpi-n">${fRes(e.inventario.operativasCanales ?? (e.inventario.medias || 0) / 2)}</div><div class="kpi-s">${e.inventario.operativasMedias != null ? `${fN(e.inventario.operativasMedias)} medias en operativas · ${fN(e.inventario.movimientoMedias || 0)} en Cava 7` : `${fN(e.inventario.medias)} medias`}</div></article>
    </div>
    <p class="nota">Lo que se sacrifica hoy no es lo que se despacha hoy. Una canal permanece como mínimo un día en cava y lo más pronto sale es la noche del día siguiente. El frío de lo ya despachado en 2026 promedia ${fD(p.diasPromedio)} días, así que una salida de esta fecha corresponde a la faena de ${fN(Math.max(1, Math.round(p.diasPromedio || 0)))} días atrás, que es ese promedio redondeado. El día con más salidas registradas es el ${esc(diaHabitual(p.semana))}.</p>
    ${sugerenciaHoy(e)}
    ${panelEspacio(e)}
    ${panelCapacidad(e.capacidad)}
    <div class="grid-2">
      <section class="panel con-tips">
        <h2>Sacrificio y salidas por mes</h2>
        <div class="chart">
          ${e.meses.map((m) => {
            const salReses = Math.round((m.salidas || 0) / 2);
            const enCurso = m.mes.slice(0, 7) === e.hoy.slice(0, 7);
            return `
            <div class="mes-col" tabindex="0">
              <div class="mes-tip" role="tooltip">
                <strong>${esc(m.etiqueta)}${enCurso ? ' · en curso' : ''}</strong>
                <span><em>Reses sacrificadas</em><b class="sac">${fN(m.reses)}</b></span>
                <span><em>Salidas, en reses</em><b class="sal">${fN(salReses)}</b></span>
                <span><em>Medias salidas</em><b>${fN(m.salidas)}</b></span>
                <span><em>Días en cava</em><b>${m.diasPromedio == null ? '—' : fD(m.diasPromedio)}</b></span>
              </div>
              <div class="mes-bars">
                <div class="bar sac" style="height:${Math.max(2, (m.reses / techo) * 100)}%"></div>
                <div class="bar sal" style="height:${Math.max(2, (salReses / techo) * 100)}%"></div>
              </div>
              <div class="mes-lb">${esc(m.etiqueta.slice(0, 3))}</div>
            </div>`;
          }).join('')}
        </div>
        <div class="leyenda"><span><i class="swatch sac"></i>Reses sacrificadas</span><span><i class="swatch sal"></i>Salidas de cava, en reses</span></div>
      </section>
      <section class="panel">
        <h2>Especie</h2>
        <div class="especies">
          ${p.especies.map((x) => `
            <div class="esp-row">
              <span>${esc(x.especie)}</span>
              <div class="esp-track"><div class="esp-fill" style="width:${(x.reses / maxEsp) * 100}%"></div></div>
              <strong>${fN(x.reses)}</strong>
            </div>`).join('')}
        </div>
        <p class="nota" style="margin-top:14px">Plan de faena cerrado en el año: ${e.planDisponible ? `${fN(e.meses.reduce((s, m) => s + m.programadas, 0))} reses programadas frente a ${fN(p.reses)} sacrificadas.` : 'no disponible en esta lectura.'} ${e.sinPropietario ? `${fN(e.sinPropietario)} reses no tienen propietario activo.` : ''}</p>
      </section>
    </div>
    <div class="grid-2">
      <section class="panel">
        <h2>Últimos días</h2>
        <div class="tabla-wrap">
          <table>
            <thead><tr><th>Día</th><th class="num">Plan</th><th class="num">Sacrificio</th><th class="num">Emergencia</th><th class="num">Salidas cava</th><th class="num">Kg en pie</th></tr></thead>
            <tbody>
              ${recientes.map((d) => `
                <tr class="${d.dia === e.hoy ? 'hoy' : ''}">
                  <td>${fechaCorta(d.dia)}</td>
                  <td class="num">${fN(d.programadas)}</td>
                  <td class="num">${fN(d.reses)}</td>
                  <td class="num${d.emergencias ? ' emerg' : ''}">${fN(d.emergencias || 0)}</td>
                  <td class="num">${fN(d.salidas)}</td>
                  <td class="num">${fKg(d.kgPie)}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </section>
      <section class="panel">
        <h2>Clientes con más faena</h2>
        <div class="tabla-wrap">
          <table>
            <thead><tr><th>Cliente</th><th class="num">Reses</th><th class="num">Días</th></tr></thead>
            <tbody>
              ${top.map((c) => `<tr><td><button class="chip" data-cli="${c.id}" type="button">${esc(c.nombre)}</button></td><td class="num">${fN(c.reses)}</td><td class="num">${fD(c.diasPromedio)}</td></tr>`).join('')}
            </tbody>
          </table>
        </div>
      </section>
    </div>`;
  root.querySelectorAll('[data-cli]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.clienteId = Number(btn.dataset.cli);
      irVista('clientes');
      renderClientes();
    });
  });
}

function renderClientes() {
  const root = $('vista-clientes');
  const e = state.estudio;
  if (!e) { root.innerHTML = cargaHtml(); return; }
  const scroll = root.querySelector('.lista-scroll')?.scrollTop || 0;
  const q = state.filtro;
  const lista = e.clientes.filter((c) => {
    const blob = `${c.nombre} ${c.nit}`.toLowerCase();
    return blob.includes(q.toLowerCase());
  });
  const cliente = e.clientes.find((c) => c.id === state.clienteId) || lista[0] || null;
  const maxHist = cliente ? Math.max(...Object.values(cliente.histograma), 1) : 1;
  const ordenSemana = [1, 2, 3, 4, 5, 6, 0];
  const maxSem = cliente ? Math.max(...cliente.semana, 1) : 1;
  const habitual = cliente ? cliente.semana.indexOf(Math.max(...cliente.semana)) : -1;
  root.innerHTML = `
    <div class="clientes-layout">
      <div class="lista">
        <div class="lista-top">
          <div class="search-bar">
            <input id="filtro-cli" type="search" placeholder="Buscar cliente o NIT" value="${esc(q)}">
          </div>
        </div>
        <div class="lista-scroll">
          ${lista.map((c) => `
            <button class="cli ${cliente && c.id === cliente.id ? 'active' : ''}" type="button" data-id="${c.id}">
              <span><span class="cli-nom">${esc(c.nombre)}</span><span class="cli-sub">${fD(c.diasPromedio)} días en cava</span></span>
              <span class="cli-n">${fN(c.reses)}</span>
            </button>`).join('') || '<div class="empty">Ningún cliente coincide.</div>'}
        </div>
      </div>
      <div class="detalle">
        ${cliente ? detalleCliente(cliente, maxHist, ordenSemana, maxSem, habitual) : '<div class="empty">Selecciona un cliente.</div>'}
      </div>
    </div>`;
  const listaScroll = root.querySelector('.lista-scroll');
  if (listaScroll) listaScroll.scrollTop = scroll;
  const filtro = $('filtro-cli');
  filtro.addEventListener('input', () => {
    state.filtro = filtro.value;
    const pos = filtro.selectionStart;
    renderClientes();
    const otra = $('filtro-cli');
    otra.focus();
    otra.setSelectionRange(pos, pos);
  });
  root.querySelectorAll('.cli').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.clienteId = Number(btn.dataset.id);
      renderClientes();
    });
  });
  root.querySelectorAll('[data-ask]').forEach((btn) => {
    btn.addEventListener('click', () => {
      irVista('preguntar');
      enviar(btn.dataset.ask);
    });
  });
}

function detalleCliente(c, maxHist, ordenSemana, maxSem, habitual) {
  const labels = [
    ['Mismo día', c.histograma.d0],
    ['1 día', c.histograma.d1],
    ['2 días', c.histograma.d2],
    ['3 días', c.histograma.d3],
    ['4 días', c.histograma.d4],
    ['5 o más', c.histograma.d5],
  ];
  return `
    <div class="detalle-head">
      <div>
        <h2>${esc(c.nombre)}</h2>
        <div class="nit">${c.nit ? `NIT ${esc(c.nit)} · ` : ''}${fechaCorta(c.primera)} a ${fechaCorta(c.ultima)} · día habitual de salida: ${esc(diaHabitual(c.semana))}</div>
      </div>
      <div class="acciones">
        <button class="btn-ghost" type="button" data-ask="¿Cómo se ha comportado ${esc(c.nombre)}?">Preguntar</button>
        <button class="btn-upd" type="button" data-ask="Si hoy se sacrifican ${c.promedioDia || 100} reses de ${esc(c.nombre)}, ¿cuándo se despachan?">Proyectar su día típico</button>
      </div>
    </div>
    <div class="mini-kpis">
      <article class="kpi rojo"><div class="kpi-l">Reses</div><div class="kpi-n">${fN(c.reses)}</div><div class="kpi-s">${fN(c.promedioDia)} en un día típico</div></article>
      <article class="kpi amar"><div class="kpi-l">Días en cava</div><div class="kpi-n">${fD(c.diasPromedio)}</div><div class="kpi-s">${fKg(c.kgCanal)} en canal</div></article>
      <article class="kpi verde"><div class="kpi-l">Despachadas</div><div class="kpi-n">${fN(c.despachadas)}</div><div class="kpi-s">de ${fN(c.medias)} medias canal</div></article>
      <article class="kpi neutro"><div class="kpi-l">Aún en cava</div><div class="kpi-n">${fN(c.enCava)}</div><div class="kpi-s">${fN(c.sinCava)} medias sin ingreso a cava</div></article>
    </div>
    <div class="grid-2">
      <section class="panel">
        <h2>Días que permanece en frío</h2>
        <div class="hist">
          ${labels.map(([lb, n]) => `
            <div class="hist-col">
              <div class="hist-bar" style="height:${Math.max(4, (n / maxHist) * 100)}%"></div>
              <div class="hist-lb">${esc(lb)}</div>
            </div>`).join('')}
        </div>
        <p class="nota-inline">El mínimo de la operación es un día en cava. Lo más pronto se despacha la noche del día siguiente.</p>
      </section>
      <section class="panel">
        <h2>Día de salida</h2>
        <div class="semana">
          ${ordenSemana.map((i) => `
            <div class="sem-dia ${i === habitual ? 'top' : ''}">
              <strong>${fN(c.semana[i])}</strong>
              <span>${DIAS_CORTOS[i] === 'D' ? 'Dom' : DIAS[i].slice(0, 3)}</span>
            </div>`).join('')}
        </div>
      </section>
    </div>
    <section class="panel">
      <h2>Mes a mes</h2>
      <div class="tabla-wrap">
        <table>
          <thead><tr><th>Mes</th><th class="num">Reses</th><th class="num">Medias</th><th class="num">Despachadas</th><th class="num">En cava</th><th class="num">Días</th></tr></thead>
          <tbody>
            ${c.meses.map((m) => `<tr><td>${esc(m.etiqueta)}</td><td class="num">${fN(m.reses)}</td><td class="num">${fN(m.medias)}</td><td class="num">${fN(m.despachadas)}</td><td class="num">${fN(m.enCava)}</td><td class="num">${fD(m.diasPromedio)}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>
    </section>`;
}

function pintarChat() {
  const intro = $('chat-intro');
  if (!state.chat.length) {
    intro.innerHTML = `
      <div class="msg">
        <div class="msg-quien">Agente</div>
        <div class="msg-burbuja">
          <h3>Consulta de la operación</h3>
          <p>Puedo responder cómo va el sacrificio, el almacenamiento y el despacho, cómo se ha comportado un cliente en 2026 y qué pasaría si la faena o la salida se hacen de otra forma. Esas cifras se actualizan solas. Con Adjuntar guardo un Excel, CSV, PDF o una imagen en la base del agente y uso el texto que logre leer. También puedes enseñar una regla: Recuerda que…</p>
          <div class="chips">
            <button class="chip" type="button" data-q="¿Cómo va la operación de 2026?">¿Cómo va la operación de 2026?</button>
            <button class="chip" type="button" data-q="¿Qué hay ahora en cava?">¿Qué hay ahora en cava?</button>
            <button class="chip" type="button" data-q="¿Qué clientes tienen más días de almacenamiento?">¿Quién alarga más el frío?</button>
            <button class="chip" type="button" data-q="Si hoy se sacrifican 400 reses, ¿cuándo se despachan?">Si hoy se sacrifican 400 reses</button>
            <button class="chip" type="button" data-q="¿Qué archivos tienes en memoria?">¿Qué archivos tienes en memoria?</button>
          </div>
        </div>
      </div>`;
  } else {
    intro.innerHTML = '';
  }
  const log = $('chat-log');
  log.innerHTML = state.chat.map((m) => m.rol === 'user' ? msgUsuario(m.texto) : msgAgente(m)).join('');
  log.querySelectorAll('[data-q]').forEach((btn) => btn.addEventListener('click', () => enviar(btn.dataset.q)));
  intro.querySelectorAll('[data-q]').forEach((btn) => btn.addEventListener('click', () => enviar(btn.dataset.q)));
  log.scrollTop = log.scrollHeight;
}

function msgUsuario(texto) {
  return `<div class="msg user"><div class="msg-quien">Consulta</div><div class="msg-burbuja">${esc(texto)}</div></div>`;
}

function msgAgente(m) {
  const cifras = (m.cifras || []).map((c) => `<article class="kpi ${esc(c.tono || 'neutro')}"><div class="kpi-l">${esc(c.etiqueta)}</div><div class="kpi-n">${esc(c.valor)}</div></article>`).join('');
  const tabla = m.columnas?.length ? `
    <div class="tabla-wrap"><table>
      <thead><tr>${m.columnas.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
      <tbody>${(m.filas || []).map((f) => `<tr>${f.map((celda, i) => `<td class="${i ? 'num' : ''}">${esc(celda)}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>` : '';
  const chips = (m.sugerencias || []).map((s) => `<button class="chip" type="button" data-q="${esc(s)}">${esc(s)}</button>`).join('');
  return `<div class="msg"><div class="msg-quien">Agente</div><div class="msg-burbuja">
    <h3>${esc(m.titulo || 'Consulta')}</h3>
    ${(m.parrafos || []).map((p) => `<p>${esc(p)}</p>`).join('')}
    ${cifras ? `<div class="cifras">${cifras}</div>` : ''}
    ${tabla}
    ${m.recomendacion ? `<div class="recomendacion"><strong>Sugerencia de operación</strong>${esc(m.recomendacion)}</div>` : ''}
    ${m.nota ? `<div class="nota-inline">${esc(m.nota)}</div>` : ''}
    ${chips ? `<div class="chips">${chips}</div>` : ''}
  </div></div>`;
}

async function enviarArchivo(file, nota) {
  const boton = $('chat-enviar');
  const fd = new FormData();
  fd.append('archivo', file, file.name);
  if (nota) fd.append('nota', nota);
  $('chat-archivo').value = '';
  $('archivo-nombre').textContent = '';
  state.chat.push({ rol: 'user', texto: `Archivo: ${file.name}` });
  boton.disabled = true;
  boton.textContent = 'Guardando…';
  pintarChat();
  irVista('preguntar');
  try {
    const res = await fetch('/api/archivos', { method: 'POST', body: fd });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'No se pudo guardar el archivo');
    state.chat.push({ rol: 'agente', ...data.guardado });
    if (nota && data.respuesta) {
      state.chat.push({ rol: 'user', texto: nota });
      state.chat.push({ rol: 'agente', ...data.respuesta });
    } else if (nota && !data.respuesta) {
      state.chat[state.chat.length - 2].texto = `Archivo: ${file.name}\n${nota}`;
    }
  } catch (err) {
    state.chat.push({ rol: 'agente', titulo: 'No se pudo guardar el archivo', parrafos: [err.message], cifras: [], columnas: [], filas: [], sugerencias: [] });
  }
  boton.disabled = false;
  boton.textContent = 'Preguntar';
  pintarChat();
}

async function enviar(texto) {
  state.chat.push({ rol: 'user', texto });
  pintarChat();
  irVista('preguntar');
  try {
    const res = await fetch('/api/agente', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pregunta: texto }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'No se pudo consultar');
    state.chat.push({ rol: 'agente', ...data });
  } catch (err) {
    state.chat.push({ rol: 'agente', titulo: 'No se pudo consultar', parrafos: [err.message], cifras: [], columnas: [], filas: [], sugerencias: [] });
  }
  pintarChat();
}

boot();
