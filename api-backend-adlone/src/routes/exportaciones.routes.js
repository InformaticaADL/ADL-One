import express from 'express';
import { authenticate } from '../middlewares/auth.middleware.js';
import { verifyPermission } from '../middlewares/verifyPermission.js';
import exportacionesService from '../services/exportaciones.service.js';
import { errorResponse } from '../utils/response.js';
import logger from '../utils/logger.js';
import { acotarCuerpoGem } from '../middlewares/empresaGem.middleware.js';

// Botón «Exportar» (exploración de fichas y calendario). Montada en /api/exportaciones.
const router = express.Router();
router.use(authenticate);

const TIPOS = {
    pdf: 'application/pdf',
    excel: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

const entregar = (fn) => async (req, res) => {
    const formato = req.body?.formato === 'excel' ? 'excel' : 'pdf';
    try {
        await acotarCuerpoGem(req, { fichas: Array.isArray(req.body?.ids) ? req.body.ids : [] }); // el rol GEM solo exporta fichas de su lista de empresas
        const buffer = await fn(req.body || {}, formato);
        res.setHeader('Content-Type', TIPOS[formato]);
        res.setHeader('Content-Disposition', `attachment; filename="exportacion.${formato === 'excel' ? 'xlsx' : 'pdf'}"`);
        return res.send(Buffer.from(buffer));
    } catch (e) {
        if (e.statusCode && e.statusCode < 500) return errorResponse(res, e.message, e.statusCode);
        logger.error('Error al exportar:', e);
        return errorResponse(res, 'No se pudo generar el archivo', 500);
    }
};

router.post('/fichas', verifyPermission(['FI_EXP_MC', 'MU_EXP']), entregar((body, formato) => exportacionesService.fichas(body.ids, formato)));
router.post('/calendario', verifyPermission(['MA_CALENDARIO_ACCESO', 'FI_EXP_MC', 'MU_EXP']), entregar((body, formato) => exportacionesService.calendario({ ...body, formato })));

export default router;
