import express from 'express';
import { authenticate } from '../middlewares/auth.middleware.js';
import { verifyPermission } from '../middlewares/verifyPermission.js';
import prestamoEquipoService from '../services/prestamoEquipo.service.js';
import { successResponse, errorResponse } from '../utils/response.js';
import logger from '../utils/logger.js';

// Préstamos temporales de equipos. Montada en /api/prestamos-equipo. La solicitud se crea y se aprueba en Solicitudes
// (URS); aquí están el registro, la devolución anticipada y el máximo de días.
const router = express.Router();
router.use(authenticate);

const manejar = (fn, mensaje) => async (req, res) => {
    try {
        return await fn(req, res);
    } catch (e) {
        if (e.statusCode) return errorResponse(res, e.message, e.statusCode);
        logger.error(`${mensaje}:`, e);
        return errorResponse(res, mensaje, 500);
    }
};

// Ver el registro: Gestión de Calidad y Área Técnica (los de equipos y puesta en marcha).
const VER = ['GC_ACCESO', 'GC_EQUIPOS', 'MA_A_GEST_EQUIPO', 'GC_PM_FIRMA_TECNICA', 'GC_PM_FIRMA_CALIDAD', 'AI_MA_SOLICITUDES'];
// Devolver antes del plazo: Área Técnica (y Gestión de Calidad).
const DEVOLVER = ['MA_A_GEST_EQUIPO', 'GC_PM_FIRMA_TECNICA', 'AI_MA_SOLICITUDES', 'GC_EQUIPOS'];
// Cambiar el máximo de días: Gestión de Calidad.
const CONFIGURAR = ['GC_EQUIPOS', 'GC_PM_FIRMA_CALIDAD'];
// El formulario de la solicitud: quien puede pedirla.
const PEDIR = ['AI_MA_CREAR_SOLICITUD', ...VER];

router.get('/', verifyPermission(VER), manejar(async (req, res) => successResponse(res, await prestamoEquipoService.listar()), 'No se pudieron leer los préstamos'));
// Para el formulario: sede y encargado del equipo, sede de quien lo recibe, si pide puesta en marcha y el máximo de días.
router.get('/revisar', verifyPermission(PEDIR), manejar(async (req, res) =>
    successResponse(res, await prestamoEquipoService.revisar(req.query.equipo || null, req.query.destino || null)), 'No se pudo revisar el préstamo'));
router.put('/configuracion', verifyPermission(CONFIGURAR), manejar(async (req, res) =>
    successResponse(res, await prestamoEquipoService.guardarDiasMaximo(req.body?.tipo, req.body?.dias_maximo, req.user?.id), 'Máximo de días guardado'), 'No se pudo guardar el máximo de días'));
router.get('/:id', verifyPermission(VER), manejar(async (req, res) => successResponse(res, await prestamoEquipoService.obtener(req.params.id)), 'No se pudo leer el préstamo'));
router.post('/:id/devolver', verifyPermission(DEVOLVER), manejar(async (req, res) =>
    successResponse(res, await prestamoEquipoService.devolver(req.params.id, { observacion: req.body?.observacion }, req.user), 'Equipo devuelto'), 'No se pudo devolver el equipo'));

export default router;
