import { prisma } from '../prisma.js';

export const XP_FEED = 10;
export const FEED_MAX_DIA = 2;
export const XP_RECORD = 10;
export const XP_COMPARTIR = 5;
export const cacheRangos = new Map();

export function diaAR(fecha) {
  const d = fecha ? new Date(fecha) : new Date();
  return new Date(d.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);
}

export async function registrarXp(usuarioId, tipo, puntos, clave) {
  const r = await prisma.xpEvento.createMany({ data: [{ usuarioId, tipo, puntos, clave }], skipDuplicates: true });
  if (r.count > 0) cacheRangos.clear();
  return r.count > 0;
}
