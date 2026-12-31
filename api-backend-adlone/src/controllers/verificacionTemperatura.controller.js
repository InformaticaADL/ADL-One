import logger from '../utils/logger.js';
import service from '../services/verificacionTemperatura.service.js';
import { generarResumenPeriodoExcel } from '../services/verificacionTemperatura-excel.service.js';
import { successResponse, errorResponse } from '../utils/response.js';
import { urlPublica } from '../services/firmaRemota.service.js';
import { puedeConRespaldo } from '../middlewares/permisoConRespaldo.js';
import { getConnection } from '../config/database.js';
import { PERMISOS_GC, puedeGc } from '../utils/permisosCalidad.js';

const idUsuario = (req) => req.user?.id_usuario || req.user?.id || null;
// Alcance de equipos del usuario (middlewares/alcanceEquipos.js); null = sin restricción.
// Lleva también quién es (para ver solo sus propias fichas).
const alc = (req) => (req.alcanceEquipos ? { ...req.alcanceEquipos, idUsuario: idUsuario(req) } : null);
// Mismos códigos que en las rutas (se repiten acá para no importar el router).
const PERMISO_BASE = 'GC_VERIF_TEMP';
const PERMISO_FIRMAR = 'GC_VERIF_TEMP_FIRMAR';
const PERMISO_PATRON = 'GC_VERIF_TEMP_PATRON';

// Envuelve cada acción: los errores con statusCode son de validación y su
// mensaje se muestra tal cual; el resto se registra y responde genérico.
const accion = (nombre, fn, mensajeOk) => async (req, res) => {
    try {
        const data = await fn(req);
        return successResponse(res, data, mensajeOk);
    } catch (error) {
        if (error.statusCode) return errorResponse(res, error.message, error.statusCode);
        logger.error(`VerificacionTemperatura ${nombre} error:`, error);
        return errorResponse(res, 'Error al procesar la verificación de temperatura', 500);
    }
};

export const verificacionTemperaturaController = {
    listar: accion('listar', (req) => service.listar({ ...req.query, _alcance: alc(req) })),
    // Qué puede hacer el usuario en la sección (la pantalla oculta lo que no).
    acciones: accion('acciones', async (req) => ({
        firmar: await puedeConRespaldo(req.user, PERMISO_FIRMAR, PERMISO_BASE),
        patron: await puedeConRespaldo(req.user, PERMISO_PATRON, PERMISO_BASE),
        // V°B° de Gestión de Calidad (dar o rechazar una ficha firmada por el muestreador).
        vobo: await puedeGc(await getConnection(), idUsuario(req), PERMISOS_GC.VOBO_TEMP),
    })),
    periodos: accion('periodos', (req) => service.periodos(alc(req))),
    elegibles: accion('elegibles', (req) => service.elegibles({ ...req.query, _alcance: alc(req) })),
    habilitarVerifTemp: accion('habilitarVerifTemp', (req) => service.habilitarVerifTemp(req.params.id, idUsuario(req), alc(req)), 'Equipo habilitado para verificación de temperatura'),
    patrones: accion('patrones', () => service.patrones()),
    resumen: accion('resumen', (req) => service.resumen({ ...req.query, _alcance: alc(req) })),
    erroresPatron: accion('erroresPatron', () => service.erroresPatron()),
    guardarErroresPatron: accion('guardarErroresPatron', (req) => service.guardarErroresPatron(idUsuario(req), req.body), 'Errores de patrón guardados'),
    actualizarErrorPatron: accion('actualizarErrorPatron', (req) => service.actualizarErrorPatron(req.params.idError, idUsuario(req), req.body), 'Registro actualizado'),
    eliminarAnioErroresPatron: accion('eliminarAnioErroresPatron', (req) => service.eliminarAnioErroresPatron(req.params.anio, idUsuario(req)), 'Año eliminado'),
    muestreadores: accion('muestreadores', () => service.muestreadores()),
    obtener: accion('obtener', (req) => service.obtener(req.params.id)),
    crear: accion('crear', (req) => service.crear(idUsuario(req), req.body, alc(req)), 'Ficha creada'),
    crearLote: accion('crearLote', (req) => service.crearLote(idUsuario(req), req.body, alc(req)), 'Fichas creadas'),
    // Los antecedentes del patrón solo se guardan con el permiso de patrón.
    actualizar: accion('actualizar', async (req) => service.actualizar(req.params.id, req.body, {
        puedePatron: await puedeConRespaldo(req.user, PERMISO_PATRON, PERMISO_BASE),
        alcance: alc(req),
    }), 'Ficha guardada'),
    enviarFirma: accion('enviarFirma', (req) => service.enviarFirma(req.params.id, idUsuario(req)), 'Ficha enviada a firma'),
    volverBorrador: accion('volverBorrador', (req) => service.volverBorrador(req.params.id, idUsuario(req)), 'Ficha devuelta a borrador'),
    firmar: accion('firmar', (req) => service.firmar(req.params.id, idUsuario(req), req.body, alc(req)), 'Ficha firmada y registrada en el equipo'),
    firmarResponsable: accion('firmarResponsable', (req) => service.firmarResponsable(req.params.id, req.user, req.body), 'Verificación realizada y registrada en el equipo (pendiente validación técnica)'),
    validarTecnica: accion('validarTecnica', (req) => service.validarTecnica(req.params.id, req.user), 'Verificación validada por el Área Técnica'),
    darVobo: accion('darVobo', (req) => service.darVobo(req.params.id, req.user), 'V°B° registrado: la ficha quedó en el equipo'),
    rechazarVobo: accion('rechazarVobo', (req) => service.rechazarVobo(req.params.id, req.body?.motivo, req.user), 'Ficha rechazada: se creó una nueva en borrador'),
    anular: accion('anular', (req) => service.anular(req.params.id, req.body?.motivo, idUsuario(req)), 'Ficha anulada'),
    eliminar: accion('eliminar', (req) => service.eliminar(req.params.id, idUsuario(req)), 'Ficha eliminada'),
    eliminarDefinitivo: accion('eliminarDefinitivo', (req) => service.eliminarDefinitivo(req.params.id, req.user), 'Ficha eliminada'),
    firmaRegistrada: accion('firmaRegistrada', (req) => service.firmaRegistrada(req.params.idMuestreador, { idUsuario: idUsuario(req), alcance: alc(req) })),
    iniciarFirmaRemota: accion('iniciarFirmaRemota', (req) => service.iniciarFirmaRemota(req.params.id, alc(req)?.muestreador ? { ...(req.body || {}), id_muestreador: alc(req).muestreador } : (req.body || {}),(token) => urlPublica(req, token), idUsuario(req))),
    estadoFirmaRemota: accion('estadoFirmaRemota', (req) => service.estadoFirmaRemota(req.params.id, req.params.token)),

    // Exporta a Excel las verificaciones del periodo (campaña) elegido, con su estado y todo lo correspondiente.
    exportarPeriodo: async (req, res) => {
        try {
            const periodo = String(req.query.periodo || '').trim();
            if (!/^\d{4}-\d{2}$/.test(periodo)) return errorResponse(res, 'Indique el periodo (AAAA-MM) a exportar', 400);
            const { buffer, nombre } = await generarResumenPeriodoExcel(periodo, alc(req));
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(nombre)}"`);
            res.setHeader('Cache-Control', 'no-store');
            return res.send(Buffer.from(buffer));
        } catch (error) {
            if (error.statusCode) return errorResponse(res, error.message, error.statusCode);
            logger.error('VerificacionTemperatura exportarPeriodo error:', error);
            return errorResponse(res, 'Error al exportar las verificaciones del periodo', 500);
        }
    },

    pdf: async (req, res) => {
        try {
            const { buffer, nombre } = await service.pdf(req.params.id);
            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Content-Disposition', `inline; filename="${nombre}"`);
            return res.send(buffer);
        } catch (error) {
            if (error.statusCode) return errorResponse(res, error.message, error.statusCode);
            logger.error('VerificacionTemperatura pdf error:', error);
            return errorResponse(res, 'Error al generar el PDF', 500);
        }
    },
};
