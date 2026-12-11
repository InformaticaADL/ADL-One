import express from 'express';
import path from 'path';
import multer from 'multer';
import { fileURLToPath } from 'url';
import logger from '../utils/logger.js';
import escaneoRemotoService from '../services/escaneoRemoto.service.js';
import { CARPETA_TEMPORAL } from '../services/contrataciones.service.js';
import { successResponse, errorResponse } from '../utils/response.js';

// Página pública que abre el celular al escanear el QR de «Escanear con el celular» (sin login: la llave es el token de
// un solo uso). Toma una foto por hoja con la cámara del teléfono y las envía; el servidor arma un PDF. Montada en
// /firma/escaneo (dentro de /firma/, que es lo que publica nginx en el servidor).
const router = express.Router();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.resolve(__dirname, '../public/escaneo-remoto');
const TOKEN = /^[a-f0-9]{64}$/;
const MAX_HOJAS = 40;

router.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    // Mismo CSP que la firma con el celular, sin «upgrade-insecure-requests» (la red local va por http).
    res.setHeader('Content-Security-Policy', [
        "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
        "connect-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
    ].join('; '));
    res.removeHeader('Cross-Origin-Opener-Policy');
    res.removeHeader('Origin-Agent-Cluster');
    res.removeHeader('Strict-Transport-Security');
    next();
});

const manejar = (fn) => async (req, res) => {
    if (!TOKEN.test(req.params.token || '')) return errorResponse(res, 'Enlace no válido', 400);
    try {
        return await fn(req, res);
    } catch (e) {
        if (e.statusCode && e.statusCode < 500) return errorResponse(res, e.message, e.statusCode);
        logger.error('[EscaneoRemoto]', e);
        return errorResponse(res, 'No se pudo guardar el documento escaneado', 500);
    }
};

const recibir = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 12 * 1024 * 1024, files: MAX_HOJAS },
    fileFilter: (req, file, cb) => (['image/jpeg', 'image/png'].includes(file.mimetype) ? cb(null, true) : cb(new Error('Solo se aceptan fotos (JPG o PNG).'))),
});
const recibirHojas = (req, res, next) => recibir.array('hojas', MAX_HOJAS)(req, res, (err) => {
    if (!err) return next();
    const mensaje = err.code === 'LIMIT_FILE_SIZE' ? 'Una hoja supera los 12 MB.'
        : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE' ? `Máximo ${MAX_HOJAS} hojas por documento.`
            : (err.message || 'No se pudieron recibir las hojas');
    return errorResponse(res, mensaje, 400);
});

router.get('/escaneo.js', (req, res) => res.sendFile(path.join(DIR, 'escaneo.js')));
router.get('/:token', (req, res) => {
    if (!TOKEN.test(req.params.token)) return res.status(400).send('Enlace no válido');
    return res.sendFile(path.join(DIR, 'index.html'));
});
router.get('/:token/info', manejar(async (req, res) => successResponse(res, escaneoRemotoService.info(req.params.token))));
router.post('/:token/enviar', recibirHojas, manejar(async (req, res) =>
    successResponse(res, await escaneoRemotoService.recibir(req.params.token, req.files, CARPETA_TEMPORAL), 'Documento guardado')));

export default router;
