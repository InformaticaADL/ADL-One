import express from 'express';
import { adminController } from '../controllers/admin.controller.js';
import { equipoController } from '../controllers/equipo.controller.js';
import { fichasEquipoController as fichasEquipo } from '../controllers/fichasEquipo.controller.js';
import solicitudController from '../controllers/solicitud.controller.js';
import gemUsuariosController from '../controllers/gemUsuarios.controller.js';
import contactosCentroController from '../controllers/contactosCentro.controller.js';

import { authenticate as verifyToken } from '../middlewares/auth.middleware.js';
import { verifyPermission } from '../middlewares/verifyPermission.js';
import { permisoFirmasRegistradas } from '../middlewares/permisoFirmasRegistradas.js';
import { cargarAlcance, exigirAlcanceEquipo, sinAlcanceRestringido } from '../middlewares/alcanceEquipos.js';
import { resumenAlcance } from '../utils/alcanceEquipos.js';
import { successResponse, errorResponse } from '../utils/response.js';
import logger from '../utils/logger.js';
import sql from 'mssql';
import { getConnection } from '../config/database.js';
import expedienteEquipoService from '../services/expedienteEquipo.service.js';
import competenciaFlujoService, { TEMPORAL_COMPETENCIAS, TIPOS_FLUJO } from '../services/competenciaFlujo.service.js';

// Quien tiene un alcance de equipos (rol «Muestreador Sede», utils/alcanceEquipos.js) solo consulta sus equipos:
// EQ_CONSULTA_ALCANCE abre la consulta, y cada ruta de abajo filtra o exige que el equipo esté en su alcance.
const PERMISO_CONSULTA_ALCANCE = 'EQ_CONSULTA_ALCANCE';
const equipoDeHistorial = async (req) => {
    const pool = await getConnection();
    const r = await pool.request().input('h', sql.Numeric(10, 0), Number(req.params.idHistorial))
        .query('SELECT id_equipo FROM mae_equipo_historial WHERE id_historial = @h');
    return r.recordset[0]?.id_equipo || null;
};
import { validateRequest, adminValidationSchemas } from '../middlewares/validate.middleware.js';
// Note: Middleware path usually plural 'middlewares' or 'middleware'. Checking file list earlier showed 'middlewares' dir.
import multer from 'multer';
import fs from 'fs';
import path from 'path';

const router = express.Router();

// Multer para documentos de muestreador → <UPLOAD_PATH>/muestreadores/ (servido en /uploads/muestreadores/)
const muestreadorDocsDir = path.join(process.env.UPLOAD_PATH || path.join(process.cwd(), 'uploads'), 'muestreadores');
const docStorage = multer.diskStorage({
    destination: (req, file, cb) => {
        fs.mkdirSync(muestreadorDocsDir, { recursive: true });
        cb(null, muestreadorDocsDir);
    },
    filename: (req, file, cb) => {
        const unique = Date.now() + '-' + Math.round(Math.random() * 1e9);
        cb(null, `doc-${unique}${path.extname(file.originalname)}`);
    }
});
// Documentos de los técnicos (certificados de competencias, cursos): pueden ser PDF escaneados de gran tamaño.
export const MAX_MB_DOC_MUESTREADOR = 200;
const uploadDoc = multer({ storage: docStorage, limits: { fileSize: MAX_MB_DOC_MUESTREADOR * 1024 * 1024 } });
// Un archivo que se pasa del máximo responde 400 con el motivo, no un 500 genérico.
const subirDocumentoMuestreador = (req, res, next) => uploadDoc.single('archivo')(req, res, (err) => {
    if (!err) return next();
    const message = err.code === 'LIMIT_FILE_SIZE'
        ? `El archivo supera el máximo de ${MAX_MB_DOC_MUESTREADOR} MB`
        : (err.message || 'No se pudo procesar el archivo');
    return res.status(400).json({ success: false, message });
});

// Multer para documentos de equipo (informes de mantención, fotos del equipo
// intervenido) → <UPLOAD_PATH>/equipos/ (servido en /uploads/equipos/).
const equipoDocsDir = path.join(process.env.UPLOAD_PATH || path.join(process.cwd(), 'uploads'), 'equipos');
const equipoDocStorage = multer.diskStorage({
    destination: (req, file, cb) => {
        fs.mkdirSync(equipoDocsDir, { recursive: true });
        cb(null, equipoDocsDir);
    },
    filename: (req, file, cb) => {
        // Nombre aleatorio en disco: dos adjuntos llamados "informe.pdf" no se
        // pisan entre sí. El nombre real del documento vive en la BD.
        const unique = Date.now() + '-' + Math.round(Math.random() * 1e9);
        cb(null, `doc-${unique}${path.extname(file.originalname)}`);
    }
});
const TIPOS_DOC_EQUIPO = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'];
const uploadEquipoDoc = multer({
    storage: equipoDocStorage,
    limits: { fileSize: 20 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        if (TIPOS_DOC_EQUIPO.includes(file.mimetype)) return cb(null, true);
        cb(new Error('Formato no permitido: adjunte un PDF o una imagen'));
    }
});

// Sin este wrapper, un archivo muy grande o de formato no permitido cae en el
// errorHandler global como 500 "File too large": el usuario merece un 400 que
// le diga qué corregir.
const subirDocumentoEquipo = (req, res, next) => uploadEquipoDoc.single('archivo')(req, res, (err) => {
    if (!err) return next();
    const message = err.code === 'LIMIT_FILE_SIZE'
        ? 'El archivo supera el máximo de 20 MB'
        : (err.message || 'No se pudo procesar el archivo');
    return res.status(400).json({ success: false, message });
});

// Multer para la plantilla de importación/validación de equipos: solo se
// analiza en memoria, no se guarda en disco (a diferencia de los documentos
// de arriba, que sí son adjuntos permanentes del equipo).
const uploadEquiposExcel = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        const okMime = ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel'];
        if (okMime.includes(file.mimetype) || file.originalname.toLowerCase().endsWith('.xlsx')) return cb(null, true);
        cb(new Error('Solo se permiten archivos Excel (.xlsx)'));
    }
});
const subirExcelEquipos = (req, res, next) => uploadEquiposExcel.single('archivo')(req, res, (err) => {
    if (!err) return next();
    const message = err.code === 'LIMIT_FILE_SIZE'
        ? 'El archivo supera el máximo de 10 MB'
        : (err.message || 'No se pudo procesar el archivo');
    return res.status(400).json({ success: false, message });
});

// --- MUESTREADORES ---
router.get('/muestreadores', verifyToken, verifyPermission(['MA_MUESTREADORES', 'MA_A_GEST_EQUIPO']), validateRequest(adminValidationSchemas.getMuestreadores), adminController.getMuestreadores);

router.post('/muestreadores', verifyToken, verifyPermission('AI_MA_CREAR_NUEVO_MUESTREADOR'), validateRequest(adminValidationSchemas.createMuestreador), adminController.createMuestreador);
// Quien analiza un Excel y no tiene permiso para crear muestreadores puede
// igual pedirlo: notifica a quienes sí lo tienen, sin crear nada en la BD.
router.post('/muestreadores/solicitar', verifyToken, verifyPermission('EQ_IMPORT_EXCEL'), adminController.solicitarNuevoMuestreador);
router.put('/muestreadores/:id', verifyToken, verifyPermission('AI_MA_EDITAR_MUESTREADOR'), validateRequest(adminValidationSchemas.updateMuestreador), adminController.updateMuestreador);
router.delete('/muestreadores/:id', verifyToken, verifyPermission('AI_MA_DESHABILITAR_MUESTREADOR'), validateRequest(adminValidationSchemas.disableMuestreador), adminController.disableMuestreador);
router.post('/muestreadores/:id/disable-with-reassignment', verifyToken, verifyPermission('AI_MA_DESHABILITAR_MUESTREADOR'), validateRequest(adminValidationSchemas.disableMuestreadorWithReassignment), adminController.disableMuestreadorWithReassignment);
router.put('/muestreadores/:id/enable', verifyToken, verifyPermission('AI_MA_DESHABILITAR_MUESTREADOR'), adminController.enableMuestreador);
router.get('/muestreadores/check-duplicate', verifyToken, adminController.checkDuplicateMuestreador);
// MS-04: contar muestreos futuros asignados al muestreador para advertir antes de deshabilitar
router.get('/muestreadores/:id/future-assignments', verifyToken, verifyPermission(['MA_MUESTREADORES', 'AI_MA_DESHABILITAR_MUESTREADOR']), adminController.getMuestreadorFutureAssignments);
// El perfil/rendimiento tiene su propio permiso (MU_PERFIL), separado de
// MA_MUESTREADORES (que solo gatea ver la lista) — así se puede prender/apagar
// el acceso al detalle de forma independiente desde el editor de roles.
router.get('/muestreadores/:id/estadisticas', verifyToken, verifyPermission('MU_PERFIL'), adminController.getEstadisticasMuestreador);
router.get('/muestreadores/:id/agenda', verifyToken, verifyPermission('MU_PERFIL'), adminController.getAgendaMuestreador);
router.get('/muestreadores/export-pdf', verifyToken, verifyPermission('MU_EXP'), adminController.downloadMuestreadoresPdf);

// --- ENTRENAMIENTO & DOCUMENTOS ---
// En entrenamiento / Operativo: quien edita al muestreador, o quien tiene solo este permiso (Gestión de Calidad).
router.patch('/muestreadores/:id/entrenamiento', verifyToken, verifyPermission(['AI_MA_EDITAR_MUESTREADOR', 'MU_ENTRENAMIENTO']), adminController.setEntrenamiento);
// Documentos de muestreador: compartido entre Jefe Técnico (AI_MA_EDITAR_MUESTREADOR,
// desde el formulario completo) y Calidad (MU_COMPETENCIAS, desde el modal de
// competencias) — mismo listado para ambos, sin importar quién subió qué.
router.get('/muestreadores/:id/documentos', verifyToken, verifyPermission(['MA_MUESTREADORES', 'MA_A_GEST_EQUIPO', 'MU_COMPETENCIAS']), adminController.getDocumentosMuestreador);
router.post('/muestreadores/:id/documentos', verifyToken, verifyPermission(['AI_MA_EDITAR_MUESTREADOR', 'MU_COMPETENCIAS']), subirDocumentoMuestreador, adminController.addDocumentoMuestreador);
router.delete('/muestreadores/documentos/:idDoc', verifyToken, verifyPermission(['AI_MA_EDITAR_MUESTREADOR', 'MU_COMPETENCIAS']), adminController.deleteDocumentoMuestreador);

// --- FLUJO DE DOCUMENTOS POR COMPETENCIA --- (Gestión de Calidad; ver services/competenciaFlujo.service.js)
// Antes de las rutas /muestreadores/:id/competencias/:idCompetencia, que si no tomarían «escaneo», «flujo»… como id.
const conManejo = (fn, falla) => async (req, res) => {
    try { await fn(req, res); } catch (e) {
        if (!e.statusCode || e.statusCode >= 500) logger.error(`[Competencias] ${falla}:`, e);
        const visible = e.statusCode && (e.statusCode < 500 || e.statusCode === 503);
        if (!res.headersSent) errorResponse(res, visible ? e.message : falla, e.statusCode || 500);
    }
};
const idValido = (...nombres) => (req, res, next) => (nombres.every((n) => /^\d+$/.test(String(req.params[n]))) ? next() : errorResponse(res, 'Identificador no válido', 400));
const filtroFlujo = (req, file, cb) => (TIPOS_FLUJO.includes(file.mimetype) ? cb(null, true) : cb(Object.assign(new Error('Formato no permitido: adjunte un PDF, JPG o PNG'), { code: 'TIPO' })));
const subirFlujo = multer({
    storage: multer.diskStorage({
        destination: (req, file, cb) => { fs.mkdirSync(TEMPORAL_COMPETENCIAS, { recursive: true }); cb(null, TEMPORAL_COMPETENCIAS); },
        filename: (req, file, cb) => cb(null, `sub-${Date.now()}-${Math.round(Math.random() * 1e9)}`),
    }),
    limits: { fileSize: MAX_MB_DOC_MUESTREADOR * 1024 * 1024 },
    fileFilter: filtroFlujo,
});
const subirCargaFlujo = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024, files: 30 }, fileFilter: filtroFlujo });
const recibir = (mw, max) => (req, res, next) => mw(req, res, (err) => {
    if (!err) return next();
    const mensaje = err.code === 'LIMIT_FILE_SIZE' ? `Un archivo supera los ${max} MB`
        : err.code === 'LIMIT_FILE_COUNT' ? 'Demasiados archivos en una carga' : (err.message || 'No se pudo recibir el archivo');
    return errorResponse(res, mensaje, 400);
});
const VER_FLUJO = ['MU_COMPETENCIAS', 'MA_MUESTREADORES'];
const tokenValido = (req, res, next) => (/^[a-f0-9]{32}$/.test(String(req.params.token)) ? next() : errorResponse(res, 'Carga no válida', 400));
const enviarArchivo = (res, a, inline = true) => {
    res.setHeader('Content-Type', a.mime);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.nombre)}`);
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, X-Omitidos');
    return a.buffer ? res.send(a.buffer) : res.sendFile(a.ruta);
};
const flujo = competenciaFlujoService;

router.get('/competencias/vencimientos', verifyToken, verifyPermission('MU_COMPETENCIAS'), conManejo(async (req, res) =>
    successResponse(res, await flujo.vencimientos()), 'No se pudieron leer los vencimientos del monitoreo'));
router.get('/competencias/flujo/documentos/:idDoc/archivo', verifyToken, verifyPermission(VER_FLUJO), idValido('idDoc'), conManejo(async (req, res) =>
    enviarArchivo(res, await flujo.archivo(req.params.idDoc), req.query.descargar !== '1'), 'No se pudo abrir el documento'));
// Corregir los datos de un documento del flujo (nombre, fecha y, en el Rhu-39, el resultado).
router.put('/competencias/flujo/documentos/:idDoc', verifyToken, verifyPermission('MU_COMPETENCIAS'), idValido('idDoc'), conManejo(async (req, res) =>
    successResponse(res, await flujo.editarDocumento(req.params.idDoc, req.body || {}, req.user), 'Documento actualizado'), 'No se pudo actualizar el documento'));
router.delete('/competencias/flujo/documentos/:idDoc', verifyToken, verifyPermission('MU_COMPETENCIAS'), idValido('idDoc'), conManejo(async (req, res) =>
    successResponse(res, await flujo.eliminarDocumento(req.params.idDoc, req.user), 'Documento quitado'), 'No se pudo quitar el documento'));
router.get('/muestreadores/:id/competencias/flujo', verifyToken, verifyPermission(VER_FLUJO), idValido('id'), conManejo(async (req, res) =>
    successResponse(res, await flujo.flujo(req.params.id)), 'No se pudo leer el flujo de competencias'));
router.post('/muestreadores/:id/competencias/flujo/documentos', verifyToken, verifyPermission('MU_COMPETENCIAS'), idValido('id'),
    recibir(subirFlujo.single('archivo'), MAX_MB_DOC_MUESTREADOR), conManejo(async (req, res) =>
        successResponse(res, await flujo.subirDocumento(req.params.id, req.body || {}, req.file, req.user), 'Documento adjuntado'), 'No se pudo adjuntar el documento'));
// Rellenar en pantalla un formulario del flujo (Rhu-09, 11, 05, 06, 20, 35, 04, 39): esquemas y guardado (genera el PDF).
router.get('/competencias/flujo/formatos', verifyToken, verifyPermission(VER_FLUJO), conManejo(async (req, res) =>
    successResponse(res, flujo.formatos()), 'No se pudieron leer los formularios'));
router.post('/competencias/flujo/vista-previa/:codigo', verifyToken, verifyPermission('MU_COMPETENCIAS'), conManejo(async (req, res) => {
    const pdf = await flujo.vistaPrevia(req.params.codigo, req.body?.datos, req.body?.fecha_documento);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Cache-Control', 'no-store');
    return res.send(pdf);
}, 'No se pudo generar la vista previa'));
router.post('/muestreadores/:id/competencias/flujo/formulario', verifyToken, verifyPermission('MU_COMPETENCIAS'), idValido('id'), conManejo(async (req, res) =>
    successResponse(res, await flujo.rellenarFormulario(req.params.id, req.body || {}, req.user), 'Formulario guardado'), 'No se pudo guardar el formulario'));
router.get('/muestreadores/:id/competencias/contrataciones', verifyToken, verifyPermission('MU_COMPETENCIAS'), idValido('id'), conManejo(async (req, res) =>
    successResponse(res, await flujo.candidatosContrataciones(req.params.id)), 'No se pudieron buscar los documentos en Contrataciones'));
router.post('/muestreadores/:id/competencias/contrataciones', verifyToken, verifyPermission('MU_COMPETENCIAS'), idValido('id'), conManejo(async (req, res) =>
    successResponse(res, await flujo.vincularContrataciones(req.params.id, req.body?.items, req.user), 'Documentos vinculados'), 'No se pudieron vincular los documentos'));
router.post('/muestreadores/:id/competencias/escaneo', verifyToken, verifyPermission('MU_COMPETENCIAS'), idValido('id'),
    recibir(subirCargaFlujo.array('archivos', 30), 100), conManejo(async (req, res) =>
        successResponse(res, await flujo.iniciarCarga(req.params.id, req.body?.id_competencia, req.files, req.user), 'Leyendo las hojas'), 'No se pudo iniciar la carga'));
router.get('/muestreadores/:id/competencias/escaneo/:token', verifyToken, verifyPermission('MU_COMPETENCIAS'), idValido('id'), tokenValido, conManejo(async (req, res) =>
    successResponse(res, flujo.estadoCarga(req.params.token, req.params.id, req.user)), 'No se pudo leer la carga'));
router.get('/muestreadores/:id/competencias/escaneo/:token/hoja/:n', verifyToken, verifyPermission('MU_COMPETENCIAS'), idValido('id', 'n'), tokenValido, conManejo(async (req, res) => {
    const jpeg = await flujo.imagenHoja(req.params.token, req.params.id, req.params.n, req.user);
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'no-store');
    res.send(jpeg);
}, 'No se pudo abrir la hoja'));
router.get('/competencias/escaneos', verifyToken, verifyPermission('MU_COMPETENCIAS'), conManejo(async (req, res) =>
    successResponse(res, flujo.cargasDelUsuario(req.user)), 'No se pudieron leer las cargas en curso'));
router.delete('/muestreadores/:id/competencias/escaneo/:token', verifyToken, verifyPermission('MU_COMPETENCIAS'), idValido('id'), tokenValido, conManejo(async (req, res) =>
    successResponse(res, flujo.descartarCarga(req.params.token, req.params.id, req.user), 'Carga descartada'), 'No se pudo descartar la carga'));
router.post('/muestreadores/:id/competencias/escaneo/:token/confirmar', verifyToken, verifyPermission('MU_COMPETENCIAS'), idValido('id'), tokenValido, conManejo(async (req, res) =>
    successResponse(res, await flujo.confirmarCarga(req.params.token, req.params.id, req.body || {}, req.user), 'Formularios guardados'), 'No se pudo guardar la carga'));
router.post('/muestreadores/:id/competencias/:idCompetencia/ciclo', verifyToken, verifyPermission('MU_COMPETENCIAS'), idValido('id', 'idCompetencia'), conManejo(async (req, res) =>
    successResponse(res, await flujo.iniciarCiclo(req.params.id, req.params.idCompetencia, req.user), 'Capacitación iniciada'), 'No se pudo iniciar la capacitación'));
// Cancelar la capacitación en curso: observación obligatoria (queda como motivo de cierre del ciclo).
router.post('/muestreadores/:id/competencias/:idCompetencia/ciclo/cancelar', verifyToken, verifyPermission('MU_COMPETENCIAS'), idValido('id', 'idCompetencia'), conManejo(async (req, res) =>
    successResponse(res, await flujo.cancelarCiclo(req.params.id, req.params.idCompetencia, req.body?.observacion, req.user), 'Capacitación cancelada'), 'No se pudo cancelar la capacitación'));
router.get('/muestreadores/:id/competencias/:idCompetencia/expediente', verifyToken, verifyPermission(VER_FLUJO), idValido('id', 'idCompetencia'), conManejo(async (req, res) => {
    const r = await flujo.expediente(req.params.id, req.params.idCompetencia);
    if (r.omitidos.length) res.setHeader('X-Omitidos', encodeURIComponent(r.omitidos.join(' | ')).slice(0, 4000));
    return enviarArchivo(res, { buffer: r.buffer, mime: 'application/pdf', nombre: r.nombre }, false);
}, 'No se pudo armar el expediente'));

// --- COMPETENCIAS (maestro) --- exclusivo de Calidad (MU_COMPETENCIAS), ver y editar.
router.get('/competencias', verifyToken, verifyPermission('MU_COMPETENCIAS'), adminController.getCompetencias);
router.post('/competencias', verifyToken, verifyPermission('MU_COMPETENCIAS'), adminController.createCompetencia);
router.put('/competencias/:id', verifyToken, verifyPermission('MU_COMPETENCIAS'), adminController.updateCompetencia);
router.delete('/competencias/:id', verifyToken, verifyPermission('MU_COMPETENCIAS'), adminController.deleteCompetencia);
router.put('/competencias/:id/reactivar', verifyToken, verifyPermission('MU_COMPETENCIAS'), adminController.reactivateCompetencia);

// --- COMPETENCIAS por muestreador --- editar es exclusivo de Calidad
// (MU_COMPETENCIAS); ver también se le permite a Jefe Técnico (MA_MUESTREADORES),
// para que vea un listado de solo lectura en el formulario de edición.
router.get('/muestreadores/:id/competencias', verifyToken, verifyPermission(['MU_COMPETENCIAS', 'MA_MUESTREADORES']), adminController.getCompetenciasMuestreador);
router.put('/muestreadores/:id/competencias', verifyToken, verifyPermission('MU_COMPETENCIAS'), adminController.setCompetenciasMuestreador);
router.get('/muestreadores/:id/competencias/historial', verifyToken, verifyPermission(['MU_COMPETENCIAS', 'MA_MUESTREADORES']), adminController.getHistorialCompetenciasMuestreador);
router.post('/muestreadores/:id/competencias/:idCompetencia', verifyToken, verifyPermission('MU_COMPETENCIAS'), adminController.habilitarCompetenciaMuestreador);
router.delete('/muestreadores/:id/competencias/:idCompetencia', verifyToken, verifyPermission('MU_COMPETENCIAS'), adminController.deshabilitarCompetenciaMuestreador);

// --- USUARIOS GEM --- gestión acotada para el Jefe Técnico: solo usuarios
// del rol "Área GEM MaM" (id 20), nunca el resto del sistema.
router.get('/gem-usuarios', verifyToken, verifyPermission('GEM_USUARIOS'), gemUsuariosController.getUsuarios);
router.post('/gem-usuarios', verifyToken, verifyPermission('GEM_USUARIOS'), gemUsuariosController.createUsuario);
router.put('/gem-usuarios/:id', verifyToken, verifyPermission('GEM_USUARIOS'), gemUsuariosController.updateUsuario);
router.put('/gem-usuarios/:id/password', verifyToken, verifyPermission('GEM_USUARIOS'), gemUsuariosController.updatePassword);
router.put('/gem-usuarios/:id/status', verifyToken, verifyPermission('GEM_USUARIOS'), gemUsuariosController.toggleStatus);
router.get('/gem-usuarios/:id/empresas', verifyToken, verifyPermission('GEM_USUARIOS'), gemUsuariosController.getEmpresas);
router.put('/gem-usuarios/:id/empresas', verifyToken, verifyPermission('GEM_USUARIOS'), gemUsuariosController.setEmpresas);

// --- CONTACTOS DE CENTRO y copia del FoMa --- maestro de correos por centro (los de terreno entran «por confirmar») y lista de copia interna.
router.get('/contactos-centro/buscar', verifyToken, verifyPermission('GEM_USUARIOS'), contactosCentroController.buscarCentros);
router.get('/contactos-centro/por-confirmar', verifyToken, verifyPermission('GEM_USUARIOS'), contactosCentroController.porConfirmar);
router.get('/contactos-centro/centro/:idCentro', verifyToken, verifyPermission('GEM_USUARIOS'), contactosCentroController.listar);
router.post('/contactos-centro/centro/:idCentro', verifyToken, verifyPermission('GEM_USUARIOS'), contactosCentroController.agregar);
router.put('/contactos-centro/:id', verifyToken, verifyPermission('GEM_USUARIOS'), contactosCentroController.actualizar);
router.put('/contactos-centro/:id/estado', verifyToken, verifyPermission('GEM_USUARIOS'), contactosCentroController.cambiarEstado);
router.get('/foma-copia', verifyToken, verifyPermission('GEM_USUARIOS'), contactosCentroController.listarCopia);
router.post('/foma-copia', verifyToken, verifyPermission('GEM_USUARIOS'), contactosCentroController.agregarCopia);
router.put('/foma-copia/:id', verifyToken, verifyPermission('GEM_USUARIOS'), contactosCentroController.cambiarCopia);
router.delete('/foma-copia/:id', verifyToken, verifyPermission('GEM_USUARIOS'), contactosCentroController.quitarCopia);

// --- DASHBOARD ---
router.get('/dashboard/stats', verifyToken, verifyPermission('MA_A_GEST_EQUIPO'), adminController.getDashboardStats);

// --- CALENDARIO REPLICA ---
router.get('/calendario', verifyToken, verifyPermission(['MA_MUESTREADORES', 'MA_A_GEST_EQUIPO']), validateRequest(adminValidationSchemas.getCalendario), adminController.getCalendario);

// --- EXPORT DATA ---
router.get('/export-table', verifyToken, validateRequest(adminValidationSchemas.getExportData), adminController.getExportData);
router.get('/export-pdf', verifyToken, verifyPermission('MU_EXP'), adminController.downloadBulkPdf);

// --- EQUIPOS ---
// A-09: usado durante asignación de remuestreos — permitir a usuarios con FI_GEST_ASIG, además del admin de equipos
router.get('/equipos/comparison-resampling', verifyToken, verifyPermission(['MA_A_GEST_EQUIPO', 'FI_GEST_ASIG']), equipoController.getEquipmentComparison);
router.get('/equipos/catalogo', verifyToken, verifyPermission('MA_A_GEST_EQUIPO'), equipoController.getEquipoCatalogo);
router.post('/equipos/catalogo', verifyToken, verifyPermission('AI_MA_CREAR_EQUIPO'), equipoController.createEquipoCatalogo);
router.put('/equipos/catalogo/:id', verifyToken, verifyPermission('AI_MA_EDITAR_EQUIPO'), equipoController.updateEquipoCatalogo);
router.delete('/equipos/catalogo/:id', verifyToken, verifyPermission('EQ_DESACTIVAR'), equipoController.deleteEquipoCatalogo);
router.get('/equipos/reglas-control', verifyToken, equipoController.getReglasControl);
router.get('/equipos/suggest-code', verifyToken, verifyPermission('MA_A_GEST_EQUIPO'), equipoController.suggestNextCode);
router.get('/equipos/sigla-disponible', verifyToken, verifyPermission('MA_A_GEST_EQUIPO'), equipoController.siglaDisponible);
router.get('/equipos/next-correlativo/:tipo', verifyToken, verifyPermission('MA_A_GEST_EQUIPO'), equipoController.getNextCorrelativo);
router.get('/equipos/resumen-calidad', verifyToken, verifyPermission(['GC_ACCESO', 'GC_EQUIPOS', 'MA_A_GEST_EQUIPO', PERMISO_CONSULTA_ALCANCE, 'EQ_CONSULTA']), cargarAlcance, equipoController.getResumenCalidad);
router.get('/equipos/export/excel', verifyToken, verifyPermission('EQ_EXP'), equipoController.exportExcel);
router.get('/equipos/export/inventario', verifyToken, verifyPermission('EQ_EXP'), equipoController.exportInventarioFormato);
router.get('/equipos/export/temperaturas', verifyToken, verifyPermission(['EQ_EXP', 'EQ_CONSULTA']), equipoController.exportTemperaturasFormato);
router.post('/equipos/import-excel/analizar', verifyToken, verifyPermission('EQ_IMPORT_EXCEL'), subirExcelEquipos, equipoController.analizarExcel);
router.post('/equipos/import-excel/analizar-temperatura', verifyToken, verifyPermission('EQ_IMPORT_EXCEL'), subirExcelEquipos, equipoController.analizarExcelTemperatura);
router.post('/equipos/import-excel/analizar-auto', verifyToken, verifyPermission('EQ_IMPORT_EXCEL'), subirExcelEquipos, equipoController.analizarExcelAuto);
// Alcance del usuario (sedes de sus equipos): las pantallas muestran solo esas sedes en sus filtros.
router.get('/equipos/mi-alcance', verifyToken, async (req, res) => {
    try {
        return successResponse(res, await resumenAlcance(req.user?.id_usuario || req.user?.id), 'Alcance de equipos');
    } catch (error) {
        logger.error('mi-alcance error:', error);
        return errorResponse(res, 'Error al obtener los equipos asignados', 500);
    }
});
router.get('/equipos', verifyToken, cargarAlcance, equipoController.getEquipos);
router.get('/equipos/:id', verifyToken, exigirAlcanceEquipo(), equipoController.getEquipoById);
// QR único del equipo (abre la ficha móvil /firma/equipo). Lo puede pedir quien ve el equipo, dentro de su alcance.
router.get('/equipos/:id/qr', verifyToken, exigirAlcanceEquipo(), equipoController.getEquipoQr);
router.post('/equipos', verifyToken, verifyPermission('AI_MA_CREAR_EQUIPO'), equipoController.createEquipo);
router.post('/equipos/bulk', verifyToken, verifyPermission('AI_MA_CREAR_EQUIPO'), equipoController.createEquiposBulk);
router.put('/equipos/:id', verifyToken, verifyPermission('AI_MA_EDITAR_EQUIPO'), equipoController.updateEquipo);
// Habilitar para la verificación de temperatura un equipo Fuera de Servicio o Dado de Baja.
router.put('/equipos/:id/habilitar-verif-temp', verifyToken, verifyPermission('AI_MA_EDITAR_EQUIPO'), equipoController.habilitarVerifTemp);
router.get('/equipos/:id/historial', verifyToken, verifyPermission(['EQ_HISTORY', 'EQ_CONSULTA']), equipoController.getEquipoHistorial);
router.post('/equipos/:id/restore/:idHistorial', verifyToken, verifyPermission('EQ_UPDATE'), equipoController.restoreVersion);
router.delete('/equipos/:id', verifyToken, verifyPermission('EQ_DESACTIVAR'), equipoController.deleteEquipo);
// Eliminación DEFINITIVA (distinta de la de arriba, que es la baja suave): solo ingresos erróneos, sin
// verificaciones ni fichas asociadas, y pide una observación. Registro de qué se eliminó, más abajo.
router.post('/equipos/:id/eliminar-definitivo', verifyToken, verifyPermission('EQ_ELIMINAR_DEFINITIVO'), equipoController.eliminarEquipoDefinitivo);
router.get('/equipos-eliminados', verifyToken, verifyPermission('EQ_ELIMINAR_DEFINITIVO'), equipoController.equiposEliminados);
router.post('/equipos/check-expiration', verifyToken, verifyPermission('MA_A_GEST_EQUIPO'), equipoController.checkExpiration);

// --- DOCUMENTO DE LA REVISIÓN / MANTENCIÓN DEL EQUIPO ---
// El archivo se sube aparte y la ruta se guarda al grabar el equipo, junto con
// la versión nueva (ver equipoController.subirArchivoDocumento).
router.post('/equipos/documentos/archivo', verifyToken, verifyPermission('AI_MA_EDITAR_EQUIPO'), subirDocumentoEquipo, equipoController.subirArchivoDocumento);
router.get('/equipos/historial/:idHistorial/documento', verifyToken, verifyPermission(['MA_A_GEST_EQUIPO', PERMISO_CONSULTA_ALCANCE, 'EQ_CONSULTA']), exigirAlcanceEquipo(equipoDeHistorial), equipoController.descargarDocumentoHistorial);
router.get('/equipos/:id/documento', verifyToken, verifyPermission(['MA_A_GEST_EQUIPO', PERMISO_CONSULTA_ALCANCE, 'EQ_CONSULTA']), exigirAlcanceEquipo(), equipoController.descargarDocumentoEquipo);

// --- EXPEDIENTE DEL EQUIPO: todos sus documentos en un solo PDF (se arma en segundo plano) ---
// Lo puede pedir quien puede ver los documentos del equipo, dentro de su alcance.
const permisoExpediente = [verifyToken, verifyPermission(['MA_A_GEST_EQUIPO', PERMISO_CONSULTA_ALCANCE, 'EQ_CONSULTA']), exigirAlcanceEquipo()];
const manejarExpediente = (fn) => async (req, res) => {
    try {
        return await fn(req, res);
    } catch (e) {
        if (e.statusCode && e.statusCode < 500) return errorResponse(res, e.message, e.statusCode);
        logger.error('Expediente del equipo:', e);
        return errorResponse(res, 'No se pudo procesar el expediente', 500);
    }
};
router.post('/equipos/:id/expediente', ...permisoExpediente, manejarExpediente(async (req, res) =>
    successResponse(res, expedienteEquipoService.iniciar(req.params.id, req.body || {}, req.user))));
router.get('/equipos/:id/expediente/:token', ...permisoExpediente, manejarExpediente(async (req, res) =>
    successResponse(res, expedienteEquipoService.estado(req.params.token, req.params.id, req.user))));
router.get('/equipos/:id/expediente/:token/pdf', ...permisoExpediente, manejarExpediente(async (req, res) => {
    const { buffer, nombre } = expedienteEquipoService.archivo(req.params.token, req.params.id, req.user);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${nombre.normalize('NFD').replace(/[^ -~]/g, '').replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(nombre)}`);
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
    return res.send(buffer);
}));

// --- FORMULARIOS DEL EQUIPO (PDF) ---
// OI-FoGe-22 ficha técnica, OI-FoGe-24 historial por año, OI-FoGe-36 ficha de
// entrega. Solo leen: también los usa Verificación de Temperatura.
const permisoFichas = [verifyToken, verifyPermission(['MA_A_GEST_EQUIPO', 'GC_VERIF_TEMP'])];
// Solo lectura de fichas/historial del equipo: además del Área Técnica (EQ_CONSULTA). No cubre los endpoints de guardar.
const permisoFichasVer = [verifyToken, verifyPermission(['MA_A_GEST_EQUIPO', 'GC_VERIF_TEMP', 'EQ_CONSULTA'])];
// Quien solo ve sus equipos (alcance) puede abrir las fichas de esos equipos, pero no guardarlas, firmarlas ni ver el archivo.
const equipoDeFichaGuardada = async (req) => {
    const pool = await getConnection();
    const r = await pool.request().input('d', sql.Int, Number(req.params.idFicha))
        .query('SELECT id_entidad FROM mae_gc_documento WHERE id_documento = @d');
    return r.recordset[0]?.id_entidad || null;
};
// Firmas de las fichas: importar una registrada o firmar desde el celular con un QR.
router.get('/equipos/fichas/responsables-entrega', ...permisoFichas, sinAlcanceRestringido, fichasEquipo.responsablesEntrega);
// Importar una firma registrada también lo necesita quien solo firma la ficha, no únicamente quien las prepara.
router.get('/equipos/fichas/firmas-registradas', verifyToken, permisoFirmasRegistradas, fichasEquipo.firmasRegistradas);
router.get('/equipos/fichas/firmas-registradas/:tipo/:id', verifyToken, permisoFirmasRegistradas, fichasEquipo.firmaRegistrada);
router.post('/equipos/fichas/firma-remota', ...permisoFichas, sinAlcanceRestringido, fichasEquipo.firmaRemotaCrear);
router.get('/equipos/fichas/firma-remota/:token', ...permisoFichas, sinAlcanceRestringido, fichasEquipo.firmaRemotaEstado);
router.post('/equipos/fichas/entrega/pdf', ...permisoFichas, sinAlcanceRestringido, fichasEquipo.entregaPdf);
router.post('/equipos/fichas/recepcion/pdf', ...permisoFichas, sinAlcanceRestringido, fichasEquipo.recepcionPdf);
router.get('/equipos/:id/fichas/historial', ...permisoFichasVer, exigirAlcanceEquipo(), fichasEquipo.historialAnios);
router.get('/equipos/:id/fichas/historial/pdf', ...permisoFichasVer, exigirAlcanceEquipo(), fichasEquipo.historialPdf);
router.post('/equipos/:id/fichas/historial/observacion', ...permisoFichas, sinAlcanceRestringido, fichasEquipo.historialObservacion);
router.put('/equipos/:id/fichas/historial/observacion', ...permisoFichas, sinAlcanceRestringido, fichasEquipo.historialObservacionEditar);
router.post('/equipos/:id/fichas/historial/observacion/eliminar', ...permisoFichas, sinAlcanceRestringido, fichasEquipo.historialObservacionEliminar);
// Registro interno de observaciones eliminadas: el servicio exige Informática o Gestión de Calidad.
router.get('/equipos/:id/fichas/historial/eliminadas', verifyToken, fichasEquipo.historialEliminadas);
router.get('/equipos/:id/fichas/tecnica', ...permisoFichasVer, exigirAlcanceEquipo(), fichasEquipo.tecnicaDatos);
router.get('/equipos/:id/fichas/recepcion', ...permisoFichas, exigirAlcanceEquipo(), fichasEquipo.recepcionDatos);
router.post('/equipos/:id/fichas/tecnica/pdf', ...permisoFichasVer, exigirAlcanceEquipo(), fichasEquipo.tecnicaPdf);
// Fichas guardadas.
router.post('/equipos/fichas/entrega/guardar', ...permisoFichas, sinAlcanceRestringido, fichasEquipo.entregaGuardar);
router.post('/equipos/fichas/recepcion/guardar', ...permisoFichas, sinAlcanceRestringido, fichasEquipo.recepcionGuardar);
router.get('/equipos/fichas/guardadas/:idFicha/pdf', ...permisoFichas, exigirAlcanceEquipo(equipoDeFichaGuardada), fichasEquipo.guardadaPdf);
// Archivo de fichas guardadas de todos los equipos (consulta por año / formulario / sede).
router.get('/equipos/fichas/archivo', ...permisoFichas, sinAlcanceRestringido, fichasEquipo.archivoListar);
router.get('/equipos/fichas/archivo/anios', ...permisoFichas, sinAlcanceRestringido, fichasEquipo.archivoAnios);
// Anular una ficha guardada: solo quien edita equipos (queda como ANULADA, con motivo).
router.post('/equipos/fichas/guardadas/:idFicha/anular', verifyToken, verifyPermission(['AI_MA_EDITAR_EQUIPO', 'GC_EQUIPOS']), fichasEquipo.guardadaAnular);
router.get('/equipos/:id/fichas/guardadas/vigente', ...permisoFichas, exigirAlcanceEquipo(), fichasEquipo.guardadaVigente);
router.post('/equipos/:id/fichas/tecnica/guardar', ...permisoFichas, sinAlcanceRestringido, fichasEquipo.tecnicaGuardar);
router.post('/equipos/:id/fichas/historial/guardar', ...permisoFichas, sinAlcanceRestringido, fichasEquipo.historialGuardar);
router.get('/equipos/:id/fichas/guardadas', ...permisoFichas, exigirAlcanceEquipo(), fichasEquipo.guardadasListar);

// --- SOLICITUDES ---
router.get('/equipos/:id/solicitudes', verifyToken, verifyPermission('EQ_VER_SOLICITUD'), solicitudController.getSolicitudesByEquipo);
router.post('/solicitudes', verifyToken, solicitudController.create);
router.get('/solicitudes', verifyToken, solicitudController.getAll);
router.put('/solicitudes/:id/status', verifyToken, solicitudController.updateStatus);
router.put('/solicitudes/:id/technical-review', verifyToken, solicitudController.reviewTechnical);
router.post('/solicitudes/:id/accept-review', verifyToken, solicitudController.acceptForReview);
router.get('/solicitudes/:id/historial', verifyToken, solicitudController.getHistorial);

export default router;
