import express from 'express';
import fichaController from '../controllers/ficha.controller.js';
import { authenticate } from '../middlewares/auth.middleware.js';
import { protectInternalService } from '../middlewares/protectInternalService.js';
import { verifyPermission } from '../middlewares/verifyPermission.js';
import { validateRequest, fichaValidationSchemas } from '../middlewares/validate.middleware.js';
import { acotarFichaGem, acotarAgendaGem } from '../middlewares/empresaGem.middleware.js';

const router = express.Router();

// El rol GEM solo ve las empresas de su lista: toda ruta con una ficha (:id) o una agenda (:idAgendamam) por id lo comprueba.
router.param('id', acotarFichaGem);
router.param('idAgendamam', acotarAgendaGem);

router.get('/', authenticate, fichaController.getAll);
router.get('/mi-resumen', authenticate, fichaController.getResumenInicio);
router.get('/dashboard-operativo', authenticate, verifyPermission('MA_COORDINACION_ACCESO'), fichaController.getDashboardOperativo);
router.get('/en-proceso', authenticate, validateRequest(fichaValidationSchemas.getEnProceso), fichaController.getEnProceso);
router.get('/for-assignment', authenticate, fichaController.getForAssignment);
router.post('/verificar-link', authenticate, fichaController.verificarLink);
router.get('/ejecutados', authenticate, fichaController.getMuestreosEjecutados);
router.get('/posibles-duplicadas', authenticate, verifyPermission('FI_CREAR'), fichaController.posiblesDuplicadas);
router.get('/resolve-url', authenticate, fichaController.resolveGoogleMaps);
router.get('/analisis-por-defecto', authenticate, fichaController.getDefaultAnalyses);

router.post('/create', authenticate, verifyPermission('FI_CREAR'), validateRequest(fichaValidationSchemas.create), fichaController.create);
router.post('/create-grupo', authenticate, verifyPermission('FI_CREAR'), validateRequest(fichaValidationSchemas.createGrupo), fichaController.createGrupo);
router.post('/agrupar', authenticate, verifyPermission(['FI_CREAR', 'FI_GEST_ASIG']), fichaController.agrupar);
router.post('/desagrupar', authenticate, verifyPermission(['FI_CREAR', 'FI_GEST_ASIG']), fichaController.desagrupar);
router.get('/:id/grupo', authenticate, fichaController.getGrupo);
router.get('/:id/programacion', authenticate, fichaController.getProgramacion);
router.get('/:id/acompanante', authenticate, fichaController.getAcompanante);
router.put('/:id/acompanante', authenticate, verifyPermission('FI_GEST_ASIG'), fichaController.setAcompanante);
router.post('/:id/approve', authenticate, verifyPermission('FI_APROBAR_TEC'), validateRequest(fichaValidationSchemas.approve), fichaController.approve);
router.post('/:id/approve-visita/tecnica', authenticate, verifyPermission('FI_APROBAR_TEC'), validateRequest(fichaValidationSchemas.approve), (req, res) => fichaController.aprobarVisita(Object.assign(req, { params: { ...req.params, etapa: 'tecnica' } }), res));
router.post('/:id/approve-visita/coordinacion', authenticate, verifyPermission('FI_APROBAR_COO'), validateRequest(fichaValidationSchemas.approveCoordinacion), (req, res) => fichaController.aprobarVisita(Object.assign(req, { params: { ...req.params, etapa: 'coordinacion' } }), res));
router.get('/agenda/:idAgenda/cancelaciones', authenticate, fichaController.cancelacionesDeAgenda);
router.get('/cancelaciones/foto/:idFoto', authenticate, fichaController.fotoDeCancelacion);
router.post('/agenda/:idAgenda/reactivar', authenticate, verifyPermission('MA_CALENDARIO_CANCELAR'), fichaController.reactivarMuestreo);
router.post('/:id/cancelar-visita', authenticate, verifyPermission(['FI_EDITAR', 'MA_CALENDARIO_CANCELAR']), fichaController.cancelarVisita);
router.post('/:id/quitar-puntos', authenticate, verifyPermission('FI_EDITAR'), fichaController.quitarPuntosVisita);
router.post('/:id/agregar-puntos', authenticate, verifyPermission('FI_EDITAR'), fichaController.agregarPuntosVisita);
router.post('/:id/editar-visita', authenticate, verifyPermission('FI_EDITAR'), fichaController.actualizarVisita);
router.post('/:id/puntos-visita', authenticate, verifyPermission('FI_EDITAR'), fichaController.actualizarPuntosVisita);
router.post('/:id/observacion-comercial', authenticate, verifyPermission('FI_EDITAR'), fichaController.actualizarObservacionComercial);
router.post('/:id/indicacion-muestreador/tecnica', authenticate, verifyPermission('FI_APROBAR_TEC'), (req, res) => fichaController.agregarIndicacionMuestreador(Object.assign(req, { params: { ...req.params, etapa: 'tecnica' } }), res));
router.post('/:id/indicacion-muestreador/coordinacion', authenticate, verifyPermission('FI_APROBAR_COO'), (req, res) => fichaController.agregarIndicacionMuestreador(Object.assign(req, { params: { ...req.params, etapa: 'coordinacion' } }), res));
router.post('/:id/observacion-muestreador', authenticate, verifyPermission('FI_EDITAR'), fichaController.actualizarObservacionMuestreador);
router.post('/:id/reject-visita/tecnica', authenticate, verifyPermission('FI_RECHAZAR_TEC'), validateRequest(fichaValidationSchemas.reject), (req, res) => fichaController.rechazarVisita(Object.assign(req, { params: { ...req.params, etapa: 'tecnica' } }), res));
router.post('/:id/reject-visita/coordinacion', authenticate, verifyPermission('FI_RECHAZAR_COO'), validateRequest(fichaValidationSchemas.reviewCoordinacion), (req, res) => fichaController.rechazarVisita(Object.assign(req, { params: { ...req.params, etapa: 'coordinacion' } }), res));
router.post('/:id/reject', authenticate, verifyPermission('FI_RECHAZAR_TEC'), validateRequest(fichaValidationSchemas.reject), fichaController.reject);
router.post('/:id/approve-coordinacion', authenticate, verifyPermission('FI_APROBAR_COO'), validateRequest(fichaValidationSchemas.approveCoordinacion), fichaController.approveCoordinacion);
router.post('/:id/review-coordinacion', authenticate, verifyPermission('FI_RECHAZAR_COO'), validateRequest(fichaValidationSchemas.reviewCoordinacion), fichaController.reviewCoordinacion);
router.post('/batch-agenda', authenticate, verifyPermission(['FI_GEST_ASIG', 'MA_RUTA_CREAR']), validateRequest(fichaValidationSchemas.batchUpdateAgenda), fichaController.batchUpdateAgenda);
router.post('/cancel-sampling', authenticate, verifyPermission('MA_CALENDARIO_CANCELAR'), fichaController.cancelSampling);
router.post('/:id/cancel-ficha', authenticate, verifyPermission(['FI_EDITAR', 'MA_CALENDARIO_CANCELAR']), fichaController.cancelFicha);
router.post('/unassign-agenda', authenticate, verifyPermission(['FI_GEST_ASIG', 'MA_CALENDARIO_CANCELAR']), fichaController.unassignAgenda);
router.post('/enviar-documento-manual', authenticate, fichaController.enviarDocumentoManual);
router.get('/foma-destinatarios', authenticate, fichaController.getFomaDestinatarios);
router.get('/enmienda-estado', authenticate, fichaController.getEstadoEnmienda);
router.post('/enmendar', authenticate, fichaController.enmendarMuestreo);
router.post('/enmienda-borrador', authenticate, fichaController.borradorEnmienda);
router.post('/regenerar-documentos', authenticate, fichaController.regenerarDocumentos);
router.get('/cadena-opciones', authenticate, fichaController.getCadenasOpciones);
router.post('/cadena-generar', authenticate, fichaController.generarCadena);
router.post('/interno/muestreo-completado', protectInternalService, fichaController.notificarMuestreoCompletado);
router.get('/:id/assignment-detail', authenticate, validateRequest(fichaValidationSchemas.getAssignmentDetail), fichaController.getAssignmentDetail);
router.get('/:id/execution-detail', authenticate, fichaController.getExecutionDetail);
router.get('/:id/historial', authenticate, fichaController.getHistorial);
router.get('/:id/pdf', authenticate, fichaController.downloadPdf);
router.get('/:id/excel', authenticate, fichaController.downloadExcel);
router.post('/sincronizar-equipos', authenticate, verifyPermission(['FI_GEST_ASIG', 'MA_A_GEST_EQUIPO', 'FI_EDITAR']), fichaController.sincronizarEquipos);
router.get('/:id/sampling-equipos', authenticate, fichaController.getSamplingEquipos);
router.get('/:id', authenticate, validateRequest(fichaValidationSchemas.getById), fichaController.getById);
router.post('/:id/agenda', authenticate, verifyPermission(['FI_GEST_ASIG', 'MA_RUTA_CREAR']), validateRequest(fichaValidationSchemas.updateAgenda), fichaController.updateAgenda);
router.patch('/agenda/:idAgendamam/realizado-gem', authenticate, fichaController.updateRealizadoGem);
router.patch('/agenda/:idAgendamam/caso-adlab', authenticate, fichaController.updateCasoAdlab);
// Solo la Jefatura Técnica (la que administra a las personas GEM) puede deshacer «Realizado por GEM».
router.post('/agenda/:idAgendamam/revertir-realizado', authenticate, verifyPermission('GEM_USUARIOS'), fichaController.revertirRealizadoGem);
router.get('/agenda/:idAgendamam/oi-opciones', authenticate, fichaController.getOpcionesOi);
router.get('/agenda/:idAgendamam/puntos-visita', authenticate, fichaController.getPuntosVisita);
router.post('/:id/update', authenticate, verifyPermission('FI_EDITAR'), fichaController.update);

export default router;

