import estadisticaService from '../services/estadistica.service.js';
import {
  buildZipBuffer,
  generarPdfsPositivosPorCaso,
} from '../services/estadistica-informe-pdf.service.js';
import {
  guardarFirmaUsuario,
  listarUsuariosConFirma,
  quitarFirmaUsuario,
} from '../services/estadistica-firmas.service.js';
import logger from '../utils/logger.js';

class EstadisticaController {
  async getCatalogosSernapesca(req, res) {
    try {
      const data = await estadisticaService.getCatalogosSernapesca();
      return res.json({ success: true, data });
    } catch (error) {
      logger.error('Error in EstadisticaController.getCatalogosSernapesca:', error);
      return res.status(500).json({
        success: false,
        message: error.message || 'Error al obtener catálogos de Sernapesca',
      });
    }
  }

  async consultarCasosSernapesca(req, res) {
    try {
      const data = await estadisticaService.consultarCasosSernapesca(req.query);
      return res.json({ success: true, data });
    } catch (error) {
      logger.error('Error in EstadisticaController.consultarCasosSernapesca:', error);
      return res.status(500).json({
        success: false,
        message: error.message || 'Error al consultar casos para planillas Sernapesca',
      });
    }
  }

  async consultarSrsEstadio(req, res) {
    try {
      const data = await estadisticaService.consultarSrsEstadio(req.query);
      return res.json({ success: true, data });
    } catch (error) {
      logger.error('Error in EstadisticaController.consultarSrsEstadio:', error);
      return res.status(500).json({
        success: false,
        message: error.message || 'Error al consultar SRS Estadío',
      });
    }
  }

  async getCatalogosConfirmacionSifa(req, res) {
    try {
      const data = await estadisticaService.getCatalogosConfirmacionSifa();
      return res.json({ success: true, data });
    } catch (error) {
      logger.error('Error in EstadisticaController.getCatalogosConfirmacionSifa:', error);
      return res.status(500).json({
        success: false,
        message: error.message || 'Error al obtener catálogos de Confirmación SIFA',
      });
    }
  }

  async consultarConfirmacionSifa(req, res) {
    try {
      const data = await estadisticaService.consultarConfirmacionSifa(req.query);
      return res.json({ success: true, data });
    } catch (error) {
      logger.error('Error in EstadisticaController.consultarConfirmacionSifa:', error);
      return res.status(500).json({
        success: false,
        message: error.message || 'Error al consultar Confirmación SIFA',
      });
    }
  }

  async descargarInformesPositivosPdf(req, res) {
    try {
      const { casos, idPrograma, formato = 'zip', carpeta = 'casos-positivos' } = req.body || {};
      if (!Array.isArray(casos) || casos.length === 0) {
        return res.status(400).json({
          success: false,
          message: 'Debe proporcionar al menos un caso positivo.',
        });
      }

      const { archivos, noEncontrados } = await generarPdfsPositivosPorCaso(casos, idPrograma);

      if (formato === 'json') {
        return res.json({
          success: true,
          data: {
            archivos: archivos.map((a) => ({
              caso: a.caso,
              filename: a.filename,
              base64: a.buffer.toString('base64'),
            })),
            noEncontrados,
          },
        });
      }

      const safeCarpeta = String(carpeta || 'casos-positivos').replace(/[<>:"/\\|?*]+/g, '_');
      const zipBuffer = buildZipBuffer(archivos, safeCarpeta);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${safeCarpeta}.zip"`);
      res.setHeader('X-Casos-Encontrados', String(archivos.length));
      if (noEncontrados.length > 0) {
        res.setHeader('X-Casos-No-Encontrados', noEncontrados.join(','));
      }
      return res.send(zipBuffer);
    } catch (error) {
      logger.error('Error in EstadisticaController.descargarInformesPositivosPdf:', error);
      return res.status(500).json({
        success: false,
        message: error.message || 'Error al generar PDFs de casos positivos',
      });
    }
  }

  async listarFirmas(req, res) {
    try {
      const data = await listarUsuariosConFirma();
      return res.json({ success: true, data });
    } catch (error) {
      logger.error('Error in EstadisticaController.listarFirmas:', error);
      return res.status(error.status || 500).json({
        success: false,
        message: error.message || 'Error al listar firmas de Estadística',
      });
    }
  }

  async guardarFirma(req, res) {
    try {
      const { idUsuario } = req.params;
      const { imagen, origen, cargo } = req.body || {};
      const data = await guardarFirmaUsuario(idUsuario, {
        imagen,
        origen,
        cargo,
        idUsuarioRegistra: req.user?.id,
      });
      return res.json({ success: true, data });
    } catch (error) {
      logger.error('Error in EstadisticaController.guardarFirma:', error);
      return res.status(error.status || 500).json({
        success: false,
        message: error.message || 'Error al guardar firma en ReporteSernapesca',
      });
    }
  }

  async quitarFirma(req, res) {
    try {
      const { idUsuario } = req.params;
      const data = await quitarFirmaUsuario(idUsuario);
      return res.json({ success: true, data });
    } catch (error) {
      logger.error('Error in EstadisticaController.quitarFirma:', error);
      return res.status(error.status || 500).json({
        success: false,
        message: error.message || 'Error al quitar firma en ReporteSernapesca',
      });
    }
  }
}

export default new EstadisticaController();
