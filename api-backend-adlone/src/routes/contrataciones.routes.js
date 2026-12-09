import express from 'express';
import fs from 'fs';
import multer from 'multer';
import { authenticate } from '../middlewares/auth.middleware.js';
import { verifyPermission } from '../middlewares/verifyPermission.js';
import contratacionesService, { CARPETA_TEMPORAL, tiposDocumento } from '../services/contrataciones.service.js';
import { pdfFormulario } from '../services/contrataciones.pdf.js';
import { crearZip } from '../utils/zip.js';
import { successResponse, errorResponse } from '../utils/response.js';
import logger from '../utils/logger.js';

// Gestión de Calidad › Contrataciones (ruta de ingreso y capacitación). Montada en /api/contrataciones.
const router = express.Router();
router.use(authenticate);
const permiso = verifyPermission(['GC_ACCESO', 'GC_EQUIPOS', 'MA_A_GEST_EQUIPO']);

const manejar = (fn, mensaje) => async (req, res) => {
    try {
        return await fn(req, res);
    } catch (e) {
        if (e.statusCode) return errorResponse(res, e.message, e.statusCode);
        logger.error(`${mensaje}:`, e);
        return errorResponse(res, mensaje, 500);
    }
};
const enviarPdf = (res, buffer, nombre) => {
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(nombre)}"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(buffer);
};
const codigoValido = (c) => /^Rhu-\d{2}$/.test(String(c || ''));

// Documentos firmados: llegan a una carpeta temporal y el servicio los mueve a la carpeta del proceso.
const MAX_MB = 100; // formularios escaneados de varias hojas
const subir = multer({
    storage: multer.diskStorage({
        destination: (req, file, cb) => { fs.mkdirSync(CARPETA_TEMPORAL, { recursive: true }); cb(null, CARPETA_TEMPORAL); },
        filename: (req, file, cb) => cb(null, `subida-${Date.now()}-${Math.round(Math.random() * 1e9)}`),
    }),
    limits: { fileSize: MAX_MB * 1024 * 1024 },
    fileFilter: (req, file, cb) => (tiposDocumento.includes(file.mimetype) ? cb(null, true) : cb(new Error('Formato no permitido: adjunte un PDF, JPG o PNG'))),
});
const subirDocumento = (req, res, next) => subir.single('archivo')(req, res, (err) => {
    if (!err) return next();
    return errorResponse(res, err.code === 'LIMIT_FILE_SIZE' ? `El archivo supera el máximo de ${MAX_MB} MB` : (err.message || 'No se pudo procesar el archivo'), 400);
});
const nombreDescarga = (nombre) => `filename*=UTF-8''${encodeURIComponent(nombre)}`;

// Eliminar una contratación solo la puede hacer Informática (no Calidad ni las demás áreas).
const sinTildes = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const esInformatica = (user) => sinTildes(user?.role).includes('informatica')
    || (Array.isArray(user?.roles) ? user.roles : []).some((r) => sinTildes(r).includes('informatica'));

// Fichas registradas de un formulario en todos los procesos (sección Fichas). Antes de /:id.
router.get('/formularios/:codigo/registros', permiso, manejar(async (req, res) => {
    if (!codigoValido(req.params.codigo)) return errorResponse(res, 'Formulario no válido', 400);
    return successResponse(res, await contratacionesService.registrosFormulario(req.params.codigo));
}, 'No se pudieron leer las fichas registradas'));

router.get('/', permiso, manejar(async (req, res) => successResponse(res, await contratacionesService.listar({ area: req.query.area })), 'No se pudieron leer los procesos'));
router.post('/', permiso, manejar(async (req, res) => successResponse(res, await contratacionesService.crear(req.body, req.user), 'Proceso de contratación creado'), 'No se pudo crear el proceso'));

// Vista previa de un formulario con lo que se está llenando (no guarda nada). Antes de /:id.
router.post('/vista-previa/:codigo', permiso, manejar(async (req, res) => {
    if (!codigoValido(req.params.codigo)) return errorResponse(res, 'Formulario no válido', 400);
    return enviarPdf(res, await pdfFormulario(req.params.codigo, req.body || {}), `OI-FoGe-${req.params.codigo}.pdf`);
}, 'No se pudo generar la vista previa'));

router.get('/:id', permiso, manejar(async (req, res) => successResponse(res, await contratacionesService.obtener(req.params.id)), 'No se pudo leer el proceso'));
// Eliminar del proceso: borra todo (formularios, documentos, carpeta) sin dejar registro. Solo Informática.
router.delete('/:id', permiso, manejar(async (req, res) => {
    if (!esInformatica(req.user)) return errorResponse(res, 'Solo el área de Informática puede eliminar una contratación.', 403);
    if (!/^\d+$/.test(String(req.params.id))) return errorResponse(res, 'Proceso no válido', 400);
    return successResponse(res, await contratacionesService.eliminar(req.params.id), 'Proceso eliminado');
}, 'No se pudo eliminar el proceso'));
router.put('/:id/formularios/:codigo', permiso, manejar(async (req, res) => {
    if (!codigoValido(req.params.codigo)) return errorResponse(res, 'Formulario no válido', 400);
    return successResponse(res, await contratacionesService.guardar(req.params.id, req.params.codigo, req.body || {}, req.user), 'Borrador guardado');
}, 'No se pudo guardar el formulario'));
router.post('/:id/formularios/:codigo/completar', permiso, manejar(async (req, res) => {
    if (!codigoValido(req.params.codigo)) return errorResponse(res, 'Formulario no válido', 400);
    return successResponse(res, await contratacionesService.completar(req.params.id, req.params.codigo, req.body || {}, req.user), 'Formulario completo');
}, 'No se pudo completar el formulario'));
router.get('/:id/formularios/:codigo/pdf', permiso, manejar(async (req, res) => {
    if (!codigoValido(req.params.codigo)) return errorResponse(res, 'Formulario no válido', 400);
    // ?paso=: un mismo formulario puede ir en dos pasos (ej. Rhu-35 en supervisión y en monitoreo).
    const paso = /^\d{1,2}$/.test(String(req.query.paso || '')) ? Number(req.query.paso) : undefined;
    const datos = await contratacionesService.datosFormulario(req.params.id, req.params.codigo, paso);
    return enviarPdf(res, await pdfFormulario(req.params.codigo, datos), `OI-FoGe-${req.params.codigo}.pdf`);
}, 'No se pudo generar el formulario'));

// ── Documentos firmados de un proceso (carpeta por proceso) ─────────────────────────────────────────────────────────
router.get('/:id/documentos', permiso, manejar(async (req, res) => successResponse(res, await contratacionesService.documentos(req.params.id)), 'No se pudieron leer los documentos'));
router.post('/:id/documentos', permiso, subirDocumento, manejar(async (req, res) => {
    if (!codigoValido(req.body?.codigo)) {
        if (req.file?.path) fs.rm(req.file.path, { force: true }, () => {});
        return errorResponse(res, 'Formulario no válido', 400);
    }
    const docs = await contratacionesService.subirDocumento(req.params.id, req.body.paso, req.body.codigo, req.file, req.user);
    return successResponse(res, docs, 'Documento guardado');
}, 'No se pudo guardar el documento'));
router.get('/:id/documentos/:idDocumento', permiso, manejar(async (req, res) => {
    const { ruta, mime, nombre } = await contratacionesService.archivoDocumento(req.params.id, req.params.idDocumento);
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Disposition', `inline; ${nombreDescarga(nombre)}`);
    res.setHeader('Cache-Control', 'no-store');
    return res.sendFile(ruta);
}, 'No se pudo abrir el documento'));
// Expediente completo en un ZIP, ordenado por paso como la carpeta del proceso.
router.get('/:id/expediente', permiso, manejar(async (req, res) => {
    const { documentos, generados, nombreZip } = await contratacionesService.expediente(req.params.id);
    const entradas = documentos.map((d) => ({ nombre: d.nombre, datos: fs.readFileSync(d.ruta), fecha: d.fecha }));
    for (const g of generados) entradas.push({ nombre: g.nombre, datos: await pdfFormulario(g.codigo, g.datos) });
    const zip = crearZip(entradas.map((e) => ({ ...e, nombre: `${nombreZip}/${e.nombre}` })));
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; ${nombreDescarga(`${nombreZip}.zip`)}`);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(zip);
}, 'No se pudo armar el expediente'));

export default router;
