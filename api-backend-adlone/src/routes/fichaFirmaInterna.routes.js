import express from 'express';
import { protectInternalService } from '../middlewares/protectInternalService.js';
import fichaFirmaService from '../services/fichaFirma.service.js';
import puestaMarchaService from '../services/puestaMarcha.service.js';
import verificacionMuestreadorService from '../services/verificacionTemperaturaMuestreador.js';
import { successResponse, errorResponse } from '../utils/response.js';
import logger from '../utils/logger.js';

// Lo que un muestreador ve, firma y rellena desde ADL SAMPLING: fichas de entrega de equipos (aceptar o rechazar),
// verificaciones de temperatura (firmar o devolver) y la Puesta en Marcha de los equipos que recibió (rellenarla).
// Solo servidor a servidor: api-app-mam valida la sesión del muestreador y manda su id con la clave interna. Montada en /api/firmas-fichas-interno.
const router = express.Router();
router.use(protectInternalService);

const manejar = (fn, mensaje) => async (req, res) => {
    const idMuestreador = Number(req.params.idMuestreador);
    const idDocumento = req.params.idFicha ?? req.params.idVerificacion ?? req.params.idPuesta;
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
    // Puestas en marcha por rellenar: se habilitan cuando el muestreador firma la recepción del equipo.
    puestas_marcha: await puestaMarchaService.pendientesMuestreador(m),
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

// ── Puesta en Marcha del equipo recibido (OI-FoGe-42): la rellena el muestreador; después la firma el Área Técnica y
// al final Gestión de Calidad da el visto bueno. Antes de /:idFicha para que no tome «puestas-marcha» como una ficha.
router.get('/puestas-marcha/opciones', async (req, res) => {
    try {
        return successResponse(res, await puestaMarchaService.opcionesFormulario());
    } catch (e) {
        logger.error('No se pudieron leer las opciones del formulario:', e);
        return errorResponse(res, 'No se pudieron leer las opciones del formulario', 500);
    }
});

router.get('/muestreador/:idMuestreador/puestas-marcha/:idPuesta/pdf', manejar(async (req, res, m, pm) =>
    enviarPdf(res, (await puestaMarchaService.pdfMuestreador(pm, m)).buffer), 'No se pudo generar el formulario'));

router.post('/muestreador/:idMuestreador/puestas-marcha/:idPuesta/rellenar', manejar(async (req, res, m, pm) =>
    successResponse(res, await puestaMarchaService.rellenarMuestreador(pm, req.body || {}, m), 'Puesta en marcha rellenada'), 'No se pudo rellenar la puesta en marcha'));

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
