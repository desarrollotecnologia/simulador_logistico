export const CAVAS_CANAL = [
  { nombre: 'Oreo', canales: 200, uso: 'contingencia' },
  { nombre: 'Cava 1', canales: 160, uso: 'operativa' },
  { nombre: 'Cava 2', canales: 160, uso: 'operativa' },
  { nombre: 'Cava 3', canales: 160, uso: 'operativa' },
  { nombre: 'Cava 4', canales: 144, uso: 'operativa' },
  { nombre: 'Cava 5', canales: 168, uso: 'operativa' },
  { nombre: 'Cava 6A', canales: 84, uso: 'operativa' },
  { nombre: 'Cava 6B', canales: 84, uso: 'operativa' },
  { nombre: 'Cava 7', canales: 144, uso: 'excluida', nota: 'No entra en contingencia ni en capacidad operativa' },
  { nombre: 'Cava 8', canales: 80, uso: 'operativa' },
  { nombre: 'Cava 9', canales: 90, uso: 'operativa' },
  { nombre: 'Cava 10', canales: 75, uso: 'operativa' },
];

function suma(uso) {
  return CAVAS_CANAL.filter((c) => c.uso === uso).reduce((s, c) => s + c.canales, 0);
}

export function calcularCapacidad(estudio) {
  const operativa = suma('operativa');
  const contingencia = suma('contingencia');
  const excluida = suma('excluida');
  const medias = estudio?.inventario?.medias || 0;
  const ocupadas = medias / 2;
  const dias = Number(estudio?.planta?.diasPromedio);
  const diasUso = Number.isFinite(dias) && dias > 0 ? dias : null;
  const faenaConFrioObservado = diasUso ? Math.floor(operativa / diasUso) : null;
  const faenaConContingencia = diasUso ? Math.floor((operativa + contingencia) / diasUso) : null;
  const diasFaena = estudio?.planta?.diasConFaena || 0;
  const reses = estudio?.planta?.reses || 0;
  return {
    cavas: CAVAS_CANAL,
    operativa,
    contingencia,
    excluida,
    medias,
    ocupadas,
    libre: operativa - ocupadas,
    dias: diasUso,
    faenaConFrioObservado,
    faenaMinimoUnDia: operativa,
    faenaConContingencia,
    diaTipico: diasFaena ? Math.round(reses / diasFaena) : null,
    horas: estudio?.horas || [],
    equivalencia: '1 canal de la tabla equivale a 1 res en cava, con sus dos medias.',
  };
}
