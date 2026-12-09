import express from 'express';
import { authenticate } from '../middlewares/auth.middleware.js';
import { verifyPermission } from '../middlewares/verifyPermission.js';
import informeLaboratorioService from '../services/informeLaboratorio.service.js';
import { successResponse, errorResponse } from '../utils/response.js';
import logger from '../utils/logger.js';

// Número de informe de laboratorio de un muestreo completado. Montada en /api/informe-laboratorio. Lo escribe GEM (permiso GEM_REALIZADO).
const router = express.Router();
router.use(authenticate);

const manejar = (fn, mensaje) => async (req, res) => {
    const idAgendamam = Number(req.params.idAgendamam);
    if (!Number.isInteger(idAgendamam) || idAgendamam <= 0) return errorResponse(res, 'Muestreo no válido', 400);
    try {
        return await fn(req, res, idAgendamam);
    } catch (e) {
        if (e.statusCode && (e.statusCode < 500 || e.statusCode === 503)) return errorResponse(res, e.message, e.statusCode);
        logger.error(`${mensaje}:`, e);
        return errorResponse(res, mensaje, 500);
    }
};

router.get('/:idAgendamam', manejar(async (req, res, id) =>
    successResponse(res, await informeLaboratorioService.obtener(id, req.user), 'Informe de laboratorio'), 'No se pudo leer el informe de laboratorio'));

router.put('/:idAgendamam', verifyPermission('GEM_REALIZADO'), manejar(async (req, res, id) =>
    successResponse(res, await informeLaboratorioService.guardar(id, req.body, req.user), 'Informe de laboratorio guardado'), 'No se pudo guardar el informe de laboratorio'));

export default router;
