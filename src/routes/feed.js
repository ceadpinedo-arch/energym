import { Router } from 'express';
import crypto from 'crypto';
import { prisma } from '../prisma.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

const MAX_FOTOS = 3;
const MAX_TEXTO = 500;
const MAX_POSTS_DIA = 10;

function nombreCorto(nombre) {
  const p = String(nombre || '').trim().split(/\s+/);
  if (p.length === 0 || !p[0]) return 'Socio';
  if (p.length === 1) return p[0];
  return p[0] + ' ' + p[p.length - 1].charAt(0).toUpperCase() + '.';
}

async function yo(req) {
  return prisma.usuario.findUnique({
    where: { id: req.usuario.id },
    select: { id: true, rol: true, gimnasioId: true },
  });
}

// Datos para que la app suba la foto directo a Cloudinary (el secret nunca sale del servidor)
router.get('/firma', async (req, res) => {
  try {
    const u = await yo(req);
    const cloud = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const secret = process.env.CLOUDINARY_API_SECRET;
    if (!u || !u.gimnasioId) return res.status(403).json({ error: 'Sin gimnasio' });
    if (!cloud || !apiKey || !secret) return res.status(503).json({ error: 'Fotos no configuradas' });
    const timestamp = Math.floor(Date.now() / 1000);
    const folder = 'feed/' + u.gimnasioId;
    const transformation = 'c_limit,w_1080,q_auto';
    const aFirmar = 'folder=' + folder + '&timestamp=' + timestamp + '&transformation=' + transformation;
    const signature = crypto.createHash('sha1').update(aFirmar + secret).digest('hex');
    res.json({ cloudName: cloud, apiKey, timestamp, folder, transformation, signature });
  } catch (e) {
    res.status(500).json({ error: 'Error' });
  }
});

// Feed del gimnasio (solo el propio), de a 20, más nuevas primero
router.get('/', async (req, res) => {
  try {
    const u = await yo(req);
    if (!u || !u.gimnasioId) return res.status(403).json({ error: 'Sin gimnasio' });
    const where = { gimnasioId: u.gimnasioId, oculta: false };
    if (req.query.antes) {
      const d = new Date(String(req.query.antes));
      if (!isNaN(d.getTime())) where.creadoEn = { lt: d };
    }
    const filas = await prisma.publicacion.findMany({
      where,
      orderBy: { creadoEn: 'desc' },
      take: 20,
      include: {
        reacciones: { select: { usuarioId: true } },
        _count: { select: { comentarios: true } },
      },
    });
    const ids = [...new Set(filas.map((f) => f.usuarioId))];
    const autores = ids.length
      ? await prisma.usuario.findMany({ where: { id: { in: ids } }, select: { id: true, nombre: true } })
      : [];
    const nombres = new Map(autores.map((a) => [a.id, nombreCorto(a.nombre)]));
    const posts = filas.map((f) => ({
      id: f.id,
      tipo: f.tipo,
      texto: f.texto,
      fotos: f.fotos,
      series: f.series,
      volumen: f.volumen,
      creadoEn: f.creadoEn,
      autor: nombres.get(f.usuarioId) || 'Socio',
      mio: f.usuarioId === u.id,
      reacciones: f.reacciones.length,
      yoReaccione: f.reacciones.some((r) => r.usuarioId === u.id),
      comentarios: f._count.comentarios,
    }));
    res.json({ posts, hayMas: filas.length === 20 });
  } catch (e) {
    res.status(500).json({ error: 'Error' });
  }
});

// Publicar una foto o un entrenamiento
router.post('/', async (req, res) => {
  try {
    const u = await yo(req);
    if (!u || !u.gimnasioId) return res.status(403).json({ error: 'Sin gimnasio' });
    const tipo = req.body && req.body.tipo === 'ENTRENO' ? 'ENTRENO' : 'FOTO';
    const texto = String((req.body && req.body.texto) || '').trim().slice(0, MAX_TEXTO) || null;
    const cloud = process.env.CLOUDINARY_CLOUD_NAME;
    const prefijo = 'https://res.cloudinary.com/' + cloud + '/';
    const fotos = (Array.isArray(req.body && req.body.fotos) ? req.body.fotos : [])
      .map(String)
      .filter((f) => cloud && f.startsWith(prefijo + 'image/upload/') && f.includes('/feed/' + u.gimnasioId + '/'))
      .slice(0, MAX_FOTOS);

    if (tipo === 'FOTO' && fotos.length === 0 && !texto) {
      return res.status(400).json({ error: 'Agregá una foto o un texto' });
    }

    const hace24 = new Date(Date.now() - 24 * 3600 * 1000);
    const hoy = await prisma.publicacion.count({ where: { usuarioId: u.id, creadoEn: { gte: hace24 } } });
    if (hoy >= MAX_POSTS_DIA) return res.status(429).json({ error: 'Llegaste al máximo de publicaciones de hoy' });

    let series = null;
    let volumen = null;
    if (tipo === 'ENTRENO') {
      const ult = await prisma.registro.findFirst({
        where: { usuarioId: u.id },
        orderBy: { creadoEn: 'desc' },
        select: { dia: true },
      });
      if (!ult) return res.status(400).json({ error: 'Todavía no registraste ningún entrenamiento' });
      const regs = await prisma.registro.findMany({ where: { usuarioId: u.id, dia: ult.dia } });
      series = regs.reduce((a, r) => a + (r.series || 0), 0);
      volumen = Math.round(regs.reduce((a, r) => a + (r.peso || 0) * (r.series || 0) * (r.repeticiones || 0), 0));
    }

    const p = await prisma.publicacion.create({
      data: { gimnasioId: u.gimnasioId, usuarioId: u.id, tipo, texto, fotos, series, volumen },
    });
    res.json({ ok: true, id: p.id });
  } catch (e) {
    res.status(500).json({ error: 'Error' });
  }
});

async function publicacionDelGimnasio(req, res) {
  const u = await yo(req);
  if (!u || !u.gimnasioId) { res.status(403).json({ error: 'Sin gimnasio' }); return {}; }
  const p = await prisma.publicacion.findUnique({ where: { id: req.params.id } });
  if (!p || p.gimnasioId !== u.gimnasioId) { res.status(404).json({ error: 'No existe' }); return {}; }
  return { u, p };
}

// Reaccionar / quitar reacción
router.post('/:id/reaccion', async (req, res) => {
  try {
    const { u, p } = await publicacionDelGimnasio(req, res);
    if (!p) return;
    const clave = { publicacionId_usuarioId: { publicacionId: p.id, usuarioId: u.id } };
    const ya = await prisma.feedReaccion.findUnique({ where: clave });
    if (ya) await prisma.feedReaccion.delete({ where: clave });
    else await prisma.feedReaccion.create({ data: { publicacionId: p.id, usuarioId: u.id } });
    const total = await prisma.feedReaccion.count({ where: { publicacionId: p.id } });
    res.json({ yoReaccione: !ya, reacciones: total });
  } catch (e) {
    res.status(500).json({ error: 'Error' });
  }
});

router.get('/:id/comentarios', async (req, res) => {
  try {
    const { p } = await publicacionDelGimnasio(req, res);
    if (!p) return;
    const filas = await prisma.feedComentario.findMany({
      where: { publicacionId: p.id },
      orderBy: { creadoEn: 'asc' },
      take: 100,
    });
    const ids = [...new Set(filas.map((f) => f.usuarioId))];
    const autores = ids.length
      ? await prisma.usuario.findMany({ where: { id: { in: ids } }, select: { id: true, nombre: true } })
      : [];
    const nombres = new Map(autores.map((a) => [a.id, nombreCorto(a.nombre)]));
    res.json({
      comentarios: filas.map((f) => ({ id: f.id, texto: f.texto, creadoEn: f.creadoEn, autor: nombres.get(f.usuarioId) || 'Socio' })),
    });
  } catch (e) {
    res.status(500).json({ error: 'Error' });
  }
});

router.post('/:id/comentarios', async (req, res) => {
  try {
    const { u, p } = await publicacionDelGimnasio(req, res);
    if (!p) return;
    const texto = String((req.body && req.body.texto) || '').trim().slice(0, 300);
    if (!texto) return res.status(400).json({ error: 'Escribí algo' });
    const c = await prisma.feedComentario.create({ data: { publicacionId: p.id, usuarioId: u.id, texto } });
    res.json({ ok: true, id: c.id });
  } catch (e) {
    res.status(500).json({ error: 'Error' });
  }
});

// Borrar: el autor, o un administrador de ese mismo gimnasio
router.delete('/:id', async (req, res) => {
  try {
    const { u, p } = await publicacionDelGimnasio(req, res);
    if (!p) return;
    if (p.usuarioId !== u.id && u.rol !== 'ADMIN') return res.status(403).json({ error: 'No permitido' });
    await prisma.publicacion.delete({ where: { id: p.id } });
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: 'Error' });
  }
});

export default router;
