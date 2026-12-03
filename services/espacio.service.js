import { CAVAS_CANAL } from './capacidades.js';
import { dow, sumarDias } from './fechas.js';

const OPERATIVA = CAVAS_CANAL.filter((c) => c.uso === 'operativa').reduce((s, c) => s + c.canales, 0);
const CONTINGENCIA = CAVAS_CANAL.filter((c) => c.uso === 'contingencia').reduce((s, c) => s + c.canales, 0);

function canales(medias) {
  return (Number(medias) || 0) / 2;
}

export function armarEspacio({ inventario, programado, desposte, dias, hoy }) {
  const ocupadas = Number(inventario?.operativasCanales) || 0;
  const porDia = programado?.porDia || [];
  const programadoMedias = porDia.find((d) => d.dia === hoy)?.medias || 0;
  const programadoCanales = canales(programadoMedias);
  const desposteMedias = Number(desposte?.medias) || 0;
  const desposteCanales = canales(desposteMedias);
  const sale = Math.min(ocupadas, programadoCanales + desposteCanales);
  const quedan = ocupadas - sale;
  const libres = OPERATIVA - quedan;
  const libresSinSalida = OPERATIVA - ocupadas;
  const caben = Math.max(0, Math.floor(libres));
  const cabenSinSalida = Math.max(0, Math.floor(libresSinSalida));
  const cabenConOreo = Math.max(0, Math.floor(libres + CONTINGENCIA));
  const ayer = sumarDias(hoy, -1);
  const programadasPorNombre = new Map((programado?.porCliente || []).map((c) => [c.nombre, c.medias]));
  const avisar = (inventario?.clientes || [])
    .filter((c) => c.desde && c.desde <= ayer && c.medias >= 20)
    .slice(0, 8)
    .map((c) => ({
      nombre: c.nombre,
      medias: c.medias,
      canales: canales(c.medias),
      desde: c.desde,
      programadasHoy: programadasPorNombre.get(c.nombre) || 0,
    }));

  const semana = [];
  let stock = ocupadas;
  for (let i = 0; i < 7; i += 1) {
    const fecha = sumarDias(hoy, i);
    const domingo = dow(fecha) === 0;
    const registrado = i === 0 ? sale : Math.min(stock, canales(porDia.find((d) => d.dia === fecha)?.medias || 0));
    const libresDia = OPERATIVA - (stock - registrado);
    // Domingo: hay despacho, no faena ni plan.
    const cabenDia = domingo ? 0 : Math.max(0, Math.floor(libresDia));
    const plan = domingo ? 0 : ((dias || []).find((d) => d.dia === fecha)?.programadas || 0);
    semana.push({
      fecha,
      stock,
      sale: registrado,
      libres: libresDia,
      caben: cabenDia,
      plan,
      domingo,
      llenoDespues: stock - registrado + cabenDia,
    });
    stock = stock - registrado + cabenDia;
  }

  return {
    operativa: OPERATIVA,
    contingencia: CONTINGENCIA,
    ocupadas,
    programadoMedias,
    programadoCanales,
    desposte: desposte || { medias: 0, canales: 0, conectada: false, motivo: '' },
    sale,
    quedan,
    libres,
    libresSinSalida,
    caben,
    cabenSinSalida,
    cabenConOreo,
    semana,
    avisar,
    porDia,
    porCliente: programado?.porCliente || [],
  };
}
