import express from 'express';
import { authenticate } from '../middlewares/auth.middleware.js';
import { verifyPermission } from '../middlewares/verifyPermission.js';
import programaMantencionService from '../services/programaMantencion.service.js';
import { successResponse, errorResponse } from '../utils/response.js';
import logger from '../utils/logger.js';

// OI-FoGe-23 · Programa de Mantención y Calibración Externa de Equipos. Montada en /api/programa-mantencion.
// Se genera desde Inventario > Plan y desde Calidad > Revisión documental.
const router = express.Router();
router.use(authenticate);
router.use(verifyPermission(['MA_A_GEST_EQUIPO', 'GC_ACCESO', 'GC_EQUIPOS', 'GC_VERIF_TEMP']));

const manejar = (fn, mensaje) => async (req, res) => {
    try {
        return await fn(req, res);
    } catch (e) {
        if (e.statusCode && e.statusCode < 500) return errorResponse(res, e.message, e.statusCode);
        if (e.statusCode === 503) return errorResponse(res, e.message, 503);
        logger.error(`${mensaje}:`, e);
        return errorResponse(res, mensaje, 500);
    }
};

const enviarPdf = (res, buffer) => {
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Cache-Control', 'no-store');
    return res.send(buffer);
};

router.get('/datos', manejar(async (req, res) =>
    successResponse(res, await programaMantencionService.datos(req.query.anio)), 'No se pudo armar el programa'));

router.get('/pdf', manejar(async (req, res) => {
    const { buffer } = await programaMantencionService.pdf(req.query.anio, { actualizacion: req.query.actualizacion });
    return enviarPdf(res, buffer);
}, 'No se pudo generar el programa'));

router.post('/guardar', manejar(async (req, res) =>
    successResponse(res, await programaMantencionService.guardar(req.body?.anio, { actualizacion: req.body?.actualizacion }, req.user), 'Programa guardado'),
'No se pudo guardar el programa'));

router.get('/versiones', manejar(async (req, res) =>
    successResponse(res, await programaMantencionService.versiones(req.query.anio || null)), 'No se pudieron leer las versiones'));

router.get('/versiones/:id/pdf', manejar(async (req, res) => {
    const { buffer } = await programaMantencionService.pdfVersion(req.params.id);
    return enviarPdf(res, buffer);
}, 'No se pudo abrir la versión'));

export default router;
