import express from 'express';
import fs from 'fs';
import multer from 'multer';
import { authenticate } from '../middlewares/auth.middleware.js';
import { verifyPermission } from '../middlewares/verifyPermission.js';
import revisionDocumentalService from '../services/revisionDocumental.service.js';
import documentoVersionesService, { CARPETA_TEMPORAL } from '../services/documentoVersiones.service.js';
import { extensionDe } from '../services/codigoDocumento.js';
import { successResponse, errorResponse } from '../utils/response.js';
import logger from '../utils/logger.js';

// Fechas de revisión documental de los formularios. Montada en /api/revision-documental.
// Verlas, cualquiera con sesión; cambiarlas pide el permiso de Gestión de Calidad.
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

const permiso = verifyPermission(['GC_EQUIPOS', 'MA_A_GEST_EQUIPO']);

router.get('/', manejar(async (req, res) => successResponse(res, await revisionDocumentalService.listar()), 'No se pudieron leer las fechas de revisión'));
// Formato en blanco de una ficha, para revisarlo: es la plantilla vacía con el encabezado vigente, sin datos,
// así que basta tener sesión (igual que ver las fechas). Lo usan los botones «Ver formato de ficha».
router.get('/formato/:codigo', manejar(async (req, res) => {
    const buffer = await revisionDocumentalService.vistaPrevia(req.params.codigo, {});
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Cache-Control', 'no-store');
    return res.send(buffer);
}, 'No se pudo generar el formato'));

// Vista previa del formulario con el encabezado que se está editando (no guarda nada).
router.post('/documentos/:codigo/vista-previa', permiso, manejar(async (req, res) => {
    const buffer = await revisionDocumentalService.vistaPrevia(req.params.codigo, req.body || {});
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Cache-Control', 'no-store');
    return res.send(buffer);
}, 'No se pudo generar la vista previa'));
router.put('/documentos/:codigo', permiso, manejar(async (req, res) =>
    successResponse(res, await revisionDocumentalService.guardarDocumento(req.params.codigo, req.body || {}, req.user?.id), 'Encabezado del documento guardado'),
'No se pudo guardar el encabezado del documento'));
// Dejar obsoleto un formato y reemplazarlo por el documento nuevo del mismo código (observación + archivo, en un paso).
const MAX_MB = 50;
const subir = multer({
    storage: multer.diskStorage({
        destination: (req, file, cb) => { fs.mkdirSync(CARPETA_TEMPORAL, { recursive: true }); cb(null, CARPETA_TEMPORAL); },
        filename: (req, file, cb) => cb(null, `subida-${Date.now()}-${Math.round(Math.random() * 1e9)}`),
    }),
    limits: { fileSize: MAX_MB * 1024 * 1024 },
    fileFilter: (req, file, cb) => (extensionDe(file.mimetype, file.originalname)
        ? cb(null, true) : cb(new Error('Formato no permitido: suba un PDF, Word (.docx), Excel (.xlsx), JPG o PNG'))),
});
const subirArchivo = (req, res, next) => subir.single('archivo')(req, res, (err) => {
    if (!err) return next();
    return errorResponse(res, err.code === 'LIMIT_FILE_SIZE' ? `El archivo supera el máximo de ${MAX_MB} MB` : (err.message || 'No se pudo procesar el archivo'), 400);
});
router.post('/documentos/:codigo/reemplazar', permiso, subirArchivo, manejar(async (req, res) => {
    // multer deja el nombre original en latin1; se pasa a UTF-8 para las tildes.
    if (req.file) req.file.originalname = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
    const r = await documentoVersionesService.reemplazar(req.params.codigo, req.file, req.body || {}, req.user?.id);
    const { verificado } = r;
    return successResponse(res, { ...(await revisionDocumentalService.listar()), ...r },
        verificado ? 'Formato reemplazado: el anterior quedó obsoleto' : 'Formato reemplazado (el código no se pudo revisar: la lectura de escaneos está apagada)');
}, 'No se pudo reemplazar el formato'));
// PDF vigente de una ficha de Contrataciones (OI-FoGe-Rhu-NN), para verla.
router.get('/fichas/:codigo/vista', manejar(async (req, res) => {
    const { ruta, nombre } = await documentoVersionesService.vistaFicha(req.params.codigo);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(nombre)}`);
    res.setHeader('Cache-Control', 'no-store');
    return res.sendFile(ruta);
}, 'No se pudo abrir la ficha'));
// Archivo de una versión. El vigente lo abre cualquiera con sesión; uno obsoleto, solo Gestión de Calidad (queda como
// registro, pero ya no se debe usar).
router.get('/versiones/:id/archivo', manejar(async (req, res) => {
    const a = await documentoVersionesService.archivo(req.params.id);
    if (a.estado !== 'VIGENTE' && !['GC_EQUIPOS', 'MA_A_GEST_EQUIPO'].some((p) => (req.user?.permissions || []).includes(p))) {
        return errorResponse(res, 'Este formato está obsoleto: ya no se debe usar.', 403);
    }
    const enLinea = a.tipo === 'application/pdf' || a.tipo.startsWith('image/');
    res.setHeader('Content-Type', a.tipo);
    res.setHeader('Content-Disposition', `${enLinea ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.nombre)}`);
    res.setHeader('Cache-Control', 'no-store');
    return res.sendFile(a.ruta);
}, 'No se pudo abrir el documento'));
router.put('/:anio', permiso, manejar(async (req, res) =>
    successResponse(res, await revisionDocumentalService.guardar({ ...req.body, anio: req.params.anio }, req.user?.id), 'Fecha de revisión guardada'),
'No se pudo guardar la fecha de revisión'));
router.delete('/:anio', permiso, manejar(async (req, res) =>
    successResponse(res, await revisionDocumentalService.eliminar(req.params.anio), 'Fecha de revisión eliminada'), 'No se pudo eliminar la fecha de revisión'));

export default router;
