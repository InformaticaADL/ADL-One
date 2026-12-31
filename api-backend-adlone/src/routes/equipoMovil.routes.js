import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import equipoMovilService from '../services/equipoMovil.service.js';
import { successResponse, errorResponse } from '../utils/response.js';
import logger from '../utils/logger.js';

// Ficha del equipo desde el celular (QR único impreso/mostrado para ese equipo). Montada en /firma/equipo: dentro de
// /firma/, que es lo que publica nginx, para que funcione desde cualquier red. NO pide inicio de sesión: el QR lleva un
// token temporal (5 minutos) generado desde ADL One; con él se ve, de solo lectura, toda la información del equipo
// (datos, puestas en marcha, verificaciones e historial) y abrir sus fichas en PDF. Pasados los 5 minutos el enlace deja de funcionar.
const router = express.Router();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.resolve(__dirname, '../public/equipo-movil');

router.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    // Igual que la vista móvil de temperatura, sin «upgrade-insecure-requests» (la red local va por http).
    res.setHeader('Content-Security-Policy', [
        "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
        "connect-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
    ].join('; '));
    res.removeHeader('Cross-Origin-Opener-Policy');
    res.removeHeader('Origin-Agent-Cluster');
    res.removeHeader('Strict-Transport-Security');
    next();
});
router.use(express.json({ limit: '1mb' }));

router.get('/', (req, res) => {
    // Sin la barra final, «app.js» se buscaría en /firma/: se redirige a /firma/equipo/.
    const [ruta, query] = req.originalUrl.split('?');
    if (!ruta.endsWith('/')) return res.redirect(301, `${ruta}/${query ? `?${query}` : ''}`);
    return res.sendFile(path.join(DIR, 'index.html'));
});
router.get('/app.js', (req, res) => res.sendFile(path.join(DIR, 'app.js')));
router.get('/app.css', (req, res) => res.sendFile(path.join(DIR, 'app.css')));

// Toda la información del equipo (datos, puestas, verificaciones, historial) a partir del token temporal del QR.
// Sin inicio de sesión: el token (válido 5 minutos) es la única llave.
router.get('/api/equipo', async (req, res) => {
    try {
        return successResponse(res, await equipoMovilService.info(req.query.t));
    } catch (e) {
        if (e.statusCode) return errorResponse(res, e.message, e.statusCode);
        logger.error('[EquipoMovil] info:', e);
        return errorResponse(res, 'No se pudo leer la información del equipo', 500);
    }
});

// Abre una ficha vinculada al equipo como PDF (inline, para verla en el celular). El token temporal del QR es la única
// llave; el servicio verifica que la ficha pertenezca al equipo de ese token. tipo: puesta | verif-temp | verif-caudal.
router.get('/api/documento/:tipo/:id', async (req, res) => {
    try {
        const { buffer, nombre } = await equipoMovilService.documento(req.query.t, req.params.tipo, req.params.id);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(nombre || 'documento.pdf')}"`);
        res.setHeader('Cache-Control', 'no-store');
        return res.send(buffer);
    } catch (e) {
        if (e.statusCode) return errorResponse(res, e.message, e.statusCode);
        logger.error('[EquipoMovil] documento:', e);
        return errorResponse(res, 'No se pudo abrir el documento', 500);
    }
});

export default router;
