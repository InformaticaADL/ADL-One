import express from 'express';
import estadisticaController from '../controllers/estadistica.controller.js';
import { authenticate } from '../middlewares/auth.middleware.js';

const router = express.Router();

router.use(authenticate);

router.get('/sernapesca/catalogos', estadisticaController.getCatalogosSernapesca.bind(estadisticaController));
router.get('/sernapesca/casos', estadisticaController.consultarCasosSernapesca.bind(estadisticaController));
router.get('/sernapesca/srs-estadio', estadisticaController.consultarSrsEstadio.bind(estadisticaController));
router.post('/sernapesca/informes-positivos-pdf', estadisticaController.descargarInformesPositivosPdf.bind(estadisticaController));

router.get('/confirmacion-sifa/catalogos', estadisticaController.getCatalogosConfirmacionSifa.bind(estadisticaController));
router.get('/confirmacion-sifa/casos', estadisticaController.consultarConfirmacionSifa.bind(estadisticaController));

router.get('/firmas', estadisticaController.listarFirmas.bind(estadisticaController));
router.put('/firmas/:idUsuario', estadisticaController.guardarFirma.bind(estadisticaController));
router.delete('/firmas/:idUsuario', estadisticaController.quitarFirma.bind(estadisticaController));

export default router;
