import { Router } from 'express';
import { prisma } from '../prisma.js';
import { requireAuth } from '../middleware/auth.js';
import { calcularRango, XP_POR_ENTRENO } from '../lib/rangos.js';

const router = Router();
const cache = new Map();

async function gimnasioDe(req) {
  const u = await prisma.usuario.findUnique({ where: { id: req.usuario.id }, select: { gimnasioId: true } });
  return u ? u.gimnasioId : null;
}

function nombreCorto(nombre) {
  const p = String(nombre || '').trim().split(/\s+/);
  if (p.length === 0 || !p[0]) return 'Socio';
  if (p.length === 1) return p[0];
  return p[0] + ' ' + p[p.length - 1].charAt(0).toUpperCase() + '.';
}

async function tablaDelGimnasio(gid) {
  const hit = cache.get(gid);
  if (hit && Date.now() - hit.t < 30000) return hit.filas;
  const usuarios = await prisma.usuario.findMany({
    where: { gimnasioId: gid, rol: { in: ['SOCIO', 'ADMIN'] } },
    select: { id: true, nombre: true },
  });
  const ids = usuarios.map((u) => u.id);
  const cuentas = ids.length
    ? await prisma.asistencia.groupBy({ by: ['usuarioId'], where: { usuarioId: { in: ids } }, _count: { _all: true } })
    : [];
  const porId = new Map(cuentas.map((c) => [c.usuarioId, c._count._all]));
  const filas = usuarios.map((u) => {
    const entrenos = porId.get(u.id) || 0;
    return { usuarioId: u.id, nombre: nombreCorto(u.nombre), entrenos, xp: entrenos * XP_POR_ENTRENO };
  });
  filas.sort((a, b) => b.xp - a.xp || a.nombre.localeCompare(b.nombre));
  filas.forEach((f, i) => { f.puesto = i + 1; });
  if (cache.size > 500) cache.clear();
  cache.set(gid, { t: Date.now(), filas });
  return filas;
}

router.get('/mio', requireAuth, async (req, res) => {
  try {
    const gid = await gimnasioDe(req);
    if (!gid) return res.status(404).json({ error: 'Sin gimnasio' });
    const filas = await tablaDelGimnasio(gid);
    const yo = filas.find((f) => f.usuarioId === req.usuario.id);
    const entrenos = yo ? yo.entrenos : 0;
    const r = calcularRango(entrenos * XP_POR_ENTRENO);
    res.json({ entrenos, xp: r.xp, rango: { clave: r.clave, nombre: r.nombre, animal: r.animal, nivel: r.nivel }, siguiente: r.siguiente, xpFalta: r.xpFalta, progreso: r.progreso, puesto: yo ? yo.puesto : null, total: filas.length });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error' });
  }
});

router.get('/ranking', requireAuth, async (req, res) => {
  try {
    const gid = await gimnasioDe(req);
    if (!gid) return res.status(404).json({ error: 'Sin gimnasio' });
    const filas = await tablaDelGimnasio(gid);
    const armar = (f) => {
      const r = calcularRango(f.xp);
      return { puesto: f.puesto, usuarioId: f.usuarioId, nombre: f.nombre, xp: f.xp, rango: { clave: r.clave, nombre: r.nombre, animal: r.animal, nivel: r.nivel }, soyYo: f.usuarioId === req.usuario.id };
    };
    const top = filas.slice(0, 50).map(armar);
    const yo = filas.find((f) => f.usuarioId === req.usuario.id);
    res.json({ top, yo: yo ? armar(yo) : null, total: filas.length });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error' });
  }
});

export default router;
