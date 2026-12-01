import express from 'express';
import { protectInternalService } from '../middlewares/protectInternalService.js';
import ursController from '../controllers/urs.controller.js';
import ursService from '../services/urs.service.js';
import { successResponse, errorResponse } from '../utils/response.js';
import logger from '../utils/logger.js';

// El chat de una solicitud desde ADL SAMPLING. Solo servidor a servidor: api-app-mam valida la sesión del muestreador, guarda su mensaje y usa estas rutas
// para avisar al equipo y para leer los archivos que se adjuntaron en la web. Montada en /api/urs-interno.
const router = express.Router();
router.use(protectInternalService);

router.post('/mensaje-muestreador', async (req, res) => {
    const idSolicitud = Number(req.body?.id_solicitud);
    const idComentario = Number(req.body?.id_comentario);
    if (!Number.isInteger(idSolicitud) || idSolicitud <= 0 || !Number.isInteger(idComentario) || idComentario <= 0) {
        return errorResponse(res, 'id_solicitud e id_comentario son obligatorios', 400);
    }
    try {
        const avisado = await ursService.avisarMensajeDeMuestreador(idSolicitud, idComentario);
        return avisado ? successResponse(res, { ok: true }, 'Aviso enviado') : errorResponse(res, 'No hay un mensaje de muestreador con esos datos', 404);
    } catch (e) {
        logger.error('No se pudo avisar el mensaje del muestreador:', e);
        return errorResponse(res, 'No se pudo avisar el mensaje', 500);
    }
});

router.get('/adjunto/:idAdjunto', (req, res) => ursController.downloadAttachment(req, res));

export default router;
