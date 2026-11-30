export function claveCava(nombre) {
  const t = String(nombre || '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
  if (!t) return null;
  if (t.includes('PRE') && t.includes('REFRIG')) return 'Oreo';
  if (t === 'OREO') return 'Oreo';
  const m = t.match(/\bCAVA\s*(\d+)\s*([A-Z])?\b/);
  if (!m) return null;
  return `Cava ${m[1]}${m[2] || ''}`;
}

export const CAVAS_CANAL = [
  { nombre: 'Oreo', canales: 200, uso: 'contingencia' },
  { nombre: 'Cava 1', canales: 160, uso: 'operativa' },
  { nombre: 'Cava 2', canales: 160, uso: 'operativa' },
  { nombre: 'Cava 3', canales: 160, uso: 'operativa' },
  { nombre: 'Cava 4', canales: 144, uso: 'operativa' },
  { nombre: 'Cava 5', canales: 168, uso: 'operativa' },
  { nombre: 'Cava 6A', canales: 84, uso: 'operativa' },
  { nombre: 'Cava 6B', canales: 84, uso: 'operativa' },
  { nombre: 'Cava 7', canales: 144, uso: 'excluida', nota: 'Tránsito: las canales pueden quedarse un momento mientras se mueven de un lado a otro. Ese inventario se muestra y no se suma a las cavas operativas ni a Oreo' },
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
  const inv = estudio?.inventario;
  const medias = inv?.medias || 0;
  const ocupadas = Number.isFinite(Number(inv?.operativasCanales)) ? Number(inv.operativasCanales) : medias / 2;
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
