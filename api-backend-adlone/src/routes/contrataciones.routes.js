import express from 'express';
import fs from 'fs';
import multer from 'multer';
import { authenticate } from '../middlewares/auth.middleware.js';
import contratacionesService, { CARPETA_TEMPORAL, tiposDocumento } from '../services/contrataciones.service.js';
import { pdfFormulario } from '../services/contrataciones.pdf.js';
import { ESQUEMAS } from '../services/formatosRhu/index.js';
import escaneoRemotoService, { urlEscaneo } from '../services/escaneoRemoto.service.js';
import cargaCodigoService from '../services/cargaCodigo.service.js';
import { completarConDocumento } from '../services/documentoCompleto.service.js';
import { verificacionActiva } from '../services/codigoFormulario.js';
import { crearZip } from '../utils/zip.js';
import { successResponse, errorResponse } from '../utils/response.js';
import logger from '../utils/logger.js';
import { getConnection } from '../config/database.js';
import { PERMISOS_GC, PERMISOS_CONTRATACIONES, permisosGc, puedeGc } from '../utils/permisosCalidad.js';

// Gestión de Calidad › Contrataciones (ruta de ingreso y capacitación). Montada en /api/contrataciones.
const router = express.Router();
router.use(authenticate);
// Entrar a Contrataciones exige alguno de sus permisos (traer personal, enmendar, carga por código o eliminar), no el de
// gestión de equipos: antes bastaba con GC_ACCESO, GC_EQUIPOS o MA_A_GEST_EQUIPO, y por eso la veían roles que solo
// trabajan con equipos aunque se les quitaran todos los permisos de Contrataciones.
const permiso = async (req, res, next) => {
    try {
        const tiene = await permisosGc(await getConnection(), req.user?.id, PERMISOS_CONTRATACIONES);
        if (Object.values(tiene).some(Boolean)) return next();
        return errorResponse(res, 'No tiene permisos de Contrataciones (Configurar rol / permisos › Gestión de Calidad › Contrataciones).', 403);
    } catch (e) {
        logger.error('[Contrataciones] permiso:', e);
        return errorResponse(res, 'No se pudo revisar el permiso', 500);
    }
};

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

// Eliminar una contratación: permiso «Contrataciones: eliminar un proceso» (antes, solo el rol de Informática).
const puedeEliminar = async (user) => puedeGc(await getConnection(), user?.id, PERMISOS_GC.CONTRAT_ELIMINAR);

// Esquemas de llenado de los formularios (campos de la pantalla). Sin coordenadas: esas solo las usa el PDF. Antes de /:id.
router.get('/formatos', permiso, manejar(async (req, res) => {
    const sinPdf = (c) => {
        const { pdf: _pdf, ...resto } = c;
        if (Array.isArray(resto.opciones)) resto.opciones = resto.opciones.map(({ pdf: _p, x: _x, ...o }) => o);
        if (Array.isArray(resto.filas)) resto.filas = resto.filas.map((f) => (typeof f === 'object' ? { clave: f.clave, texto: f.texto } : f));
        if (Array.isArray(resto.columnas)) resto.columnas = resto.columnas.map(({ x: _x, ancho: _a, tamano: _t, ...col }) => col);
        delete resto.obs;
        return { ...resto, ...(c.obs ? { conObservacion: true } : {}) };
    };
    const formatos = Object.fromEntries(Object.entries(ESQUEMAS).map(([codigo, e]) => [codigo, {
        ...e, secciones: (e.secciones ?? []).map((s) => ({ ...s, campos: (s.campos ?? []).map(sinPdf) })),
    }]));
    return successResponse(res, formatos);
}, 'No se pudieron leer los formatos de los formularios'));

// Escanear el documento firmado con el celular: la web consulta si ya llegó (y recibe la lista de documentos). Antes de /:id.
router.get('/escaneo/:token', permiso, manejar(async (req, res) => {
    if (!/^[a-f0-9]{64}$/.test(req.params.token)) return errorResponse(res, 'Sesión no válida', 400);
    return successResponse(res, escaneoRemotoService.estado(req.params.token, req.user?.id));
}, 'No se pudo leer el escaneo'));

// Fichas registradas de un formulario en todos los procesos (sección Fichas). Antes de /:id.
router.get('/formularios/:codigo/registros', permiso, manejar(async (req, res) => {
    if (!codigoValido(req.params.codigo)) return errorResponse(res, 'Formulario no válido', 400);
    return successResponse(res, await contratacionesService.registrosFormulario(req.params.codigo));
}, 'No se pudieron leer las fichas registradas'));

router.get('/', permiso, manejar(async (req, res) => successResponse(res, await contratacionesService.listar({ area: req.query.area })), 'No se pudieron leer los procesos'));
router.post('/', permiso, manejar(async (req, res) => successResponse(res, await contratacionesService.crear(req.body, req.user), 'Proceso de contratación creado'), 'No se pudo crear el proceso'));
// Trae a los muestreadores habilitados como registros previos (sin duplicar). Solo Gestión de Calidad (lo valida el servicio).
router.post('/importar-registrados', permiso, manejar(async (req, res) =>
    successResponse(res, await contratacionesService.importarRegistrados(req.user), 'Muestreadores registrados agregados'), 'No se pudieron traer los muestreadores'));
// Agrega a una persona que ya trabaja en ADL, en cualquier cargo, como registro previo (solo Gestión de Calidad).
router.post('/registrado', permiso, manejar(async (req, res) =>
    successResponse(res, await contratacionesService.crearRegistrado(req.body, req.user), 'Persona registrada agregada'), 'No se pudo agregar a la persona'));

// Carga por código (registros previos): varias fotos o PDF; cada hoja va al formulario cuyo código trae impreso.
const subirCarga = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 100 * 1024 * 1024, files: 60 }, // un PDF con todo escaneado puede pesar bastante
    fileFilter: (req, file, cb) => (tiposDocumento.includes(file.mimetype) ? cb(null, true) : cb(new Error('Formato no permitido: adjunte PDF, JPG o PNG'))),
});
const recibirCarga = (req, res, next) => subirCarga.array('archivos', 60)(req, res, (err) => {
    if (!err) return next();
    const mensaje = err.code === 'LIMIT_FILE_SIZE' ? 'Un archivo supera los 100 MB.'
        : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE' ? 'Máximo 60 archivos por carga.' : (err.message || 'No se pudieron recibir los archivos');
    return errorResponse(res, mensaje, 400);
});
const tokenCarga = (t) => /^[a-f0-9]{32}$/.test(String(t || ''));
router.post('/:id/documentos/carga', permiso, recibirCarga, manejar(async (req, res) => {
    if (!/^\d+$/.test(String(req.params.id))) return errorResponse(res, 'Proceso no válido', 400);
    return successResponse(res, await cargaCodigoService.iniciar(req.params.id, req.files, req.user), 'Leyendo las hojas');
}, 'No se pudo iniciar la carga'));
router.get('/:id/documentos/carga/:token', permiso, manejar(async (req, res) => {
    if (!tokenCarga(req.params.token)) return errorResponse(res, 'Carga no válida', 400);
    return successResponse(res, cargaCodigoService.estado(req.params.token, req.params.id, req.user));
}, 'No se pudo leer la carga'));
// Una hoja de la carga en tamaño grande (para verla al asignarla).
router.get('/:id/documentos/carga/:token/hoja/:n', permiso, manejar(async (req, res) => {
    if (!tokenCarga(req.params.token) || !/^\d+$/.test(String(req.params.n))) return errorResponse(res, 'Hoja no válida', 400);
    const jpeg = await cargaCodigoService.imagenHoja(req.params.token, req.params.id, req.params.n, req.user);
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'no-store');
    return res.send(jpeg);
}, 'No se pudo abrir la hoja'));
// Confirmar el reparto propuesto (puede estar cambiado): { grupos: { 'Rhu-35': [1, 2, 5], … } }.
router.post('/:id/documentos/carga/:token/confirmar', permiso, manejar(async (req, res) => {
    if (!tokenCarga(req.params.token)) return errorResponse(res, 'Carga no válida', 400);
    return successResponse(res, await cargaCodigoService.confirmar(req.params.token, req.params.id, req.body?.grupos, req.user), 'Guardando el reparto');
}, 'No se pudo confirmar el reparto'));
router.post('/:id/documentos/carga/:token/asignar', permiso, manejar(async (req, res) => {
    if (!tokenCarga(req.params.token) || !codigoValido(req.body?.codigo)) return errorResponse(res, 'Datos no válidos', 400);
    return successResponse(res, await cargaCodigoService.asignar(req.params.token, req.params.id, req.body.hojas, req.body.codigo, req.user), 'Hojas asignadas');
}, 'No se pudieron asignar las hojas'));
router.post('/:id/documentos/carga/:token/descartar', permiso, manejar(async (req, res) => {
    if (!tokenCarga(req.params.token)) return errorResponse(res, 'Carga no válida', 400);
    return successResponse(res, cargaCodigoService.descartar(req.params.token, req.params.id, req.body?.hojas, req.user), 'Hojas descartadas');
}, 'No se pudieron descartar las hojas'));

// Vista previa de un formulario con lo que se está llenando (no guarda nada). Antes de /:id.
router.post('/vista-previa/:codigo', permiso, manejar(async (req, res) => {
    if (!codigoValido(req.params.codigo)) return errorResponse(res, 'Formulario no válido', 400);
    return enviarPdf(res, await pdfFormulario(req.params.codigo, req.body || {}), `OI-FoGe-${req.params.codigo}.pdf`);
}, 'No se pudo generar la vista previa'));

router.get('/:id', permiso, manejar(async (req, res) => successResponse(res, await contratacionesService.obtener(req.params.id)), 'No se pudo leer el proceso'));
// Eliminar del proceso: borra todo (formularios, documentos, carpeta) sin dejar registro. Solo Informática.
router.delete('/:id', permiso, manejar(async (req, res) => {
    if (!(await puedeEliminar(req.user))) return errorResponse(res, 'No tiene el permiso para eliminar una contratación (Contrataciones: eliminar un proceso).', 403);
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
// Registro previo: llenar a mano un formulario de un paso anterior (borrador o completo), sin mover el proceso.
router.put('/:id/formularios/:codigo/previo', permiso, manejar(async (req, res) => {
    if (!codigoValido(req.params.codigo) || !/^\d+$/.test(String(req.params.id))) return errorResponse(res, 'Formulario no válido', 400);
    const { paso, datos, completar } = req.body || {};
    return successResponse(res, await contratacionesService.llenarPrevio(req.params.id, paso, req.params.codigo, datos || {}, completar === true, req.user),
        completar === true ? 'Formulario completo' : 'Borrador guardado');
}, 'No se pudo guardar el formulario'));
// Datos básicos de la persona (nombre, RUT y correo): completarlos o corregirlos.
router.put('/:id/datos', permiso, manejar(async (req, res) => {
    if (!/^\d+$/.test(String(req.params.id))) return errorResponse(res, 'Proceso no válido', 400);
    const { nombre, rut, correo } = req.body || {};
    return successResponse(res, await contratacionesService.actualizarDatos(req.params.id, { nombre, rut, correo }), 'Datos guardados');
}, 'No se pudieron guardar los datos'));
// Paso 7: qué evaluación se hace (teórica, práctica o ambas).
router.put('/:id/evaluacion-tp', permiso, manejar(async (req, res) => {
    if (!/^\d+$/.test(String(req.params.id))) return errorResponse(res, 'Proceso no válido', 400);
    return successResponse(res, await contratacionesService.elegirEvaluacionTp(req.params.id, req.body?.tipo), 'Evaluación elegida');
}, 'No se pudo guardar la evaluación elegida'));
// Completar un formulario del paso actual subiendo su documento firmado, sin llenarlo: se revisa que traiga su código impreso.
router.post('/:id/formularios/:codigo/documento', permiso, subirDocumento, manejar(async (req, res) => {
    if (!codigoValido(req.params.codigo) || !/^\d+$/.test(String(req.params.id))) {
        if (req.file?.path) fs.rm(req.file.path, { force: true }, () => {});
        return errorResponse(res, 'Formulario no válido', 400);
    }
    const { definicion, aprueba, cumple } = req.body || {};
    return successResponse(res, await completarConDocumento(req.params.id, req.params.codigo, req.file, { definicion, aprueba, cumple }, req.user), 'Formulario completo con su documento');
}, 'No se pudo completar el formulario con su documento'));
// Enmendar un formulario ya completado (error en un dato): solo Gestión de Calidad, con motivo obligatorio (lo valida el servicio).
router.post('/:id/formularios/:idFormulario/enmendar', permiso, manejar(async (req, res) => {
    if (!/^\d+$/.test(String(req.params.id)) || !/^\d+$/.test(String(req.params.idFormulario))) return errorResponse(res, 'Formulario no válido', 400);
    const { datos, motivo } = req.body || {};
    return successResponse(res, await contratacionesService.enmendar(req.params.id, req.params.idFormulario, datos, motivo, req.user), 'Formulario enmendado');
}, 'No se pudo enmendar el formulario'));
router.get('/:id/formularios/:codigo/pdf', permiso, manejar(async (req, res) => {
    if (!codigoValido(req.params.codigo)) return errorResponse(res, 'Formulario no válido', 400);
    // ?paso=: un mismo formulario puede ir en dos pasos (ej. Rhu-35 en supervisión y en monitoreo).
    const paso = /^\d{1,2}$/.test(String(req.query.paso || '')) ? Number(req.query.paso) : undefined;
    const { datos, fecha } = await contratacionesService.formularioParaPdf(req.params.id, req.params.codigo, paso);
    return enviarPdf(res, await pdfFormulario(req.params.codigo, datos, { fecha }), `OI-FoGe-${req.params.codigo}.pdf`);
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
// Escanear el documento firmado con el celular: crea la sesión y devuelve el QR. Lo que envía el celular se guarda igual
// que «Subir documento firmado» (mismo paso, formulario y versión nueva), a nombre de quien generó el QR.
router.post('/:id/escaneo', permiso, manejar(async (req, res) => {
    const { paso, codigo, titulo } = req.body || {};
    if (!codigoValido(codigo)) return errorResponse(res, 'Formulario no válido', 400);
    const proceso = await contratacionesService.obtener(req.params.id); // que exista (y se pueda leer)
    const usuario = { id: req.user?.id, name: req.user?.name };
    const sesion = await escaneoRemotoService.crear({
        titulo: titulo || `OI-FoGe-${codigo}`,
        // Sin datos personales en la página del celular: solo el número de proceso y el paso.
        subtitulo: `Proceso N° ${String(proceso.id_contratacion).padStart(6, '0')} · paso ${Number(paso)}`,
        usuario,
        url: (token) => urlEscaneo(req, token),
        codigo, // las hojas deben traer impreso este código (OI-FoGe/Rhu-XX); si no, el celular avisa «Documento inválido»
        guardar: (archivo, quien) => contratacionesService.subirDocumento(req.params.id, paso, codigo, archivo, quien, { origen: 'ESCANEO', verificado: verificacionActiva() }),
    });
    return successResponse(res, sesion, 'Escanee el código con el celular');
}, 'No se pudo preparar el escaneo'));
// Eliminar un documento subido o escaneado por error, para volver a subirlo o escanearlo.
router.delete('/:id/documentos/:idDocumento', permiso, manejar(async (req, res) => {
    if (!/^\d+$/.test(String(req.params.id)) || !/^\d+$/.test(String(req.params.idDocumento))) return errorResponse(res, 'Documento no válido', 400);
    return successResponse(res, await contratacionesService.eliminarDocumento(req.params.id, req.params.idDocumento), 'Documento eliminado');
}, 'No se pudo eliminar el documento'));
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
    for (const g of generados) entradas.push({ nombre: g.nombre, datos: await pdfFormulario(g.codigo, g.datos, { fecha: g.fecha }) });
    const zip = crearZip(entradas.map((e) => ({ ...e, nombre: `${nombreZip}/${e.nombre}` })));
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; ${nombreDescarga(`${nombreZip}.zip`)}`);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(zip);
}, 'No se pudo armar el expediente'));

export default router;
