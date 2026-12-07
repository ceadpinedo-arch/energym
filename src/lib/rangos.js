export const XP_POR_ENTRENO = 10;

export const RANGOS = [
  { clave: 'bronce', nombre: 'Bronce', animal: 'lobo', xp: 0 },
  { clave: 'plata', nombre: 'Plata', animal: 'grifo', xp: 200 },
  { clave: 'oro', nombre: 'Oro', animal: 'leon', xp: 600 },
  { clave: 'platino', nombre: 'Platino', animal: 'dragon', xp: 1300 },
  { clave: 'diamante', nombre: 'Diamante', animal: 'pegaso', xp: 2500 },
  { clave: 'leyenda', nombre: 'Leyenda', animal: 'fenix', xp: 4000 },
];

export function animalDeRango(clave) {
  const r = RANGOS.find((x) => x.clave === clave);
  return r ? r.animal : 'lobo';
}

export function calcularRango(xpTotal) {
  const xp = Math.max(0, Math.floor(Number(xpTotal) || 0));
  let indice = 0;
  for (let i = 0; i < RANGOS.length; i++) {
    if (xp >= RANGOS[i].xp) indice = i;
  }
  const actual = RANGOS[indice];
  const siguiente = indice < RANGOS.length - 1 ? RANGOS[indice + 1] : null;
  if (!siguiente) {
    return { clave: actual.clave, nombre: actual.nombre, animal: actual.animal, indice, nivel: 4, xp, xpRango: xp - actual.xp, xpFalta: 0, progreso: 1, siguiente: null };
  }
  const tramo = siguiente.xp - actual.xp;
  const dentro = xp - actual.xp;
  const progreso = dentro / tramo;
  const nivel = Math.min(4, 1 + Math.floor(progreso * 4));
  return {
    clave: actual.clave, nombre: actual.nombre, animal: actual.animal, indice, nivel, xp,
    xpRango: dentro, xpFalta: siguiente.xp - xp, progreso,
    siguiente: { clave: siguiente.clave, nombre: siguiente.nombre, animal: siguiente.animal, xp: siguiente.xp },
  };
}
