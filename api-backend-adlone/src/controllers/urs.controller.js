import ursService from '../services/urs.service.js';
import logger from '../utils/logger.js';
import fs from 'fs';
import path from 'path';
import { getConnection } from '../config/database.js';
import sql from 'mssql';
import { alcanceDe, exigirEquipoEnAlcance } from '../utils/alcanceEquipos.js';
import prestamoEquipoService, { esSolicitudPrestamo } from '../services/prestamoEquipo.service.js';

// Returns true if user can act on a request:
// - Creator of the request
// - Has GESTION permission for the request type (explicit or via role)
// - Is the current derivation target
// RB-08: bypass de super-admin AI_MA_ADMIN_ACCESO eliminado (ese permiso ya no existe en BD).
async function canActOnRequest(idSolicitud, reqUser) {
    try {
        const pool = await getConnection();
        const res = await pool.request()
            .input('id', sql.Numeric(10, 0), idSolicitud)
            .input('userId', sql.Numeric(10, 0), reqUser.id)
            .query(`
                SELECT 1 as ok FROM mae_solicitud WHERE id_solicitud = @id AND id_solicitante = @userId

                UNION

                -- GESTION permission via rel_solicitud_tipo_permiso (explicit user or via role)
                SELECT 1 FROM mae_solicitud s
                JOIN rel_solicitud_tipo_permiso p ON p.id_tipo = s.id_tipo AND p.tipo_acceso = 'GESTION'
                LEFT JOIN rel_usuario_rol ur ON (p.id_rol = ur.id_rol AND ur.id_usuario = @userId)
                WHERE s.id_solicitud = @id
                AND (p.id_usuario = @userId OR ur.id_rol IS NOT NULL)

                UNION

                -- Current derivation target (user or via role)
                SELECT 1 FROM mae_solicitud_derivacion d
                LEFT JOIN rel_usuario_rol ur_d ON (d.id_rol_destino = ur_d.id_rol AND ur_d.id_usuario = @userId)
                WHERE d.id_solicitud = @id
                AND (d.usuario_destino = @userId OR ur_d.id_rol IS NOT NULL)
                AND d.fecha = (SELECT MAX(fecha) FROM mae_solicitud_derivacion WHERE id_solicitud = @id)
            `);
        return res.recordset.length > 0;
    } catch { return false; }
}

// ¿Puede ver (abrir) la solicitud? Las mismas reglas de la bandeja más quien ya participó en ella. Un área que solo es
// «destino posible de derivación» (ej. Gestión de Calidad en «Consulta sobre Equipo») no la ve hasta que se la derivan;
// si después se deriva a otra área, quien ya participó la sigue viendo (en solo lectura).
async function canViewRequest(idSolicitud, reqUser) {
    if (await canActOnRequest(idSolicitud, reqUser)) return true;
    try {
        const pool = await getConnection();
        const res = await pool.request()
            .input('id', sql.Numeric(10, 0), idSolicitud)
            .input('userId', sql.Numeric(10, 0), reqUser.id)
            .query(`
                -- Permiso VISTA del tipo (explícito o por rol)
                SELECT 1 AS ok FROM mae_solicitud s
                JOIN rel_solicitud_tipo_permiso p ON p.id_tipo = s.id_tipo AND p.tipo_acceso = 'VISTA'
                LEFT JOIN rel_usuario_rol ur ON (p.id_rol = ur.id_rol AND ur.id_usuario = @userId)
                WHERE s.id_solicitud = @id AND (p.id_usuario = @userId OR ur.id_rol IS NOT NULL)
                UNION
                -- Alguna vez se le derivó (a la persona o a su rol), o la derivó
                SELECT 1 FROM mae_solicitud_derivacion d
                LEFT JOIN rel_usuario_rol ur_d ON (d.id_rol_destino = ur_d.id_rol AND ur_d.id_usuario = @userId)
                WHERE d.id_solicitud = @id AND (d.usuario_destino = @userId OR d.usuario_origen = @userId OR ur_d.id_rol IS NOT NULL)
                UNION
                -- Escribió en su chat o cambió su estado
                SELECT 1 FROM mae_solicitud_comentario c WHERE c.id_solicitud = @id AND c.id_usuario = @userId
                UNION
                SELECT 1 FROM mae_solicitud_historial h WHERE h.id_solicitud = @id AND h.id_usuario = @userId
            `);
        return res.recordset.length > 0;
    } catch { return false; }
}

const NO_PARTICIPA = 'Esta solicitud no está asignada a su área. La podrá ver cuando se la deriven.';

class UrsController {
    async getTypes(req, res) {
        try {
            const { all } = req.query;
            const userId = all === 'true' ? null : req.user.id;
            const isAdmin = false; // RB-08: AI_MA_ADMIN_ACCESO eliminado
            const types = await ursService.getTypes(all !== 'true', userId, isAdmin);
            res.json(types);
        } catch (error) {
            res.status(500).json({ error: 'Error al obtener tipos de solicitud' });
        }
    }

    async createUpdateType(req, res) {
        try {
            const { id } = req.params;
            const data = req.body;
            const result = await ursService.createUpdateType(id || null, data);
            res.json(result);
        } catch (error) {
            logger.error('Error in UrsController.createUpdateType:', error);
            res.status(500).json({ error: 'Error al guardar el tipo de solicitud' });
        }
    }

    async toggleTypeStatus(req, res) {
        try {
            const { id } = req.params;
            const { estado } = req.body;
            await ursService.toggleTypeStatus(id, estado);
            res.json({ success: true });
        } catch (error) {
            res.status(500).json({ error: 'Error al cambiar estado del tipo' });
        }
    }

    async createRequest(req, res) {
        try {
            // Support both direct JSON or FormData (which might use datos_json or strings)
            let { id_tipo, datos, datos_json, prioridad, area_actual, observaciones } = req.body;
            const id_solicitante = req.user.id;

            // Fallback for field name mismatch
            const finalDatos = datos || datos_json;

            if (!id_tipo || !finalDatos) {
                return res.status(400).json({ error: 'ID de tipo y datos son requeridos' });
            }

            // If it's a string (from FormData), parse it
            let parsedDatos = finalDatos;
            if (typeof finalDatos === 'string') {
                try {
                    parsedDatos = JSON.parse(finalDatos);
                } catch (e) {
                    return res.status(400).json({ error: 'Formato de datos inválido (JSON mal formado)' });
                }
            }

            // Quien solo ve sus equipos (alcance, utils/alcanceEquipos.js): solo los tipos que tiene habilitados para
            // enviar, y solo sobre sus equipos.
            const alcance = await alcanceDe(id_solicitante);
            if (alcance) {
                const tipos = await ursService.getTypes(true, id_solicitante, false);
                if (!tipos.some((t) => Number(t.id_tipo) === Number(id_tipo))) {
                    return res.status(403).json({ error: 'No tiene habilitado enviar este tipo de solicitud' });
                }
                const idEquipo = parsedDatos?.id_equipo || parsedDatos?.idEquipo || null;
                if (idEquipo) {
                    try {
                        await exigirEquipoEnAlcance(id_solicitante, idEquipo);
                    } catch (e) {
                        return res.status(e.statusCode || 403).json({ error: e.message });
                    }
                }
            }

            // Préstamo temporal de equipo: se revisa antes de crearla (equipo prestable, días dentro del máximo, sedes conocidas).
            if (esSolicitudPrestamo(parsedDatos)) {
                try {
                    await prestamoEquipoService.validarSolicitud(parsedDatos);
                } catch (e) {
                    if (e.statusCode) return res.status(e.statusCode).json({ error: e.message });
                    throw e;
                }
            }

            const solicitud = await ursService.createRequest(id_tipo, id_solicitante, parsedDatos, prioridad, area_actual, observaciones, req.files);
            res.status(201).json(solicitud);
        } catch (error) {
            logger.error('Error en UrsController.createRequest:', error);
            res.status(500).json({ error: 'Error al crear la solicitud' });
        }
    }

    async getRequests(req, res) {
        try {
            const { estado, area_actual, mías } = req.query;
            const filtros = { estado, area_actual };
            
            if (mías === 'true') {
                filtros.id_solicitante = req.user.id;
            }

            const isAdmin = false; // RB-08: AI_MA_ADMIN_ACCESO eliminado
            const solicitudes = await ursService.getRequests(filtros, req.user.id, isAdmin);
            res.json(solicitudes);
        } catch (error) {
            res.status(500).json({ error: 'Error al obtener solicitudes' });
        }
    }

    async getRequestById(req, res) {
        try {
            const { id } = req.params;
            if (!(await canViewRequest(id, req.user))) return res.status(403).json({ error: NO_PARTICIPA, message: NO_PARTICIPA });
            const solicitud = await ursService.getRequestById(id, req.user.id);
            if (!solicitud) return res.status(404).json({ error: 'Solicitud no encontrada' });
            res.json(solicitud);
        } catch (error) {
            res.status(500).json({ error: 'Error al obtener detalle de solicitud' });
        }
    }

    async updateStatus(req, res) {
        try {
            const { id } = req.params;
            const estado = req.body.status || req.body.estado;
            const observaciones = req.body.comment || req.body.observaciones || '';
            const idUsuario = req.user.id;
            const isAdmin = false; // RB-08: AI_MA_ADMIN_ACCESO eliminado

            // CANCELADA: only the creator or admin can cancel, and only from PENDIENTE
            if (estado === 'CANCELADA') {
                const pool = await getConnection();
                const check = await pool.request()
                    .input('id', sql.Numeric(10, 0), id)
                    .input('userId', sql.Numeric(10, 0), idUsuario)
                    .query(`SELECT estado, id_solicitante FROM mae_solicitud WHERE id_solicitud = @id`);

                if (!check.recordset.length) return res.status(404).json({ error: 'Solicitud no encontrada' });
                const { estado: estadoActual, id_solicitante } = check.recordset[0];

                if (!isAdmin && Number(id_solicitante) !== Number(idUsuario)) {
                    return res.status(403).json({ error: 'Solo el solicitante puede cancelar su propia solicitud' });
                }
                if (estadoActual !== 'PENDIENTE') {
                    return res.status(400).json({ error: 'Solo se puede cancelar una solicitud en estado PENDIENTE' });
                }
            } else {
                if (!await canActOnRequest(id, req.user)) {
                    return res.status(403).json({ error: 'No autorizado para modificar esta solicitud' });
                }
            }

            // «Realizada» solo si el cambio sobre el equipo ya se aplicó (el botón Aplicar de Gestión de Equipos cierra la solicitud solo).
            if (estado === 'REALIZADA') {
                const { default: solicitudEquipoService } = await import('../services/solicitudEquipo.service.js');
                const v = await solicitudEquipoService.verificar(id);
                if (v.aplica && !v.aplicada) {
                    return res.status(409).json({
                        error: 'Esta solicitud cambia un equipo y el cambio todavía no está aplicado. Aplícalo en Gestión de Equipos (botón Actualizar) antes de marcarla como realizada.',
                        pendientes: v.pendientes,
                    });
                }
            }

            // Préstamo temporal: al aprobarlo Gestión de Calidad empieza el préstamo (el equipo pasa a quien lo recibe). Si no
            // se puede (ej. el equipo ya está prestado), la solicitud no cambia de estado y se explica por qué.
            if (estado === 'ACEPTADA') {
                const pool = await getConnection();
                const fila = (await pool.request().input('id', sql.Numeric(10, 0), id).query('SELECT datos_json FROM mae_solicitud WHERE id_solicitud = @id')).recordset[0];
                let datosSol = {};
                try { datosSol = JSON.parse(fila?.datos_json || '{}'); } catch { datosSol = {}; }
                if (esSolicitudPrestamo(datosSol)) {
                    try {
                        await prestamoEquipoService.iniciarDesdeSolicitud(id, req.user, observaciones);
                    } catch (e) {
                        if (e.statusCode) return res.status(e.statusCode).json({ error: e.message });
                        throw e;
                    }
                }
            }

            const solicitud = await ursService.updateStatus(id, estado, idUsuario, observaciones);
            res.json(solicitud);
        } catch (error) {
            logger.error('Error en UrsController.updateStatus:', error);
            res.status(500).json({ error: 'Error al actualizar estado' });
        }
    }

    async addComment(req, res) {
        try {
            const { id } = req.params;
            // Escriben en el chat solo quien la creó, quien la gestiona o a quien está derivada (no quien solo puede verla).
            if (!await canActOnRequest(id, req.user)) {
                return res.status(403).json({ error: 'No participa en esta solicitud: no puede escribir en su chat' });
            }
            const { mensaje: rawMensaje, es_privado } = req.body;
            const idUsuario = req.user.id;
            const files = req.files || [];
            const mensaje = rawMensaje || (files.length > 0 ? 'Archivo adjunto' : '');

            if (!mensaje && files.length === 0) {
                return res.status(400).json({ error: 'El mensaje no puede estar vacío' });
            }

            const comentario = await ursService.addComment(id, idUsuario, mensaje, es_privado, files);
            res.json(comentario);
        } catch (error) {
            res.status(500).json({ error: 'Error al agregar comentario' });
        }
    }

    async derive(req, res) {
        try {
            const { id } = req.params;
            if (!await canActOnRequest(id, req.user)) {
                return res.status(403).json({ error: 'No autorizado para derivar esta solicitud' });
            }
            const areaDestino = req.body.area || req.body.area_destino || 'DERIVACION';
            const usuarioDestino = req.body.userId || req.body.id_usuario_destino;
            const finalRolId = req.body.roleId || req.body.id_rol_destino;
            const motivo = req.body.comment || req.body.motivo || '';
            const idUsuarioOrigen = req.user.id;

            const solicitud = await ursService.derive(id, idUsuarioOrigen, areaDestino, usuarioDestino, motivo, finalRolId);
            res.json(solicitud);
        } catch (error) {
            logger.error('Error al derivar solicitud:', error);
            res.status(500).json({ error: 'Error al derivar solicitud' });
        }
    }

    // --- Granular Permissions (Phase 10) ---

    async getPermissions(req, res) {
        try {
            const { id } = req.params;
            const data = await ursService.getPermissions(id);
            res.json(data);
        } catch (error) {
            res.status(500).json({ error: 'Error al obtener permisos' });
        }
    }

    async addPermission(req, res) {
        try {
            const { id } = req.params;
            const result = await ursService.addPermission(id, req.body);
            res.json(result);
        } catch (error) {
            res.status(500).json({ error: 'Error al agregar permiso' });
        }
    }

    async removePermission(req, res) {
        try {
            const { idRelacion } = req.params;
            await ursService.removePermission(idRelacion);
            res.json({ success: true });
        } catch (error) {
            res.status(500).json({ error: 'Error al eliminar permiso' });
        }
    }

    async getDerivationTargets(req, res) {
        try {
            const { id } = req.params;
            const data = await ursService.getDerivationTargets(id);
            res.json(data);
        } catch (error) {
            res.status(500).json({ error: 'Error al obtener destinos de derivación' });
        }
    }

    async getNotificationConfig(req, res) {
        try {
            const { id } = req.params;
            const data = await ursService.getNotificationConfig(id);
            res.json(data);
        } catch (error) {
            res.status(500).json({ error: 'Error al obtener configuración de notificaciones' });
        }
    }

    async saveNotificationConfig(req, res) {
        try {
            const { id } = req.params;
            const result = await ursService.saveNotificationConfig(id, req.body);
            res.json(result);
        } catch (error) {
            res.status(500).json({ error: 'Error al guardar configuración de notificaciones' });
        }
    }
    async downloadAttachment(req, res) {
        try {
            const { idAdjunto } = req.params;
            const adjunto = await ursService.getAttachmentById(idAdjunto);

            if (!adjunto) {
                return res.status(404).json({ error: 'Archivo no encontrado' });
            }
            if (adjunto.id_solicitud && req.user && !(await canViewRequest(adjunto.id_solicitud, req.user))) {
                return res.status(403).json({ error: NO_PARTICIPA });
            }

            const baseDir = path.resolve(process.env.UPLOAD_PATH || 'uploads');
            const ruta = String(adjunto.ruta_archivo || '');
            // Las solicitudes creadas en ADL One guardan una ruta relativa a UPLOAD_PATH; las que llegan desde la app
            // móvil ADL Sampling guardan la ruta absoluta de su carpeta de fotos (RUTA_FOTOS\URS_ADJUNTOS\…).
            // Strip leading 'uploads/' from legacy records to avoid path doubling
            const filePath = path.isAbsolute(ruta) ? path.resolve(ruta) : path.resolve(baseDir, ruta.replace(/^uploads[\\/]/, ''));

            // Solo se entregan archivos dentro de las carpetas permitidas (sin «..» ni rutas a otras partes del disco).
            const permitidas = [baseDir, process.env.RUTA_FOTOS ? path.resolve(process.env.RUTA_FOTOS) : null].filter(Boolean);
            const comparable = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
            const dentro = permitidas.some((b) => comparable(filePath).startsWith(comparable(b) + path.sep));
            if (!dentro) {
                logger.warn(`Adjunto ${idAdjunto} fuera de las carpetas permitidas: ${filePath}`);
                return res.status(403).json({ error: 'Acceso denegado' });
            }

            if (!fs.existsSync(filePath)) {
                logger.error(`File physically missing: ${filePath}`);
                return res.status(404).json({ error: 'El archivo físico no existe en el servidor' });
            }

            res.download(filePath, adjunto.nombre_archivo);
        } catch (error) {
            logger.error('Error in downloadAttachment:', error);
            res.status(500).json({ error: 'Error al procesar la descarga' });
        }
    }

    async getUnreadCount(req, res) {
        try {
            const isAdmin = false; // RB-08: AI_MA_ADMIN_ACCESO eliminado
            const count = await ursService.getUnreadCount(req.user.id, isAdmin);
            res.json({ success: true, data: { count } });
        } catch (error) {
            logger.error('Error in getUnreadCount:', error);
            res.status(500).json({ success: false, message: 'Error al obtener contador' });
        }
    }
}

export default new UrsController();
