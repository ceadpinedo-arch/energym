import { Router } from 'express';
import crypto from 'crypto';
import { prisma } from '../prisma.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

const AVATARES = ['lobo', 'grifo', 'leon', 'dragon', 'pegaso', 'fenix', 'pesa', 'boxeo', 'yoga', 'correr'];

router.get('/mio', async (req, res) => {
  try {
    const u = await prisma.usuario.findUnique({ where: { id: req.usuario.id }, select: { fotoUrl: true } });
    res.json({ fotoUrl: u ? u.fotoUrl : null });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error' });
  }
});

// Datos para subir la foto de perfil directo a Cloudinary (recortada a 256x256 centrada en la cara)
router.get('/firma', async (req, res) => {
  try {
    const u = await prisma.usuario.findUnique({ where: { id: req.usuario.id }, select: { gimnasioId: true } });
    const cloud = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const secret = process.env.CLOUDINARY_API_SECRET;
    if (!u || !u.gimnasioId) return res.status(403).json({ error: 'Sin gimnasio' });
    if (!cloud || !apiKey || !secret) return res.status(503).json({ error: 'Fotos no configuradas en el servidor' });
    const timestamp = Math.floor(Date.now() / 1000);
    const folder = 'perfil/' + u.gimnasioId;
    const transformation = 'c_fill,g_face,h_256,w_256,q_auto';
    const aFirmar = 'folder=' + folder + '&timestamp=' + timestamp + '&transformation=' + transformation;
    const signature = crypto.createHash('sha1').update(aFirmar + secret).digest('hex');
    res.json({ cloudName: cloud, apiKey: apiKey, timestamp: timestamp, folder: folder, transformation: transformation, signature: signature });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error' });
  }
});

// Guarda la foto (URL de Cloudinary) o un avatar ("avatar:leon"). null = quitar.
router.put('/foto', async (req, res) => {
  try {
    const v = req.body ? req.body.foto : null;
    let valor = null;
    if (v) {
      const s = String(v);
      const cloud = process.env.CLOUDINARY_CLOUD_NAME;
      if (s.indexOf('avatar:') === 0 && AVATARES.indexOf(s.slice(7)) >= 0) {
        valor = s;
      } else if (cloud && s.indexOf('https://res.cloudinary.com/' + cloud + '/') === 0 && s.length < 500) {
        valor = s;
      } else {
        return res.status(400).json({ error: 'Foto no valida' });
      }
    }
    await prisma.usuario.update({ where: { id: req.usuario.id }, data: { fotoUrl: valor } });
    res.json({ fotoUrl: valor });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error' });
  }
});

export default router;
