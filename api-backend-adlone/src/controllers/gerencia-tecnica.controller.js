import gerenciaTecnicaService from '../services/gerencia-tecnica.service.js';
import logger from '../utils/logger.js';

class GerenciaTecnicaController {
  async consultarTiemposRespuesta(req, res) {
    try {
      const data = await gerenciaTecnicaService.consultarTiemposRespuesta(req.query);
      return res.json({ success: true, data });
    } catch (error) {
      logger.error('Error in GerenciaTecnicaController.consultarTiemposRespuesta:', error);
      return res.status(500).json({
        success: false,
        message: error.message || 'Error al consultar tiempos de respuesta'
      });
    }
  }
}

export default new GerenciaTecnicaController();
