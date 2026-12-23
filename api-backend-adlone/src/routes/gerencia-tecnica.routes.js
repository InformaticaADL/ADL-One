import express from 'express';
import gerenciaTecnicaController from '../controllers/gerencia-tecnica.controller.js';
import { authenticate } from '../middlewares/auth.middleware.js';

const router = express.Router();

// Solo lectura sobre LaboratorioADL (Sección 5, Programas 1, 5, 10)
router.get('/tiempos-respuesta', authenticate, gerenciaTecnicaController.consultarTiemposRespuesta);

export default router;
