import fs from 'fs';
import path from 'path';
import os from 'os';
import QRCode from 'qrcode';
import equipoService, { siglaDisponible, habilitarVerifTemp } from '../services/equipo.service.js';
import equipoMovilService from '../services/equipoMovil.service.js';
import { getConnection } from '../config/database.js';
import equipoExcelImportService from '../services/equipo-excel-import.service.js';
import equipoTemperaturaImportService from '../services/equipo-temperatura-import.service.js';
import { generarInventarioExcel, generarTemperaturasExcel } from '../services/equipo-excel-export.service.js';
import logger from '../utils/logger.js';
import { catalogoReglas } from '../utils/reglasControlEquipo.js';
import { errorSqlLegible, ETIQUETAS_EQUIPO } from '../utils/errorSqlLegible.js';

// La descarga pasa por la API (y no por el /uploads estático) para que respete
// el token y devuelva el nombre real del documento en vez del nombre aleatorio
// con que se guardó en disco.
const enviarDocumento = (res, doc) => {
    const abs = equipoService.resolveDocumentoPath(doc.documento_ruta);
    if (!abs || !fs.existsSync(abs)) {
        return res.status(404).json({ success: false, message: 'El archivo ya no está disponible en el servidor' });
    }
    const nombre = doc.documento_nombre || path.basename(abs);
    const nombreDescarga = path.extname(nombre) ? nombre : `${nombre}${path.extname(abs)}`;
    return res.download(abs, nombreDescarga);
};

// URL de la ficha móvil del equipo que codifica el QR. Igual que urlPublica (firmaRemota): si el servidor se ve como
// "localhost" (no alcanzable desde el celular) se usa la IP de la red local; FIRMA_REMOTA_URL_BASE la fija a mano.
const urlEquipoMovil = (req, token) => {
    let base = process.env.FIRMA_REMOTA_URL_BASE ? process.env.FIRMA_REMOTA_URL_BASE.replace(/\/$/, '') : null;
    if (!base) {
        const [host, puerto] = String(req.headers.host || '').split(':');
        let destino = host;
        if (!host || ['localhost', '127.0.0.1', '::1', '[::1]'].includes(host)) {
            const ip = Object.values(os.networkInterfaces()).flat().find((x) => x && x.family === 'IPv4' && !x.internal);
            destino = ip?.address || host || 'localhost';
        }
        base = `${req.protocol}://${destino}${puerto ? `:${puerto}` : ''}`;
    }
    return `${base}/firma/equipo/?t=${token}`;
};

// El nombre del archivo lleva tildes y "°": va codificado en filename* y con una versión ASCII de respaldo.
const enviarExcelFormato = async (res, generar, que) => {
    try {
        const { buffer, nombre } = await generar();
        const ascii = nombre.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7E]/g, '').replace(/"/g, '');
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nombre)}`);
        res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
        res.send(Buffer.from(buffer));
    } catch (error) {
        logger.error(`Controller export ${que} error:`, error);
        res.status(500).json({ success: false, message: `Error al exportar ${que} a Excel` });
    }
};

export const equipoController = {
    getEquipos: async (req, res) => {
        try {
            // req.alcanceEquipos lo deja el middleware cargarAlcance (null = ve todos los equipos).
            const result = await equipoService.getEquipos({ ...req.query, _alcance: req.alcanceEquipos || null });
            res.json({ success: true, ...result });
        } catch (error) {
            logger.error('Controller getEquipos error:', error);
            res.status(500).json({ success: false, message: 'Error al obtener equipos' });
        }
    },

    getResumenCalidad: async (req, res) => {
        try {
            const data = await equipoService.getResumenCalidad(req.alcanceEquipos || null);
            res.json({ success: true, data });
        } catch (error) {
            logger.error('Controller getResumenCalidad error:', error);
            res.status(500).json({ success: false, message: 'Error al obtener el resumen de equipos' });
        }
    },

    exportExcel: async (req, res) => {
        try {
            const buffer = await equipoService.exportEquiposExcel(req.query);
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', `attachment; filename=Reporte_Equipos_${new Date().toISOString().split('T')[0]}.xlsx`);
            res.send(buffer);
        } catch (error) {
            logger.error('Controller exportExcel error:', error);
            res.status(500).json({ success: false, message: 'Error al exportar a Excel' });
        }
    },

    // Inventario y resumen de T° en el mismo formato que se sube para analizar (se pueden volver a subir).
    exportInventarioFormato: async (req, res) => enviarExcelFormato(res, generarInventarioExcel, 'inventario'),
    exportTemperaturasFormato: async (req, res) => enviarExcelFormato(res, generarTemperaturasExcel, 'temperaturas'),

    getNextCorrelativo: async (req, res) => {
        try {
            const { tipo } = req.params;
            const result = await equipoService.getNextCorrelativo(tipo);
            res.json({ success: true, data: result });
        } catch (error) {
            logger.error('Controller getNextCorrelativo error:', error);
            res.status(500).json({ success: false, message: 'Error al obtener el siguiente correlativo' });
        }
    },

    suggestNextCode: async (req, res) => {
        try {
            const { tipo, ubicacion, nombre } = req.query;
            if (!tipo || !ubicacion) {
                return res.status(400).json({ success: false, message: 'Faltan parámetros tipo y ubicacion' });
            }
            const result = await equipoService.suggestNextCode(tipo, ubicacion, nombre);
            res.json({ success: true, data: result });
        } catch (error) {
            logger.error('Controller suggestNextCode error:', error);
            res.status(500).json({ success: false, message: 'Error al sugerir el código del equipo' });
        }
    },

    // ¿La sigla está libre para un tipo de equipo nuevo? (el formulario avisa mientras se escribe)
    siglaDisponible: async (req, res) => {
        try {
            const sigla = String(req.query.sigla || '').trim();
            if (!/^[A-Za-z]{3}$/.test(sigla)) return res.status(400).json({ success: false, message: 'La sigla debe tener 3 letras' });
            const pool = await getConnection();
            res.json({ success: true, data: await siglaDisponible(pool, sigla) });
        } catch (error) {
            logger.error('Controller siglaDisponible error:', error);
            res.status(500).json({ success: false, message: 'No se pudo revisar la sigla' });
        }
    },

    // Habilitar un equipo Fuera de Servicio o Dado de Baja para la verificación de temperatura (o quitarlo).
    habilitarVerifTemp: async (req, res) => {
        try {
            const data = await habilitarVerifTemp(req.params.id, req.body?.habilitado === true, req.user?.id || null);
            res.json({ success: true, data, message: data.habilitado_verif_temp ? 'Equipo habilitado para la verificación de temperatura' : 'Equipo ya no habilitado para la verificación de temperatura' });
        } catch (error) {
            if (!error.statusCode) logger.error('Controller habilitarVerifTemp error:', error);
            res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : 'No se pudo cambiar la habilitación' });
        }
    },

    getEquipoById: async (req, res) => {
        try {
            const { id } = req.params;
            const result = await equipoService.getEquipoById(id);
            if (!result) {
                return res.status(404).json({ success: false, message: 'Equipo no encontrado' });
            }
            res.json({ success: true, data: result });
        } catch (error) {
            logger.error('Controller getEquipoById error:', error);
            res.status(500).json({ success: false, message: 'Error al obtener el equipo' });
        }
    },

    // QR del equipo: genera un token temporal (5 minutos) y codifica la URL de la ficha móvil (/firma/equipo/?t=…).
    // No pide inicio de sesión; pasados los 5 minutos el enlace deja de funcionar y hay que generar otro QR.
    getEquipoQr: async (req, res) => {
        try {
            const { id } = req.params;
            const equipo = await equipoService.getEquipoById(id);
            if (!equipo) return res.status(404).json({ success: false, message: 'Equipo no encontrado' });
            const { token, expira } = equipoMovilService.crearToken(Number(id));
            const url = urlEquipoMovil(req, token);
            const qr = await QRCode.toDataURL(url, { margin: 1, width: 600, errorCorrectionLevel: 'M' });
            res.json({ success: true, data: { url, qr, codigo: equipo.codigo, nombre: equipo.nombre, expira } });
        } catch (error) {
            logger.error('Controller getEquipoQr error:', error);
            res.status(500).json({ success: false, message: 'No se pudo generar el QR del equipo' });
        }
    },

    createEquipo: async (req, res) => {
        try {
            const userId = req.user?.id || null;
            const result = await equipoService.createEquipo(req.body, userId);
            res.json({ success: true, data: result, message: 'Equipo creado correctamente' });
        } catch (error) {
            logger.error('Controller createEquipo error:', error);
            errorSqlLegible(error, ETIQUETAS_EQUIPO);
            res.status(error.statusCode || 500).json({ success: false, message: error.message || 'Error al crear equipo' });
        }
    },

    updateEquipo: async (req, res) => {
        try {
            const { id } = req.params;
            const userId = req.user?.id || null;
            const result = await equipoService.updateEquipo(id, req.body, userId);
            res.json({ success: true, data: result, message: 'Equipo actualizado correctamente' });
        } catch (error) {
            logger.error('Controller updateEquipo error:', error);
            errorSqlLegible(error, ETIQUETAS_EQUIPO);
            res.status(error.statusCode || 500).json({ success: false, message: error.message || 'Error al actualizar equipo' });
        }
    },

    getEquipoHistorial: async (req, res) => {
        try {
            const { id } = req.params;
            const result = await equipoService.getEquipoHistorial(id);
            res.json({ success: true, data: result });
        } catch (error) {
            logger.error('Controller getEquipoHistorial error:', error);
            res.status(500).json({ success: false, message: 'Error al obtener historial del equipo' });
        }
    },

    deleteEquipo: async (req, res) => {
        try {
            const { id } = req.params;
            const userId = req.user?.id || null;
            const result = await equipoService.deleteEquipo(id, userId);
            res.json({ success: true, data: result, message: 'Equipo dado de baja correctamente' });
        } catch (error) {
            logger.error('Controller deleteEquipo error:', error);
            res.status(500).json({ success: false, message: 'Error al dar de baja el equipo' });
        }
    },

    /** Eliminación definitiva (solo ingresos erróneos, sin verificaciones/fichas asociadas). Pide observación. */
    eliminarEquipoDefinitivo: async (req, res) => {
        try {
            const result = await equipoService.eliminarEquipoDefinitivo(req.params.id, req.body, req.user);
            res.json({ success: true, data: result, message: 'Equipo eliminado definitivamente' });
        } catch (error) {
            const codigo = error.statusCode || error.status;
            if (codigo && codigo < 600) return res.status(codigo).json({ success: false, message: error.message });
            logger.error('Controller eliminarEquipoDefinitivo error:', error);
            res.status(500).json({ success: false, message: 'Error al eliminar el equipo' });
        }
    },

    /** Registro de equipos eliminados definitivamente. */
    equiposEliminados: async (req, res) => {
        try {
            const result = await equipoService.equiposEliminados(req.query);
            res.json({ success: true, data: result });
        } catch (error) {
            logger.error('Controller equiposEliminados error:', error);
            res.status(500).json({ success: false, message: 'Error al leer los equipos eliminados' });
        }
    },



    checkExpiration: async (req, res) => {
        try {
            const result = await equipoService.inactivateExpiredEquipos();
            res.json({ success: true, ...result });
        } catch (error) {
            logger.error('Controller checkExpiration error:', error);
            res.status(500).json({ success: false, message: 'Error checking expired equipment' });
        }
    },

    restoreVersion: async (req, res) => {
        try {
            const { id, idHistorial } = req.params;
            const userId = req.user?.id || null;
            const result = await equipoService.restoreEquipoVersion(id, idHistorial, userId);
            res.json({ success: true, data: result, message: 'Versión restaurada correctamente' });
        } catch (error) {
            logger.error('Controller restoreVersion error:', error);
            res.status(500).json({ success: false, message: 'Error al restaurar versión del equipo' });
        }
    },

    createEquiposBulk: async (req, res) => {
        try {
            const userId = req.user?.id || null;
            const result = await equipoService.createEquiposBulk(req.body, userId);
            res.json({ success: true, data: result, message: `${result.length} equipos creados correctamente` });
        } catch (error) {
            logger.error('Controller createEquiposBulk error:', error);
            res.status(error.statusCode || 500).json({ success: false, message: error.message || 'Error al crear equipos' });
        }
    },

    // Reglas de control de fechas por tipo de equipo (modalidades, frecuencias, cuál es
    // elegible). Es constante: el formulario la usa para mostrar solo lo que corresponde.
    getReglasControl: async (req, res) => {
        res.json({ success: true, data: catalogoReglas() });
    },

    getEquipoCatalogo: async (req, res) => {
        try {
            const result = await equipoService.getEquipoCatalogo();
            res.json({ success: true, data: result });
        } catch (error) {
            logger.error('Controller getEquipoCatalogo error:', error);
            res.status(500).json({ success: false, message: 'Error al obtener el catálogo de equipos' });
        }
    },

    createEquipoCatalogo: async (req, res) => {
        try {
            const result = await equipoService.createEquipoCatalogo(req.body);
            res.json({ success: true, data: result });
        } catch (error) {
            logger.error('Controller createEquipoCatalogo error:', error);
            res.status(500).json({ success: false, message: 'Error al crear el equipo en el catálogo' });
        }
    },

    updateEquipoCatalogo: async (req, res) => {
        try {
            const result = await equipoService.updateEquipoCatalogo(req.params.id, req.body);
            res.json({ success: true, data: result });
        } catch (error) {
            logger.error('Controller updateEquipoCatalogo error:', error);
            res.status(500).json({ success: false, message: 'Error al actualizar el equipo en el catálogo' });
        }
    },

    deleteEquipoCatalogo: async (req, res) => {
        try {
            const result = await equipoService.deleteEquipoCatalogo(req.params.id);
            res.json({ success: true, data: result });
        } catch (error) {
            logger.error('Controller deleteEquipoCatalogo error:', error);
            res.status(500).json({ success: false, message: 'Error al eliminar el equipo del catálogo' });
        }
    },

    // --- IMPORTACIÓN / VALIDACIÓN DESDE EXCEL ---

    // Solo lee y compara: no crea ni edita nada en la BD. El guardado de cada
    // fila se hace aparte, reutilizando createEquipo/updateEquipo de siempre.
    analizarExcel: async (req, res) => {
        try {
            if (!req.file) return res.status(400).json({ success: false, message: 'Debe adjuntar un archivo Excel' });
            const { rows, rowErrors } = await equipoExcelImportService.parseEquiposExcel(req.file.buffer);
            const resultado = await equipoExcelImportService.compararConBD(rows);
            res.json({ success: true, ...resultado, rowErrors });
        } catch (error) {
            logger.error('Controller analizarExcel error:', error);
            res.status(400).json({ success: false, message: error.message || 'No se pudo analizar el archivo' });
        }
    },

    // Solo lee y compara el "Resumen Verificaciones Intermedias T°": no crea
    // equipos (ese archivo no trae nombre/tipo/sede), solo ofrece actualizar
    // los que ya existen.
    analizarExcelTemperatura: async (req, res) => {
        try {
            if (!req.file) return res.status(400).json({ success: false, message: 'Debe adjuntar un archivo Excel' });
            const { rows, rowErrors } = await equipoTemperaturaImportService.parseTemperaturaExcel(req.file.buffer);
            const resultado = await equipoTemperaturaImportService.compararConBD(rows);
            res.json({ success: true, ...resultado, rowErrors });
        } catch (error) {
            logger.error('Controller analizarExcelTemperatura error:', error);
            res.status(400).json({ success: false, message: error.message || 'No se pudo analizar el archivo' });
        }
    },

    // Un solo botón para ambos analizadores: intenta leerlo como Inventario de
    // Equipos primero; si el archivo no trae esas columnas (parseEquiposExcel
    // tira un error descriptivo), lo intenta como Resumen de Temperaturas. El
    // campo "tipo" en la respuesta le dice al frontend qué modal mostrar.
    analizarExcelAuto: async (req, res) => {
        if (!req.file) return res.status(400).json({ success: false, message: 'Debe adjuntar un archivo Excel' });
        try {
            const { rows, rowErrors } = await equipoExcelImportService.parseEquiposExcel(req.file.buffer);
            const resultado = await equipoExcelImportService.compararConBD(rows);
            return res.json({ success: true, tipo: 'equipos', ...resultado, rowErrors });
        } catch (errorEquipos) {
            try {
                const { rows, rowErrors } = await equipoTemperaturaImportService.parseTemperaturaExcel(req.file.buffer);
                const resultado = await equipoTemperaturaImportService.compararConBD(rows);
                return res.json({ success: true, tipo: 'temperatura', ...resultado, rowErrors });
            } catch (errorTemperatura) {
                logger.error('Controller analizarExcelAuto error:', { errorEquipos: errorEquipos.message, errorTemperatura: errorTemperatura.message });
                return res.status(400).json({
                    success: false,
                    message: 'El archivo no corresponde al Inventario de Equipos ni al Resumen de Verificaciones de Temperatura. Verifique que sea el archivo correcto.'
                });
            }
        }
    },

    getEquipmentComparison: async (req, res) => {
        try {
            const { idOriginal, idNueva, idMuestreador } = req.query;
            if (!idOriginal || !idNueva || !idMuestreador) {
                return res.status(400).json({ success: false, message: 'Faltan parámetros idOriginal, idNueva e idMuestreador' });
            }
            const result = await equipoService.getEquipmentComparisonForResampling(idOriginal, idNueva, idMuestreador);
            res.json({ success: true, data: result });
        } catch (error) {
            logger.error('Controller getEquipmentComparison error:', error);
            res.status(500).json({ success: false, message: 'Error al obtener la comparación de equipos' });
        }
    },

    // --- DOCUMENTO DE LA REVISIÓN / MANTENCIÓN ---

    // Sube el archivo y devuelve su ruta, SIN tocar la base. La ruta se guarda
    // recién al grabar el equipo (PUT /equipos/:id), que es cuando se crea la
    // versión nueva: así el informe queda pegado a la revisión correcta y no a
    // la anterior, que en ese momento todavía es la vigente.
    subirArchivoDocumento: async (req, res) => {
        if (!req.file) return res.status(400).json({ success: false, message: 'No se recibió archivo' });
        res.json({
            success: true,
            data: {
                documento_nombre: (req.body.nombre_documento || '').trim() || req.file.originalname,
                documento_ruta: `/uploads/equipos/${req.file.filename}`,
                tamano_bytes: req.file.size
            },
            message: 'Archivo cargado'
        });
    },

    descargarDocumentoEquipo: async (req, res) => {
        try {
            const doc = await equipoService.getDocumentoEquipo(req.params.id);
            if (!doc) return res.status(404).json({ success: false, message: 'Este equipo no tiene documento adjunto' });
            return enviarDocumento(res, doc);
        } catch (error) {
            logger.error('Controller descargarDocumentoEquipo error:', error);
            res.status(500).json({ success: false, message: 'Error al descargar el documento' });
        }
    },

    descargarDocumentoHistorial: async (req, res) => {
        try {
            const doc = await equipoService.getDocumentoHistorial(req.params.idHistorial);
            if (!doc) return res.status(404).json({ success: false, message: 'Esta versión no tiene documento adjunto' });
            return enviarDocumento(res, doc);
        } catch (error) {
            logger.error('Controller descargarDocumentoHistorial error:', error);
            res.status(500).json({ success: false, message: 'Error al descargar el documento' });
        }
    }
};

export default equipoController;
