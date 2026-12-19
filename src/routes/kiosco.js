import { Router } from 'express';
import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../prisma.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';

const router = Router();
const intentos = new Map();

let tieneDia = true;
try {
  tieneDia = Prisma.dmmf.datamodel.models.some((m) => m.name === 'Asistencia' && m.fields.some((f) => f.name === 'dia'));
} catch (e) {
  tieneDia = true;
}

function hoyAR() {
  return new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
}

function limitado(clave, max) {
  const ahora = Date.now();
  if (intentos.size > 5000) intentos.clear();
  const lista = (intentos.get(clave) || []).filter((t) => ahora - t < 60000);
  lista.push(ahora);
  intentos.set(clave, lista);
  return lista.length > max;
}

function esCumple(nac) {
  if (!nac) return false;
  const n = new Date(nac);
  if (isNaN(n.getTime())) return false;
  const h = hoyAR().split('-');
  const mes = n.getUTCMonth() + 1;
  const dia = n.getUTCDate();
  if (mes === Number(h[1]) && dia === Number(h[2])) return true;
  const bisiesto = new Date(Date.UTC(Number(h[0]), 1, 29)).getUTCMonth() === 1;
  return !bisiesto && mes === 2 && dia === 29 && Number(h[1]) === 2 && Number(h[2]) === 28;
}

function soloNum(v) {
  return String(v || '').split('').filter((c) => c >= '0' && c <= '9').join('');
}

async function gimnasioDe(req) {
  const u = await prisma.usuario.findUnique({ where: { id: req.usuario.id }, select: { gimnasioId: true } });
  return u ? u.gimnasioId : null;
}

router.get('/estado', requireAuth, requireAdmin, async (req, res) => {
  try {
    const gid = await gimnasioDe(req);
    if (!gid) return res.status(404).json({ error: 'Sin gimnasio' });
    const g = await prisma.gimnasio.findUnique({ where: { id: gid } });
    res.json({
      activo: !!(g && g.kioscoToken),
      token: g ? g.kioscoToken : null,
      puertaFisica: !!(g && g.puertaFisica),
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error' });
  }
});

router.post('/activar', requireAuth, requireAdmin, async (req, res) => {
  try {
    const gid = await gimnasioDe(req);
    if (!gid) return res.status(404).json({ error: 'Sin gimnasio' });
    const token = crypto.randomBytes(18).toString('hex');
    await prisma.gimnasio.update({ where: { id: gid }, data: { kioscoToken: token } });
    res.json({ activo: true, token: token });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error' });
  }
});

router.post('/desactivar', requireAuth, requireAdmin, async (req, res) => {
  try {
    const gid = await gimnasioDe(req);
    if (!gid) return res.status(404).json({ error: 'Sin gimnasio' });
    await prisma.gimnasio.update({ where: { id: gid }, data: { kioscoToken: null } });
    res.json({ activo: false, token: null });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error' });
  }
});

// Interruptor "puerta fisica" del gimnasio. Apagado por defecto.
router.post('/puerta', requireAuth, requireAdmin, async (req, res) => {
  try {
    const gid = await gimnasioDe(req);
    if (!gid) return res.status(404).json({ error: 'Sin gimnasio' });
    const activa = !!(req.body && req.body.activa === true);
    await prisma.gimnasio.update({ where: { id: gid }, data: { puertaFisica: activa } });
    res.json({ puertaFisica: activa });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error' });
  }
});

// Datos publicos para personalizar la pantalla del kiosco (solo nombre y logo).
router.get('/info', async (req, res) => {
  const token = String(req.query.k || '');
  const ip = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim();
  if (limitado('info:' + ip, 60)) return res.status(429).json({ error: 'Demasiados intentos' });
  if (token.length < 20) return res.status(400).json({ error: 'Enlace invalido' });
  try {
    const g = await prisma.gimnasio.findUnique({ where: { kioscoToken: token }, select: { nombre: true, logoUrl: true } });
    if (!g) return res.status(404).json({ error: 'Enlace invalido' });
    res.json({ nombre: g.nombre || '', logoUrl: g.logoUrl || null });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error' });
  }
});

router.post('/checkin', async (req, res) => {
  const b = req.body || {};
  const token = String(b.token || '');
  const dni = soloNum(b.dni);
  const ip = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim();
  if (limitado('ip:' + ip, 40) || limitado('t:' + token.slice(0, 12), 120)) {
    return res.status(429).json({ permitido: false, motivo: 'Demasiados intentos. Esper\u00e1 un minuto.' });
  }
  if (token.length < 20 || dni.length < 6 || dni.length > 9) {
    return res.status(400).json({ permitido: false, motivo: 'Escrib\u00ed tu DNI.' });
  }
  try {
    const g = await prisma.gimnasio.findUnique({ where: { kioscoToken: token } });
    if (!g) return res.status(403).json({ permitido: false, motivo: 'Este enlace ya no es v\u00e1lido. Pedile uno nuevo al gimnasio.' });
    const u = await prisma.usuario.findFirst({ where: { dni: dni, gimnasioId: g.id, rol: { in: ['SOCIO', 'ADMIN'] } } });
    if (!u) return res.json({ permitido: false, motivo: 'No encontramos ese DNI en este gimnasio.' });
    const nombre = String(u.nombre || '').trim().split(' ')[0];
    if (u.estadoPago !== 'AL_DIA' || (u.vencimiento && u.vencimiento.getTime() < Date.now())) return res.json({ permitido: false, motivo: 'Cuota vencida', nombre: nombre, nombreCompleto: String(u.nombre || '').trim(), fotoUrl: u.fotoUrl || null, vencimiento: u.vencimiento ? u.vencimiento.toISOString() : null });
    try {
      await prisma.asistencia.create({ data: tieneDia ? { usuarioId: u.id, dia: hoyAR() } : { usuarioId: u.id } });
    } catch (e) {
      if (!(e && e.code === 'P2002')) throw e;
    }
    res.json({ permitido: true, nombre: nombre, nombreCompleto: String(u.nombre || '').trim(), fotoUrl: u.fotoUrl || null, cumple: esCumple(u.nacimiento), vencimiento: u.vencimiento ? u.vencimiento.toISOString() : null, puertaFisica: !!g.puertaFisica });
  } catch (e) {
    console.error(e);
    res.status(500).json({ permitido: false, motivo: 'Error del servidor. Prob\u00e1 de nuevo.' });
  }
});

// Color neon del pase de ingreso (por gimnasio)
const COLORES_KIOSCO = ['cian', 'magenta', 'lima', 'naranja', 'violeta', 'menta'];

router.get('/colorpublico', async (req, res) => {
  const token = String(req.query.k || '');
  if (token.length < 20) return res.json({ color: 'cian' });
  try {
    const r = await prisma.$queryRawUnsafe('SELECT "kioscoColor" AS c FROM "Gimnasio" WHERE "kioscoToken" = $1 LIMIT 1', token);
    const c = r && r[0] ? r[0].c : null;
    res.json({ color: COLORES_KIOSCO.indexOf(c) >= 0 ? c : 'cian' });
  } catch (e) {
    res.json({ color: 'cian' });
  }
});

router.get('/color', requireAuth, requireAdmin, async (req, res) => {
  try {
    const gid = await gimnasioDe(req);
    if (!gid) return res.status(404).json({ error: 'Sin gimnasio' });
    const r = await prisma.$queryRawUnsafe('SELECT "kioscoColor" AS c FROM "Gimnasio" WHERE id = $1 LIMIT 1', gid);
    const c = r && r[0] ? r[0].c : null;
    res.json({ color: COLORES_KIOSCO.indexOf(c) >= 0 ? c : 'cian' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error' });
  }
});

router.post('/color', requireAuth, requireAdmin, async (req, res) => {
  try {
    const gid = await gimnasioDe(req);
    if (!gid) return res.status(404).json({ error: 'Sin gimnasio' });
    const c = String((req.body && req.body.color) || '');
    if (COLORES_KIOSCO.indexOf(c) < 0) return res.status(400).json({ error: 'Color no valido' });
    await prisma.$executeRawUnsafe('UPDATE "Gimnasio" SET "kioscoColor" = $1 WHERE id = $2', c, gid);
    res.json({ color: c });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error' });
  }
});


export default router;
