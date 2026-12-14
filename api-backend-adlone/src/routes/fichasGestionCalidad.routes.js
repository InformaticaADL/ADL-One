import express from 'express';
import { authenticate } from '../middlewares/auth.middleware.js';
import { verifyPermission } from '../middlewares/verifyPermission.js';
import fichasGestionCalidadService from '../services/fichasGestionCalidad.service.js';
import documentoVersionesService from '../services/documentoVersiones.service.js';
import { successResponse, errorResponse } from '../utils/response.js';
import logger from '../utils/logger.js';

// Fichas Gestión de Calidad (formularios OI-FoGe-Rhu). Montada en /api/fichas-gestion-calidad.
// Solo se ven: la lista y la vista en PDF de cada formulario. Mismo permiso con que se entra a Gestión de Calidad.
const router = express.Router();
router.use(authenticate, verifyPermission(['GC_ACCESO', 'GC_EQUIPOS', 'MA_A_GEST_EQUIPO']));

router.get('/', (req, res) => {
    try {
        return successResponse(res, fichasGestionCalidadService.listar());
    } catch (e) {
        logger.error('No se pudieron listar las fichas de Gestión de Calidad:', e);
        return errorResponse(res, 'No se pudieron listar las fichas', 500);
    }
});

// Búsqueda dentro del contenido de todos los formularios (?q=). Va antes de /:id para que «buscar» no se tome como id.
router.get('/buscar', async (req, res) => {
    try {
        return successResponse(res, await fichasGestionCalidadService.buscar(req.query.q));
    } catch (e) {
        if (e.statusCode) return errorResponse(res, e.message, e.statusCode);
        logger.error('No se pudo buscar en las fichas de Gestión de Calidad:', e);
        return errorResponse(res, 'No se pudo buscar en las fichas', 500);
    }
});

router.get('/:id/vista', async (req, res) => {
    try {
        // Si Gestión de Calidad la reemplazó en Revisión documental, se muestra la versión vigente subida.
        const { ruta, nombre } = await documentoVersionesService.vistaFicha(req.params.id).catch(() => fichasGestionCalidadService.rutaVista(req.params.id));
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(nombre)}`);
        res.setHeader('Cache-Control', 'no-store');
        return res.sendFile(ruta);
    } catch (e) {
        if (e.statusCode) return errorResponse(res, e.message, e.statusCode);
        logger.error('No se pudo abrir la ficha de Gestión de Calidad:', e);
        return errorResponse(res, 'No se pudo abrir la ficha', 500);
    }
});

export default router;
