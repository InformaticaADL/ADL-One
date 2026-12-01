import express from 'express';
import { protectInternalService } from '../middlewares/protectInternalService.js';
import fichaFirmaService from '../services/fichaFirma.service.js';
import verificacionMuestreadorService from '../services/verificacionTemperaturaMuestreador.js';
import { successResponse, errorResponse } from '../utils/response.js';
import logger from '../utils/logger.js';

// Lo que un muestreador ve y firma desde ADL SAMPLING: fichas de entrega de equipos (aceptar o rechazar) y verificaciones de temperatura (firmar o
// devolver). Solo servidor a servidor: api-app-mam valida la sesión del muestreador y manda su id con la clave interna. Montada en /api/firmas-fichas-interno.
const router = express.Router();
router.use(protectInternalService);

const manejar = (fn, mensaje) => async (req, res) => {
    const idMuestreador = Number(req.params.idMuestreador);
    const idDocumento = req.params.idFicha ?? req.params.idVerificacion;
    const idFicha = idDocumento === undefined ? null : Number(idDocumento);
    if (!Number.isInteger(idMuestreador) || idMuestreador <= 0 || (idFicha !== null && !Number.isInteger(idFicha))) return errorResponse(res, 'Solicitud no válida', 400);
    try {
        return await fn(req, res, idMuestreador, idFicha);
    } catch (e) {
        if (e.statusCode && (e.statusCode < 500 || e.statusCode === 503)) return errorResponse(res, e.message, e.statusCode);
        logger.error(`${mensaje}:`, e);
        return errorResponse(res, mensaje, 500);
    }
};

router.get('/muestreador/:idMuestreador/pendientes', manejar(async (req, res, m) => successResponse(res, {
    ...(await fichaFirmaService.pendientesMuestreador(m)),
    firma_registrada: await verificacionMuestreadorService.tieneFirma(m),
    verificaciones: await verificacionMuestreadorService.pendientes(m),
}), 'No se pudieron leer los documentos por firmar'));

router.get('/muestreador/:idMuestreador/historial', manejar(async (req, res, m) => successResponse(res, {
    fichas: await fichaFirmaService.historialMuestreador(m),
    verificaciones: await verificacionMuestreadorService.historial(m),
}), 'No se pudo leer el historial de documentos'));

const enviarPdf = (res, buffer) => {
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Cache-Control', 'no-store');
    return res.send(buffer);
};

router.get('/muestreador/:idMuestreador/verificaciones/:idVerificacion/pdf', manejar(async (req, res, m, v) =>
    enviarPdf(res, (await verificacionMuestreadorService.pdf(v, m)).buffer), 'No se pudo generar la verificación'));

router.post('/muestreador/:idMuestreador/verificaciones/:idVerificacion/firmar', manejar(async (req, res, m, v) =>
    successResponse(res, await verificacionMuestreadorService.firmar(v, m), 'Verificación firmada'), 'No se pudo registrar la firma'));

router.post('/muestreador/:idMuestreador/verificaciones/:idVerificacion/con-error', manejar(async (req, res, m, v) =>
    successResponse(res, await verificacionMuestreadorService.observar(v, m, req.body?.motivo), 'Verificación devuelta'), 'No se pudo devolver la verificación'));

router.get('/muestreador/:idMuestreador/:idFicha/pdf', manejar(async (req, res, m, f) => {
    const { buffer } = await fichaFirmaService.pdfMuestreador(f, m);
    return enviarPdf(res, buffer);
}, 'No se pudo generar la ficha'));

router.post('/muestreador/:idMuestreador/:idFicha/aceptar', manejar(async (req, res, m, f) =>
    successResponse(res, await fichaFirmaService.aceptar(f, m), 'Equipo aceptado'), 'No se pudo registrar la aceptación'));

router.post('/muestreador/:idMuestreador/:idFicha/rechazar', manejar(async (req, res, m, f) =>
    successResponse(res, await fichaFirmaService.rechazar(f, m, req.body?.motivo), 'Rechazo registrado'), 'No se pudo registrar el rechazo'));

export default router;
