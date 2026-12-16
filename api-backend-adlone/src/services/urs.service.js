import { getConnection } from '../config/database.js';
import sql from 'mssql';
import logger from '../utils/logger.js';
import fs from 'fs';
import path from 'path';
import { equipoService } from './equipo.service.js';
import { muestreosAAnular } from '../utils/anulacionSolicitada.js';
import { idsDeAnulacion, resumenDeAnulacion } from '../utils/detalleAnulacion.js';
import { idMuestreadorDeApp, nombreComoMuestreador, nombreSolicitanteSql } from '../utils/solicitanteApp.js';
import { avisarEnLaApp } from './fichaFirmaRecibe.js';

// Área a la que entran primero las solicitudes de los Muestreadores de Sede.
const AREA_TECNICA = 'TECNICA';
// Rol cuyos usuarios enrutan por Área Técnica (hoy: los muestreadores de sede).
const ROL_MUESTREADOR_SEDE = 28;
// Rol del Área Técnica, destino de la derivación automática.
const ROL_AREA_TECNICA = 3;

class UrsService {
    /**
     * ¿El usuario que envía la solicitud es un Muestreador de Sede (rol 28)?
     * Se usa para enrutar sus solicitudes primero al Área Técnica.
     */
    async _esMuestreadorSede(idSolicitante, transaction = null) {
        const id = Number(idSolicitante);
        if (!Number.isInteger(id) || id <= 0) return false;
        try {
            const req = transaction ? new sql.Request(transaction) : (await getConnection()).request();
            const r = await req
                .input('u', sql.Numeric(10, 0), id)
                .input('rol', sql.Numeric(10, 0), ROL_MUESTREADOR_SEDE)
                .query('SELECT TOP 1 1 AS ok FROM rel_usuario_rol WHERE id_usuario = @u AND id_rol = @rol');
            return r.recordset.length > 0;
        } catch (e) {
            logger.error('URS: error verificando rol Muestreador de Sede:', e);
            return false;
        }
    }

    /**
     * Obtiene los tipos de solicitud configurados
     */
    async getTypes(soloActivos = true, userId = null, isAdmin = false) {
        try {
            const pool = await getConnection();
            
            let query = `
                SELECT DISTINCT t.id_tipo, t.nombre, t.area_destino, 
                       t.cod_permiso_crear as permiso_acceso, 
                       t.cod_permiso_resolver as permiso_resolucion, 
                       t.estado, t.formulario_config, t.modulo_destino 
                FROM mae_solicitud_tipo t
            `;
 
            if (userId) {
                // Filter by granular 'ENVIO' permissions (Universal Permissions Phase 22)
                query += `
                    LEFT JOIN rel_solicitud_tipo_permiso p ON t.id_tipo = p.id_tipo AND p.tipo_acceso = 'ENVIO'
                    LEFT JOIN rel_usuario_rol ur ON (p.id_rol = ur.id_rol AND ur.id_usuario = @userId)
                    WHERE (t.estado = 1 OR @soloActivos = 0)
                    AND (
                        -- Admin bypass
                        @isAdmin = 1
                        -- OR the user is explicitly assigned
                        OR p.id_usuario = @userId
                        -- OR one of the user's roles is assigned
                        OR ur.id_rol IS NOT NULL
                    )
                `;
            } else {
                if (soloActivos) query += ' WHERE estado = 1';
            }
            
            const request = pool.request();
            if (userId) request.input('userId', sql.Numeric(10, 0), userId);
            request.input('soloActivos', sql.Bit, soloActivos);
            request.input('isAdmin', sql.Bit, isAdmin ? 1 : 0);

            const result = await request.query(query);
            return result.recordset;
        } catch (error) {
            logger.error('Error in UrsService.getTypes:', error);
            throw error;
        }
    }

    /**
     * Crea o actualiza un tipo de solicitud (Admin)
     */
    async createUpdateType(idType, data) {
        try {
            const pool = await getConnection();
            const request = pool.request()
                .input('nombre', sql.VarChar(100), data.nombre)
                .input('area', sql.VarChar(50), data.area_destino)
                .input('permiso', sql.VarChar(50), data.permiso_acceso || null)
                .input('resolucion', sql.VarChar(50), data.permiso_resolucion || null)
                .input('formulario', sql.NVarChar(sql.MAX), data.formulario_config ? JSON.stringify(data.formulario_config) : null)
                .input('modulo', sql.VarChar(50), data.modulo_destino || null)
                .input('estado', sql.Bit, data.estado ?? 1);

            if (idType) {
                // Update
                await request
                    .input('id', sql.Numeric(10, 0), idType)
                    .query(`
                        UPDATE mae_solicitud_tipo 
                        SET nombre = @nombre, 
                            area_destino = @area, 
                            cod_permiso_crear = @permiso,
                            cod_permiso_resolver = @resolucion,
                            formulario_config = @formulario,
                            modulo_destino = @modulo,
                            estado = @estado,
                            fecha_actualizacion = SYSUTCDATETIME()
                        WHERE id_tipo = @id
                    `);
                return { id_tipo: idType, ...data };
            } else {
                // Create
                const result = await request.query(`
                    INSERT INTO mae_solicitud_tipo (nombre, area_destino, cod_permiso_crear, cod_permiso_resolver, formulario_config, modulo_destino, estado)
                    OUTPUT INSERTED.id_tipo
                    VALUES (@nombre, @area, @permiso, @resolucion, @formulario, @modulo, @estado)
                `);
                return { id_tipo: result.recordset[0].id_tipo, ...data };
            }
        } catch (error) {
            logger.error('Error in UrsService.createUpdateType:', error);
            throw error;
        }
    }

    /**
     * Alterna el estado de un tipo de solicitud
     */
    async toggleTypeStatus(idType, estado) {
        try {
            const pool = await getConnection();
            await pool.request()
                .input('id', sql.Numeric(10, 0), idType)
                .input('estado', sql.Bit, estado)
                .query('UPDATE mae_solicitud_tipo SET estado = @estado WHERE id_tipo = @id');
            return { success: true };
        } catch (error) {
            logger.error('Error in UrsService.toggleTypeStatus:', error);
            throw error;
        }
    }

    // --- Granular Permissions (Phase 22: Migration to rel_solicitud_tipo_permiso) ---

    async getPermissions(idTipo) {
        try {
            const pool = await getConnection();
            const result = await pool.request()
                .input('id', sql.Numeric(10, 0), idTipo)
                .query(`
                    SELECT p.*, r.nombre_rol, u.nombre_usuario, u.usuario as nombre_real
                    FROM rel_solicitud_tipo_permiso p
                    LEFT JOIN mae_rol r ON p.id_rol = r.id_rol
                    LEFT JOIN mae_usuario u ON p.id_usuario = u.id_usuario
                    WHERE p.id_tipo = @id
                `);
            return result.recordset;
        } catch (error) {
            logger.error('Error in UrsService.getPermissions:', error);
            throw error;
        }
    }

    async addPermission(idTipo, data) {
        try {
            const pool = await getConnection();
            // Data mapping for compatibility with frontend that might send idRol/idUsuario
            const idRol = data.id_rol || data.idRol || null;
            const idUsr = data.id_usuario || data.idUsuario || null;
            const tipoAcceso = data.tipo_acceso || data.accion || 'ENVIO';

            const result = await pool.request()
                .input('idTipo', sql.Numeric(10, 0), idTipo)
                .input('idRol', sql.Numeric(10, 0), idRol)
                .input('idUsr', sql.Numeric(10, 0), idUsr)
                .input('tipo', sql.VarChar(20), tipoAcceso)
                .query(`
                    INSERT INTO rel_solicitud_tipo_permiso (id_tipo, id_rol, id_usuario, tipo_acceso)
                    OUTPUT INSERTED.id_permiso_sol
                    VALUES (@idTipo, @idRol, @idUsr, @tipo)
                `);
            return { id_permiso_sol: result.recordset[0].id_permiso_sol, ...data };
        } catch (error) {
            logger.error('Error in UrsService.addPermission:', error);
            throw error;
        }
    }

    async removePermission(idRelacion) {
        try {
            const pool = await getConnection();
            await pool.request()
                .input('id', sql.Numeric(10, 0), idRelacion)
                .query('DELETE FROM rel_solicitud_tipo_permiso WHERE id_permiso_sol = @id');
            return { success: true };
        } catch (error) {
            logger.error('Error in UrsService.removePermission:', error);
            throw error;
        }
    }

    async getDerivationTargets(idTipo) {
        try {
            const pool = await getConnection();
            // Phase 41: Get all configured targets (explicit users or whole roles) 
            // from the permissions table instead of trying to expand roles manually.
            const result = await pool.request()
                .input('id', sql.Numeric(10, 0), idTipo)
                .query(`
                    SELECT DISTINCT
                           p.id_rol, r.nombre_rol,
                           p.id_usuario, u.nombre_usuario, u.usuario as nombre_real
                    FROM rel_solicitud_tipo_permiso p
                    LEFT JOIN mae_rol r ON p.id_rol = r.id_rol
                    LEFT JOIN mae_usuario u ON p.id_usuario = u.id_usuario
                    WHERE p.id_tipo = @id AND p.tipo_acceso = 'DESTINO_DERIVACION'
                    AND (u.habilitado = 'S' OR u.id_usuario IS NULL)
                `);
            
            return result.recordset;
        } catch (error) {
            logger.error('Error in UrsService.getDerivationTargets:', error);
            throw error;
        }
    }

    // --- Notification Config (Phase 22) ---

    async getNotificationConfig(idTipo) {
        try {
            const pool = await getConnection();
            const result = await pool.request()
                .input('id', sql.Numeric(10, 0), idTipo)
                .query(`
                    SELECT * FROM rel_solicitud_tipo_notificacion WHERE id_tipo = @id
                `);
            return result.recordset;
        } catch (error) {
            logger.error('Error in UrsService.getNotificationConfig:', error);
            throw error;
        }
    }

    async saveNotificationConfig(idTipo, configs) {
        try {
            const pool = await getConnection();
            const transaction = new sql.Transaction(pool);
            await transaction.begin();

            try {
                // Remove existing
                await new sql.Request(transaction)
                    .input('id', sql.Numeric(10, 0), idTipo)
                    .query('DELETE FROM rel_solicitud_tipo_notificacion WHERE id_tipo = @id');

                // Insert new ones
                for (const cfg of configs) {
                    await new sql.Request(transaction)
                        .input('id', sql.Numeric(10, 0), idTipo)
                        .input('accion', sql.VarChar(50), cfg.accion)
                        .input('web', sql.Bit, cfg.notifica_web ? 1 : 0)
                        .input('email', sql.Bit, cfg.notifica_email ? 1 : 0)
                        .query(`
                            INSERT INTO rel_solicitud_tipo_notificacion (id_tipo, accion, notifica_web, notifica_email)
                            VALUES (@id, @accion, @web, @email)
                        `);
                }

                await transaction.commit();
                return { success: true };
            } catch (err) {
                await transaction.rollback();
                throw err;
            }
        } catch (error) {
            logger.error('Error in UrsService.saveNotificationConfig:', error);
            throw error;
        }
    }

    /**
     * Crea una nueva solicitud unificada
     */
    async createRequest(idTipo, idSolicitante, datos, prioridad = 'NORMAL', areaActual = null, observaciones = '', files = []) {
        logger.info('URS: createRequest called', { idTipo, idSolicitante, datos });
        const pool = await getConnection();
        const transaction = new sql.Transaction(pool);
        try {
            await transaction.begin();

            // --- ROBUST RESOLUTION LAYER (ID 466 Resiliency & Equipment Auto-fetch) ---
            
            // 1. Resolve Sampler Identity (Fixed for ID 466 Generic User)
            if (Number(idSolicitante) === 466) {
                const samplerId = datos.id_muestreador || datos.muestreador_id || datos.idMuestreador;
                if (samplerId) {
                    try {
                        const samplerRes = await pool.request()
                            .input('sid', sql.Int, Number(samplerId))
                            .query("SELECT nombre_muestreador, correo_electronico FROM mae_muestreador WHERE id_muestreador = @sid");
                        if (samplerRes.recordset.length > 0) {
                            const sampler = samplerRes.recordset[0];
                            datos.nombre_tecnico = sampler.nombre_muestreador;
                            datos.correo_tecnico = sampler.correo_electronico;
                            logger.info(`URS: Identified sampler ${sampler.nombre_muestreador} for generic request 466`);
                        }
                    } catch (idErr) {
                        logger.error('URS: Error resolving emergency sampler identity:', idErr);
                    }
                }
            }

            // 2. Resolve Equipment (Ensure brackets [CODE] are always present)
            const eqIdResolved = datos?.id_equipo || datos?.equipo_id || datos?.idEquipo || datos?.equipo;
            if (eqIdResolved) {
                const hasValidFullName = datos.nombre_equipo_full && datos.nombre_equipo_full.includes('[') && datos.nombre_equipo_full !== 'N/A';
                
                if (!hasValidFullName || !datos.codigo_equipo) {
                    try {
                        const eqRes = await pool.request()
                            .input('eqId', sql.Int, Number(eqIdResolved))
                            .query("SELECT nombre, codigo, LTRIM(RTRIM(nombre)) + ' [' + LTRIM(RTRIM(codigo)) + ']' as full_name FROM mae_equipo WHERE id_equipo = @eqId");
                        if (eqRes.recordset.length > 0) {
                            const eqData = eqRes.recordset[0];
                            datos.nombre_equipo_full = eqData.full_name;
                            datos.nombre_equipo = eqData.nombre;
                            datos.codigo_equipo = eqData.codigo;
                            logger.info(`URS: Resolved equipment ${eqData.full_name} for request`);
                        }
                    } catch (eqErr) {
                        logger.error('URS: Error auto-fetching equipment code:', eqErr);
                    }
                }
            }

            // Standardize Date Formatting (DD-MM-YYYY) for DB and Notifications
            const dateFields = ['fecha_suceso', 'fecha_extravio', 'fecha_ocurrencia', 'fecha_solicitud', 'fecha_anulacion', 'fecha_baja'];
            dateFields.forEach(field => {
                let val = datos[field];
                if (val && !String(val).match(/^\d{2}-\d{2}-\d{4}$/)) {
                    try {
                        let d = null;
                        if (typeof val === 'string' && val.includes('-')) {
                            // Split ISO date manually to avoid timezone shifts
                            const parts = val.split('T')[0].split('-');
                            if (parts.length === 3) {
                                if (parts[0].length === 4) d = { day: parts[2], month: parts[1], year: parts[0] };
                                else if (parts[2].length === 4) d = { day: parts[0], month: parts[1], year: parts[2] };
                            }
                        }
                        
                        if (!d) {
                            const dateObj = new Date(val);
                            if (!isNaN(dateObj.getTime())) {
                                d = {
                                    day: String(dateObj.getUTCDate()).padStart(2, '0'),
                                    month: String(dateObj.getUTCMonth() + 1).padStart(2, '0'),
                                    year: dateObj.getUTCFullYear()
                                };
                            }
                        }

                        if (d) {
                            datos[field] = `${String(d.day).padStart(2, '0')}-${String(d.month).padStart(2, '0')}-${d.year}`;
                        }
                    } catch (err) {
                        logger.error(`URS: Error formatting date for field ${field}:`, err);
                    }
                }
            });

            // Ensure we have a date for the suceso/report even if app didn't send it specifically
            if (!datos.fecha_suceso && !datos.fecha_extravio && !datos.fecha_ocurrencia) {
                const now = new Date();
                datos.fecha_suceso = `${String(now.getDate()).padStart(2, '0')}-${String(now.getMonth() + 1).padStart(2, '0')}-${now.getFullYear()}`;
            }

            // Aliasing for template placeholders
            if (datos.fecha_extravio && !datos.fecha_suceso) datos.fecha_suceso = datos.fecha_extravio;
            if (datos.fecha_suceso && !datos.fecha_extravio) datos.fecha_extravio = datos.fecha_suceso;
            if (datos.fecha_ocurrencia && !datos.fecha_suceso) datos.fecha_suceso = datos.fecha_ocurrencia;
            if (datos.nombre_equipo_full && !datos.equipo_nombre) datos.equipo_nombre = datos.nombre_equipo_full;
            if (datos.nombre_equipo_full && !datos.nombre_equipo) datos.nombre_equipo = datos.nombre_equipo_full;

            // El equipo se identifica por su CÓDIGO, no por el id (el id puede apuntar a otro equipo si el catálogo se recargó).
            // Si la solicitud solo trae el id, se guarda también el código que ese id tiene AHORA, en el momento de crearla.
            const idEquipoSol = Number(datos.id_equipo || datos.id_equipo_afectado || datos.id_equipo_original) || null;
            const traeCodigo = String(datos.codigo_equipo || '').trim() || /\[[^\]]+\]\s*$/.test(String(datos.nombre_equipo_full || datos.equipo_nombre || ''));
            if (idEquipoSol && !traeCodigo) {
                const eqRes = await new sql.Request(transaction)
                    .input('idEq', sql.Numeric(10, 0), idEquipoSol)
                    .query('SELECT LTRIM(RTRIM(codigo)) AS codigo FROM mae_equipo WHERE id_equipo = @idEq');
                if (eqRes.recordset[0]?.codigo) datos.codigo_equipo = eqRes.recordset[0].codigo;
            }
            // -----------------------------------------------------------------

            if (!areaActual) {
                const tipoRes = await new sql.Request(transaction)
                    .input('idTipo', sql.Numeric(10, 0), idTipo)
                    .query('SELECT area_destino FROM mae_solicitud_tipo WHERE id_tipo = @idTipo');
                if (tipoRes.recordset.length > 0) {
                    areaActual = tipoRes.recordset[0].area_destino;
                }
            }

            // Ruteo especial: toda solicitud enviada por un Muestreador de Sede (rol id 28)
            // entra PRIMERO al Área Técnica, sin importar el tipo. Desde ahí el Área Técnica
            // puede aprobarla/cerrarla, rechazarla o derivarla a Gestión de Calidad (o a donde
            // corresponda). Para el resto de los usuarios el ruteo no cambia.
            const esSede = await this._esMuestreadorSede(idSolicitante, transaction);
            if (esSede) {
                areaActual = AREA_TECNICA;
            }


            const result = await new sql.Request(transaction)
                .input('idTipo', sql.Numeric(10, 0), idTipo)
                .input('idSol', sql.Numeric(10, 0), idSolicitante)
                .input('prioridad', sql.VarChar(20), prioridad)
                .input('datos', sql.NVarChar(sql.MAX), JSON.stringify(datos))
                .input('areaD', sql.VarChar(50), areaActual)
                .input('obs', sql.NVarChar(sql.MAX), observaciones)
                .query(`
                    INSERT INTO mae_solicitud (id_tipo, id_solicitante, estado, area_actual, datos_json, fecha_creacion, observaciones, prioridad)
                    OUTPUT INSERTED.id_solicitud
                    VALUES (@idTipo, @idSol, 'PENDIENTE', @areaD, @datos, GETUTCDATE(), @obs, @prioridad)
                `);

            const idSolicitud = result.recordset[0].id_solicitud;

            // Para los Muestreadores de Sede: dejar la solicitud DERIVADA al Área Técnica
            // (rol id 3). Así el Área Técnica la ve en su bandeja y puede actuar sobre ella
            // (aprobar/cerrar, rechazar o derivar a Calidad), SIN darle permiso de gestión
            // global sobre el tipo — es decir, sin que vea las solicitudes de otros usuarios.
            if (esSede) {
                await new sql.Request(transaction)
                    .input('idSol', sql.Numeric(10, 0), idSolicitud)
                    .input('usrOr', sql.Numeric(10, 0), idSolicitante)
                    .input('areaOr', sql.VarChar(50), 'SOLICITANTE')
                    .input('rolDs', sql.Numeric(10, 0), ROL_AREA_TECNICA)
                    .input('areaDs', sql.VarChar(50), AREA_TECNICA)
                    .input('motivo', sql.NVarChar(sql.MAX), 'Ingreso automático: solicitud de muestreador de sede para revisión del Área Técnica.')
                    .query(`
                        INSERT INTO mae_solicitud_derivacion
                            (id_solicitud, usuario_origen, area_origen, usuario_destino, id_rol_destino, area_destino, motivo, fecha)
                        VALUES (@idSol, @usrOr, @areaOr, NULL, @rolDs, @areaDs, @motivo, GETUTCDATE())
                    `);
            }

            // Process Attachments (Phase 27) - Passing transaction
            if (files && files.length > 0) {
                await this.processAttachments(idSolicitud, null, files, transaction);
            }

            // Mobile Sub-type Specialization — must happen inside the transaction
            let currentIdTipo = Number(idTipo);
            if (currentIdTipo === 13) {
                const relTipo = (datos.relacion_tipo || '').toUpperCase();
                const hasEq = !!(datos.id_equipo || datos.idEquipo || datos.equipo);
                const hasFi = !!(datos.id_ficha || datos.num_ficha || datos.id_muestreo);

                let newId = 13;
                if (relTipo === 'EQUIPO' || (relTipo === '' && hasEq)) {
                    newId = 14;
                } else if (relTipo === 'SERVICIO' || relTipo === 'FICHA' || (relTipo === '' && hasFi)) {
                    newId = 15;
                }

                if (newId !== 13) {
                    currentIdTipo = newId;
                    logger.info(`URS: Specializing request #${idSolicitud} from 13 to ${currentIdTipo} (Rel: ${relTipo || 'DETECCIÓN POR ID'})`);
                    await new sql.Request(transaction)
                        .input('id', sql.Numeric(10, 0), idSolicitud)
                        .input('newId', sql.Int, currentIdTipo)
                        .query('UPDATE mae_solicitud SET id_tipo = @newId WHERE id_solicitud = @id');
                }
            }

            await transaction.commit();

            // Enhanced identity and equipment resolution (V9 Robustness)
            const idActualMuesRaw = Number(idSolicitante) === 466 || Number(idSolicitante) === 229
                ? (datos.id_muestreador || datos.id_tecnico || datos.idTecnico || idSolicitante)
                : idSolicitante;
            const idActualMues = isNaN(Number(idActualMuesRaw)) ? 0 : Number(idActualMuesRaw);

            const idEquipoRefRaw = datos.id_equipo || datos.idEquipo || datos.equipo;
            const idEquipoRefNum = isNaN(Number(idEquipoRefRaw)) ? 0 : Number(idEquipoRefRaw);
            const equipoNombreFallback = isNaN(Number(idEquipoRefRaw)) ? String(idEquipoRefRaw) : '';

            // After successful commit, get data for UNS and return
            const solicitudRes = await pool.request()
                .input('id', sql.Numeric(10, 0), idSolicitud)
                .input('idActualMues', sql.Int, idActualMues)
                .input('idEquipoRef', sql.Int, idEquipoRefNum)
                .input('idTipoFinal', sql.Int, currentIdTipo)
                .input('eqNombreFallback', sql.VarChar, equipoNombreFallback)
                .query(`
                    SELECT s.*, t.nombre as nombre_tipo, 
                           COALESCE(m_actual.nombre_muestreador, m.nombre_muestreador, u.usuario, u.nombre_usuario, 'Desconocido') as nombre_solicitante,
                           COALESCE(
                               e.nombre + ' [' + e.codigo + ']', 
                               (SELECT TOP 1 nombre + ' [' + codigo + ']' FROM mae_equipo WHERE nombre = @eqNombreFallback),
                               @eqNombreFallback, 
                               CAST(@idEquipoRef as VARCHAR)
                           ) as nombre_equipo_full,
                           COALESCE(e.codigo, (SELECT TOP 1 codigo FROM mae_equipo WHERE nombre = @eqNombreFallback)) as codigo_equipo_db,
                           CONVERT(VARCHAR(33), s.fecha_creacion, 126) + 'Z' as fecha_solicitud
                    FROM mae_solicitud s
                    JOIN mae_solicitud_tipo t ON t.id_tipo = @idTipoFinal
                    LEFT JOIN mae_muestreador m ON s.id_solicitante = m.id_muestreador
                    LEFT JOIN mae_usuario u ON s.id_solicitante = u.id_usuario
                    LEFT JOIN mae_muestreador m_actual ON @idActualMues = m_actual.id_muestreador
                    LEFT JOIN mae_equipo e ON (@idEquipoRef > 0 AND @idEquipoRef = e.id_equipo)
                    WHERE s.id_solicitud = @id
                `);

            const solicitud = solicitudRes.recordset[0];
            try { solicitud.datos_json = JSON.parse(solicitud.datos_json || '{}'); } catch { solicitud.datos_json = {}; }

            // Trigger UNS (Phase 13/32 moved to end of flow)
            try {
                logger.info(`URS: Disparando UNS para solicitud #${idSolicitud} (Tipo Orig: ${idTipo}, Final: ${currentIdTipo})`);
                const uns = await import('./uns.service.js');
                // Detalle extendido para placeholders específicos por tipo
                let eventOverride = 'SOLICITUD_NUEVA';
                const idTipoFinal = Number(currentIdTipo);
                const nombreTipoUpper = (solicitud.nombre_tipo || '').toUpperCase();

                if (nombreTipoUpper.includes('TRASPASO')) {
                    const traspasoDe = datos.traspaso_de || [];
                    const hasSede = traspasoDe.includes('UBICACION');
                    const hasMues = traspasoDe.includes('RESPONSABLE');
                    
                    if (hasSede && hasMues) eventOverride = 'SOL_TRASPASO_AMBOS_NUEVA';
                    else if (hasSede) eventOverride = 'SOL_TRASPASO_SEDE_NUEVA';
                    else eventOverride = 'SOL_TRASPASO_MUESTREADOR_NUEVA';
                    
                    // Extraer data actual a primer nivel para los correos comparativos
                    if (datos.info_actual) {
                        datos.sede_actual = datos.info_actual.ubicacion || 'No asignada';
                        datos.responsable_actual = datos.info_actual.responsable || 'No asignado';
                    }
                } else if (nombreTipoUpper.includes('BAJA')) {
                    eventOverride = 'SOL_EQUIPO_BAJA_NUEVA';
                } else if (nombreTipoUpper.includes('DESHABILITAR')) {
                    eventOverride = 'SOL_DESHABILITAR_MUESTREADOR_NUEVA';
                } else if (nombreTipoUpper.includes('ACTIVACI')) {
                    eventOverride = 'SOL_EQUIPO_ALTA_NUEVA';
                } else if (nombreTipoUpper.includes('NUEVO EQUIPO')) {
                    eventOverride = 'SOL_EQUIPO_NUEVO_EQUIPO_NUEVA';
                } else if (idTipoFinal === 10 || nombreTipoUpper.includes('REPORTE')) {
                    eventOverride = idTipoFinal === 10 ? 'AVISO_PROBLEMA_NUEVO' : 'SOL_EQUIPO_REPORTE_PROBLEMA_NUEVA';
                } else if (idTipoFinal === 11) {
                    eventOverride = 'AVISO_PERDIDO_NUEVO';
                } else if (idTipoFinal === 12) {
                    eventOverride = 'AVISO_CANCELACION_NUEVA';
                } else if (idTipoFinal === 13) {
                    eventOverride = 'AVISO_CONSULTA_NUEVA';
                } else if (idTipoFinal === 14) {
                    eventOverride = 'AVISO_CONSULTA_EQUIPO_NUEVA';
                } else if (idTipoFinal === 15) {
                    eventOverride = 'AVISO_CONSULTA_FICHA_NUEVA';
                }
                
                // Aliases for unified notification format
                const TITULO_CORREO = `Nueva Solicitud de ${solicitud.nombre_tipo}`;
                let USUARIO_NOMBRE = solicitud.nombre_solicitante || 'Técnico en Terreno (App)'; 
                if (USUARIO_NOMBRE === 'Desconocido' || !USUARIO_NOMBRE) USUARIO_NOMBRE = 'Técnico en Terreno (App)';
                
                // Prioritize business correlative for some types (V19.1)
                const CORRELATIVO = datos.correlativo || datos.num_ficha || datos.id_muestreo || String(idSolicitud);

                // Use the user's free-text observations (not motivo — that's already a dedicated template field)
                const finalObs = observaciones || datos.observaciones || datos.descripcion_problema || 'Sin observaciones';

                // Format code-values to human-readable labels for email display
                const MOTIVO_LABELS = {
                    'DANIO': 'Daño irreparable', 'DANO': 'Daño irreparable',
                    'OBSOLESCENCIA': 'Obsolescencia', 'PERDIDA': 'Pérdida', 'ROBO': 'Robo',
                    'VIDA_UTIL': 'Vida Útil', 'DETERIORO': 'Deterioro', 'REEMPLAZO': 'Reemplazo', 'OTRO': 'Otro',
                };
                const motivoLabel = MOTIVO_LABELS[(datos.motivo || '').toUpperCase()] || datos.motivo || '';

                const anulacion = idTipoFinal === 12 ? await this._detalleAnulacion(await getConnection(), datos) : null;

                logger.info(`URS: Triggering UNS event: ${eventOverride} for #${idSolicitud}`);
                await uns.default.trigger(eventOverride, {
                    ...datos, // Expandir todos los campos del formulario para placeholders directos
                    datos_json: { ...datos, motivo: motivoLabel }, // Requerido por la lógica de NotificationService especializada
                    id_solicitud: idSolicitud,
                    id_tipo: idTipo,
                    id_solicitante: idSolicitante,
                    id_usuario_accion: idSolicitante,
                    id_usuario_propietario: idSolicitante,
                    TITULO_CORREO: TITULO_CORREO,
                    TIPO_SOLICITUD: solicitud.nombre_tipo,
                    CORRELATIVO: CORRELATIVO,
                    usuario_accion: USUARIO_NOMBRE,
                    USUARIO: USUARIO_NOMBRE,
                    SOLICITANTE: USUARIO_NOMBRE,
                    nombre_solicitante: USUARIO_NOMBRE,
                    motivo: motivoLabel, // override raw code with human-readable label
                    ...(anulacion ? {
                        TITULO_CORREO: `${anulacion.titulo}: ${anulacion.empresa}, ${anulacion.centro}`,
                        CORRELATIVO: `Ficha ${anulacion.fichas.join(', ')}`,
                        EMPRESA: anulacion.empresa, CENTRO: anulacion.centro, PROGRAMA: anulacion.programa,
                        PUNTOS: anulacion.puntos.map((p) => p.punto).join(', '),
                    } : {}),
                    FECHA: new Date().toLocaleDateString('es-CL'),
                    HORA: new Date().toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hour12: false }),
                    equipo_nombre: solicitud.nombre_equipo_full || datos.nombre_equipo_full || datos.equipo_nombre || 'N/A',
                    codigo_equipo: datos.codigo_equipo || 'N/A',
                    fecha_suceso: datos.fecha_suceso || datos.fecha_extravio || 'N/A',
                    prioridad: prioridad,
                    area_destino: areaActual,
                    nombre_tipo: solicitud.nombre_tipo,
                    FECHA_SOLICITUD: new Date().toLocaleString('es-CL', { day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).replace(',', ' a las'),
                    OBSERVACION: finalObs,
                    observaciones: finalObs,
                    etiqueta_observacion: nombreTipoUpper.includes('BAJA') ? 'Observaciones Técnicas' : (nombreTipoUpper.includes('REPORTE') ? 'Descripción detallada del Problema' : (datos.motivo ? 'Motivo de la Solicitud' : 'Observaciones'))
                });

                // Mark as notified in DB (Resilience)
                await pool.request()
                    .input('id', sql.Numeric(10, 0), idSolicitud)
                    .query('UPDATE mae_solicitud SET notificado_uns = 1 WHERE id_solicitud = @id');
                
            } catch (e) {
                logger.error('Error triggering UNS for new request:', e);
            }

            return solicitud;
        } catch (error) {
            if (transaction._acquiredConnection) await transaction.rollback();
            logger.error('Error in UrsService.createRequest:', error);
            throw error;
        }
    }

    /**
     * Obtiene detalle de una solicitud incluyendo mensajes e historial
     */
    // Empresa, centro, programa y puntos de una solicitud de anulación. Se calcula al leer, así que vale también para las ya creadas.
    async _detalleAnulacion(pool, datos) {
        try {
            const ids = idsDeAnulacion(datos).slice(0, 100);
            if (!ids.length) return null;
            const req = pool.request();
            ids.forEach((id, i) => req.input(`a${i}`, sql.Numeric(10, 0), id));
            const filas = (await req.query(`
                SELECT a.id_fichaingresoservicio AS ficha, f.ma_punto_muestreo AS punto, a.estado_caso,
                       e.nombre_empresa AS empresa, c.nombre_centro AS centro, o.nombre_objetivomuestreo_ma AS programa,
                       CONVERT(VARCHAR(10), a.fecha_muestreo, 103) AS fecha, m.nombre_muestreador AS muestreador
                FROM App_Ma_Agenda_MUESTREOS a
                INNER JOIN App_Ma_FichaIngresoServicio_ENC f ON f.id_fichaingresoservicio = a.id_fichaingresoservicio
                LEFT JOIN mae_empresa e ON e.id_empresa = f.id_empresa
                LEFT JOIN mae_centro c ON c.id_centro = f.id_centro
                LEFT JOIN mae_objetivomuestreo_ma o ON o.id_objetivomuestreo_ma = f.id_objetivomuestreo_ma
                LEFT JOIN mae_muestreador m ON m.id_muestreador = a.id_muestreador
                WHERE a.id_agendamam IN (${ids.map((_, i) => `@a${i}`).join(',')})
                ORDER BY f.ma_punto_muestreo, a.id_agendamam`)).recordset;
            return resumenDeAnulacion(datos, filas);
        } catch (e) {
            logger.warn(`No se pudo armar el detalle de la anulación: ${e.message}`);
            return null;
        }
    }

    async getRequestById(id, reqUserId = null) {
        try {
            const pool = await getConnection();
            
            const requestQueryResult = await pool.request()
                .input('id', sql.Numeric(10, 0), id)
                .query(`
                    SELECT s.*, t.nombre as nombre_tipo, t.area_destino as area_tipo, 
                           t.formulario_config as config_formulario, t.workflow_config,
                           ${nombreSolicitanteSql('s', 'm', 'u')} as nombre_solicitante, 
                           s.fecha_creacion as fecha_solicitud
                    FROM mae_solicitud s
                    JOIN mae_solicitud_tipo t ON s.id_tipo = t.id_tipo
                    LEFT JOIN mae_muestreador m ON s.id_solicitante = m.id_muestreador
                    LEFT JOIN mae_usuario u ON s.id_solicitante = u.id_usuario
                    WHERE s.id_solicitud = @id
                `);

            if (requestQueryResult.recordset.length === 0) return null;

            const solicitud = requestQueryResult.recordset[0];
            try { solicitud.datos_json = JSON.parse(solicitud.datos_json || '{}'); } catch { solicitud.datos_json = {}; }
            try { solicitud.workflow_config = JSON.parse(solicitud.workflow_config || 'null'); } catch { solicitud.workflow_config = null; }

            // Extraer origen_solicitud del JSON si no viene de la DB (Mobile Indicator Fix)
            if (!solicitud.origen_solicitud && solicitud.datos_json?.origen_solicitud) {
                solicitud.origen_solicitud = solicitud.datos_json.origen_solicitud;
            }

            if (Number(solicitud.id_tipo) === 12) solicitud.anulacion = await this._detalleAnulacion(pool, solicitud.datos_json);

            // Cargar Comentarios/Conversación (Phase 13: Include Role/Area)
            const comentarios = await pool.request()
                .input('id', sql.Numeric(10, 0), id)
                .query(`
                    SELECT c.id_comentario, c.mensaje, 
                           CONVERT(VARCHAR(33), c.fecha, 126) + 'Z' as fecha, 
                           c.es_privado, c.id_usuario, c.es_sistema,
                           COALESCE(u.usuario, m.nombre_muestreador) as nombre_usuario,
                           CASE WHEN c.id_usuario < 0 THEN 'Muestreador' ELSE STRING_AGG(r.nombre_rol, ', ') END as nombre_rol
                    FROM mae_solicitud_comentario c
                    LEFT JOIN mae_usuario u ON c.id_usuario = u.id_usuario
                    LEFT JOIN mae_muestreador m ON m.id_muestreador = -c.id_usuario -- mensaje enviado desde ADL SAMPLING
                    LEFT JOIN rel_usuario_rol ur ON u.id_usuario = ur.id_usuario
                    LEFT JOIN mae_rol r ON ur.id_rol = r.id_rol
                    WHERE c.id_solicitud = @id AND (u.id_usuario IS NOT NULL OR m.id_muestreador IS NOT NULL)
                    GROUP BY c.id_comentario, c.mensaje, c.fecha, c.es_privado, c.id_usuario, u.usuario, m.nombre_muestreador, c.es_sistema
                    ORDER BY c.fecha ASC, c.id_comentario ASC
                `);
            solicitud.conversacion = comentarios.recordset;

            // Determinar permisos dinámicos (Universal Permissions Phase 22)
            if (reqUserId) {
                const permsQuery = await pool.request()
                    .input('idTipo', sql.Numeric(10, 0), solicitud.id_tipo)
                    .input('idSol', sql.Numeric(10, 0), id)
                    .input('userId', sql.Numeric(10, 0), reqUserId)
                    .query(`
                        SELECT tipo_acceso FROM rel_solicitud_tipo_permiso p
                        LEFT JOIN rel_usuario_rol ur ON (p.id_rol = ur.id_rol AND ur.id_usuario = @userId)
                        WHERE p.id_tipo = @idTipo 
                        AND (p.id_usuario = @userId OR ur.id_rol IS NOT NULL)
                        
                        UNION
                        
                        -- Permiso explícito 'GESTION' si la solicitud está derivada actualmente al usuario o su rol
                        SELECT 'GESTION' as tipo_acceso
                        FROM mae_solicitud_derivacion d
                        LEFT JOIN rel_usuario_rol ur_d ON (d.id_rol_destino = ur_d.id_rol AND ur_d.id_usuario = @userId)
                        WHERE d.id_solicitud = @idSol
                        AND (d.usuario_destino = @userId OR ur_d.id_rol IS NOT NULL)
                        AND d.fecha = (SELECT MAX(fecha) FROM mae_solicitud_derivacion WHERE id_solicitud = @idSol)
                    `);
                
                const userAccessTypes = permsQuery.recordset.map(r => r.tipo_acceso);
                solicitud.can_manage = userAccessTypes.includes('GESTION');
                solicitud.can_view = userAccessTypes.includes('VISTA') || solicitud.can_manage;
                solicitud.can_derive = userAccessTypes.includes('DERIVACION') || solicitud.can_manage;
                
                // Compatibility fallback
                solicitud.can_resolve = solicitud.can_manage;
                // Chat: la misma regla que el backend al recibir un mensaje (solicitante, gestión o derivada a la persona/su rol).
                solicitud.can_chat = solicitud.can_manage || Number(solicitud.id_solicitante) === Number(reqUserId);
            }

            // Cargar Historial de Derivaciones
            const derivaciones = await pool.request()
                .input('id', sql.Numeric(10, 0), id)
                .query(`
                    SELECT d.id_derivacion, d.id_solicitud, d.area_origen, d.area_destino, d.motivo, 
                           CONVERT(VARCHAR(33), d.fecha, 126) + 'Z' as fecha,
                           uor.usuario as usuario_origen, udt.usuario as usuario_destino,
                           rdt.nombre_rol as rol_destino
                    FROM mae_solicitud_derivacion d
                    LEFT JOIN mae_usuario uor ON d.usuario_origen = uor.id_usuario
                    LEFT JOIN mae_usuario udt ON d.usuario_destino = udt.id_usuario
                    LEFT JOIN mae_rol rdt ON d.id_rol_destino = rdt.id_rol
                    WHERE d.id_solicitud = @id 
                    ORDER BY d.fecha ASC
                `);
            solicitud.historial_derivaciones = derivaciones.recordset;

            // Cargar Archivos Adjuntos (Phase 13/33: Improved Chat grouping)
            const adjuntosRes = await pool.request()
                .input('id', sql.Numeric(10, 0), id)
                .query(`
                    SELECT id_adjunto, id_solicitud, id_comentario, nombre_archivo, ruta_archivo, tipo_archivo,
                           CONVERT(VARCHAR(33), fecha, 126) + 'Z' as fecha
                    FROM mae_solicitud_adjunto 
                    WHERE id_solicitud = @id 
                    ORDER BY fecha ASC
                `);
            const todosLosAdjuntos = adjuntosRes.recordset;

            // Separar adjuntos globales de los de comentarios
            solicitud.archivos_adjuntos = todosLosAdjuntos.filter(a => !a.id_comentario);
            
            // Asignar adjuntos a cada comentario de la conversación
            solicitud.conversacion = solicitud.conversacion.map(msg => ({
                ...msg,
                adjuntos: todosLosAdjuntos.filter(a => Number(a.id_comentario) === Number(msg.id_comentario))
            }));

            return solicitud;
        } catch (error) {
            logger.error('Error in UrsService.getRequestById:', error);
            throw error;
        }
    }

    async getRequests(filtros = {}, userId = null, isAdmin = false) {
        try {
            const pool = await getConnection();
            const request = pool.request();
            request.input('isAdmin', sql.Bit, isAdmin ? 1 : 0);
 
            let query = `
                SELECT DISTINCT s.*, t.nombre as nombre_tipo, ${nombreSolicitanteSql('s', 'm', 'u')} as nombre_solicitante,
                       CONVERT(VARCHAR(33), s.fecha_creacion, 126) + 'Z' as fecha_solicitud, 
                       t.area_destino, t.modulo_destino,
                       (SELECT COUNT(*) FROM mae_notificacion n 
                        WHERE n.id_referencia = s.id_solicitud 
                        AND n.id_usuario = @requesterId 
                        AND n.leido = 0) as unread_count
                FROM mae_solicitud s
                JOIN mae_solicitud_tipo t ON s.id_tipo = t.id_tipo
                LEFT JOIN mae_usuario u ON s.id_solicitante = u.id_usuario
                LEFT JOIN mae_muestreador m ON s.id_solicitante = m.id_muestreador
            `;
 
            if (userId) {
                query += `
                    LEFT JOIN rel_solicitud_tipo_permiso p ON s.id_tipo = p.id_tipo AND p.tipo_acceso IN ('GESTION', 'VISTA')
                    LEFT JOIN rel_usuario_rol ur ON (p.id_rol = ur.id_rol AND ur.id_usuario = @requesterId)
                    WHERE (
                        -- Admin bypass
                        @isAdmin = 1
                        -- OR User created it
                        OR s.id_solicitante = @requesterId
                        -- OR User has 'GESTION' or 'VISTA' permission (explicitly or via role)
                        OR p.id_usuario = @requesterId
                        OR ur.id_rol IS NOT NULL
                        -- OR It was derived to me (and it's the current derivation)
                        OR EXISTS (
                            SELECT 1 FROM mae_solicitud_derivacion d
                            LEFT JOIN rel_usuario_rol ur_d ON (d.id_rol_destino = ur_d.id_rol AND ur_d.id_usuario = @requesterId)
                            WHERE d.id_solicitud = s.id_solicitud
                            AND (d.usuario_destino = @requesterId OR ur_d.id_rol IS NOT NULL)
                            AND d.fecha = (SELECT MAX(fecha) FROM mae_solicitud_derivacion WHERE id_solicitud = s.id_solicitud)
                        )
                    )
                `;
                request.input('requesterId', sql.Numeric(10, 0), userId);
            } else {
                query += ' WHERE 1=1 ';
            }

            if (filtros.estado) {
                query += ' AND s.estado = @estado';
                request.input('estado', sql.VarChar(50), filtros.estado);
            }

            if (filtros.area_actual) {
                query += ' AND s.area_actual = @areaActual';
                request.input('areaActual', sql.VarChar(50), filtros.area_actual);
            }

            if (filtros.id_solicitante) {
                query += ' AND s.id_solicitante = @idSolicitanteFilter';
                request.input('idSolicitanteFilter', sql.Numeric(10, 0), filtros.id_solicitante);
            }

            query += ' ORDER BY s.fecha_creacion DESC';
            
            const result = await request.query(query);
            const solicitudes = result.recordset.map(s => {
                let parsedDatos = {};
                try {
                    parsedDatos = JSON.parse(s.datos_json || '{}');
                } catch(e) {}
                
                return {
                    ...s,
                    nombre_solicitante: s.nombre_solicitante,
                    datos_json: parsedDatos,
                    origen_solicitud: s.origen_solicitud || parsedDatos.origen_solicitud
                };
            });
            await Promise.all(solicitudes.filter((s) => Number(s.id_tipo) === 12).map(async (s) => { s.anulacion = await this._detalleAnulacion(pool, s.datos_json); }));
            return solicitudes;
        } catch (error) {
            logger.error('Error in UrsService.getRequests:', error);
            throw error;
        }
    }

    /**
     * Actualiza el estado de una solicitud
     */
    async updateStatus(id, nuevoEstado, idUsuario, observaciones = '') {
        try {
            const pool = await getConnection();
            
            const result = await pool.request()
                .input('id', sql.Numeric(10, 0), id)
                .input('estadoName', sql.VarChar(50), nuevoEstado)
                .query(`
                    UPDATE mae_solicitud 
                    SET estado = @estadoName,
                        fecha_actualizacion = GETUTCDATE()
                    OUTPUT INSERTED.*
                    WHERE id_solicitud = @id AND NOT (id_tipo = 12 AND estado = 'CANCELADA')
                `);

            const solicitud = result.recordset[0];
            // Una anulación retirada no se puede resolver: aceptarla desde una pantalla abierta antes anularía puntos que ya nadie pide anular.
            if (!solicitud) throw Object.assign(new Error('El muestreador retiró esta solicitud: actualice la pantalla. No se anuló nada.'), { statusCode: 409 });

            // 3. Registrar cambio en el hilo de la conversación con flag de sistema
            await this.addComment(id, idUsuario, `Cambio de estado a ${nuevoEstado}${observaciones ? ': ' + observaciones : ''}`, true, [], null, true);
            this._avisarAlTelefono(id, `Solicitud #${id}: ${String(nuevoEstado).replace(/_/g, ' ')}`, observaciones || 'Cambió el estado de tu solicitud.');

            // Trigger UNS (Phase 22: Enhanced Multi-channel)
            import('./uns.service.js').then(async uns => {
                const reqData = await pool.request()
                    .input('id', sql.Numeric(10, 0), id)
                    .input('idUsr', sql.Numeric(10, 0), idUsuario)
                    .query(`
                        SELECT s.*, t.nombre as nombre_tipo, 
                               ${nombreSolicitanteSql('s', 'm_sol', 'u_sol')} as nombre_solicitante, 
                               u_act.usuario as nombre_autor
                        FROM mae_solicitud s
                        JOIN mae_solicitud_tipo t ON s.id_tipo = t.id_tipo
                        LEFT JOIN mae_usuario u_sol ON u_sol.id_usuario = s.id_solicitante
                        LEFT JOIN mae_muestreador m_sol ON m_sol.id_muestreador = s.id_solicitante
                        JOIN mae_usuario u_act ON u_act.id_usuario = @idUsr
                        WHERE s.id_solicitud = @id
                    `);
                
                if (reqData.recordset.length > 0) {
                    const fullSol = reqData.recordset[0];
                    // Fix 5a: Parse datos_json if it's a string to avoid char-by-char rendering in emails
                    let parsedDatosJson = {};
                    try {
                        parsedDatosJson = typeof fullSol.datos_json === 'string' ? JSON.parse(fullSol.datos_json) : (fullSol.datos_json || {});
                    } catch (e) { parsedDatosJson = {}; }
                    
                    const STATUS_MOTIVO_LABELS = {
                        'DANIO': 'Daño irreparable', 'DANO': 'Daño irreparable',
                        'OBSOLESCENCIA': 'Obsolescencia', 'PERDIDA': 'Pérdida', 'ROBO': 'Robo',
                        'VIDA_UTIL': 'Vida Útil', 'DETERIORO': 'Deterioro', 'REEMPLAZO': 'Reemplazo', 'OTRO': 'Otro',
                    };
                    const motivoRaw = parsedDatosJson.motivo || '';
                    const motivoLabelStatus = STATUS_MOTIVO_LABELS[motivoRaw.toUpperCase()] || motivoRaw;

                    const accionLabel = nuevoEstado === 'ACEPTADA' ? 'Aprobada' : nuevoEstado === 'RECHAZADA' ? 'Rechazada' : nuevoEstado === 'REALIZADA' ? 'Realizada' : nuevoEstado === 'EN_REVISION' ? 'En Revisión' : nuevoEstado === 'CANCELADA' ? 'Cancelada' : 'Actualizada';
                    const now = new Date();

                    uns.default.trigger('SOLICITUD_ESTADO_CAMBIO', {
                        ...parsedDatosJson,   // spread datos_json fields to top level for placeholder access
                        ...fullSol,
                        datos_json: { ...parsedDatosJson, motivo: motivoLabelStatus },
                        motivo: motivoLabelStatus,
                        id_solicitud: id,
                        id_usuario_accion: idUsuario,
                        id_usuario_propietario: fullSol.id_solicitante,
                        usuario_accion: fullSol.nombre_autor,
                        USUARIO: fullSol.nombre_autor,
                        SOLICITANTE: fullSol.nombre_solicitante,
                        solicitante: fullSol.nombre_solicitante,
                        nombre_tipo: fullSol.nombre_tipo,
                        TIPO_SOLICITUD: fullSol.nombre_tipo,
                        TITULO_CORREO: `Solicitud ${accionLabel} — ${fullSol.nombre_tipo}`,
                        CORRELATIVO: String(id),
                        FECHA: now.toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric' }),
                        HORA: now.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hour12: false }),
                        LABEL_SOLICITANTE: 'Accionado por',
                        ETIQUETA_OBSERVACION: `Comentarios (${accionLabel})`,
                        estado: nuevoEstado,
                        OBSERVACION: observaciones || 'Sin comentarios',
                        observaciones,
                        accion: nuevoEstado === 'ACEPTADA' ? 'APROBACION' : (nuevoEstado === 'RECHAZADA' ? 'RECHAZO' : (nuevoEstado === 'REALIZADA' ? 'REALIZACION' : (nuevoEstado === 'EN_REVISION' ? 'REVISION' : (nuevoEstado === 'CANCELADA' ? 'CANCELACION' : 'ACTUALIZACION'))))
                    });
                }
            }).catch(err => logger.error('UNS updateStatus notification error:', err));

            // --- Automated Execution Context (Phase 41) ---
            if (nuevoEstado === 'REALIZADA') {
                try {
                    const reqData = await pool.request()
                        .input('id', sql.Numeric(10, 0), id)
                        .query(`
                            SELECT s.*, t.nombre as nombre_tipo 
                            FROM mae_solicitud s
                            JOIN mae_solicitud_tipo t ON s.id_tipo = t.id_tipo
                            WHERE s.id_solicitud = @id
                        `);
                    
                    if (reqData.recordset.length > 0) {
                        const fullSol = reqData.recordset[0];
                        const type = fullSol.nombre_tipo;
                        let currentSolDatos = {}; try { currentSolDatos = JSON.parse(fullSol.datos_json || '{}'); } catch { currentSolDatos = {}; }

                        if (type === 'Deshabilitar muestreador' || type === 'DESHABILITAR_MUESTREADOR') {
                            const idMuestreador = currentSolDatos.muestreador_origen_id || currentSolDatos.id_muestreador;
                            if (idMuestreador) {
                                // 1. Disable Sampler
                                const { adminService } = await import('./admin.service.js');
                                await adminService.disableMuestreador(idMuestreador);
                                logger.info(`URS EXECUTION: Sampler ${idMuestreador} disabled.`);

                                // 2. Reassign Equipment using shared service
                                const { equipoService } = await import('./equipo.service.js');
                                await equipoService.executeEquipmentReassignment(idMuestreador, {
                                    tipoTraspaso: currentSolDatos.tipo_traspaso,
                                    baseDestino: currentSolDatos.base_destino,
                                    idDestino: currentSolDatos.muestreador_destino_id,
                                    reasignacionManual: currentSolDatos.reasignacion_manual
                                }, id);
                            }
                        }
                    }
                } catch (execErr) {
                    logger.error(`Error executing automation for URS solicitud ${id}:`, execErr);
                }
            }

            if (Number(solicitud?.id_tipo) === 12 && nuevoEstado === 'ACEPTADA') {
                await this._anularMuestreoSolicitado(solicitud, idUsuario);
            }

            return solicitud;
        } catch (error) {
            logger.error('Error in UrsService.updateStatus:', error);
            throw error;
        }
    }

    // Aceptar una «Anulación de Servicio/Muestreo» anula ese muestreo (antes solo cambiaba el estado de la solicitud). Si no se puede, queda escrito en
    // la solicitud con el motivo, para anularlo a mano; el cambio de estado no se deshace.
    async _anularMuestreoSolicitado(solicitud, idUsuario) {
        const mensajes = [];
        try {
            const pedidos = muestreosAAnular(solicitud.datos_json, solicitud.observaciones);
            if (!pedidos.length) throw new Error('la solicitud no indica el muestreo o el motivo');
            const pool = await getConnection();
            const { default: fichaService } = await import('./ficha.service.js');
            // Una solicitud de visita completa trae varios puntos: se anula cada uno por separado, para que uno que ya no se pueda anular no frene al resto.
            for (const pedido of pedidos) {
                try {
                    const fila = (await pool.request().input('id', sql.Numeric(10, 0), pedido.idAgenda)
                        .query('SELECT id_fichaingresoservicio AS ficha FROM App_Ma_Agenda_MUESTREOS WHERE id_agendamam = @id')).recordset[0];
                    if (!fila) throw new Error('el muestreo ya no existe');
                    await fichaService.cancelAgendaSampling(pedido.idAgenda, fila.ficha, { id: idUsuario }, pedido.observacion, pedido.idMotivo);
                    mensajes.push(`Muestreo ${pedido.frecuencia} anulado al aceptar la solicitud.`);
                } catch (e) {
                    logger.warn(`Solicitud ${solicitud.id_solicitud}: no se anuló el muestreo ${pedido.frecuencia}: ${e.message}`);
                    mensajes.push(`La solicitud quedó aceptada, pero el muestreo ${pedido.frecuencia} NO se anuló: ${e.message}. Anúlalo desde el calendario.`);
                }
            }
        } catch (e) {
            logger.warn(`Solicitud ${solicitud.id_solicitud}: no se anuló el muestreo: ${e.message}`);
            mensajes.push(`La solicitud quedó aceptada, pero el muestreo NO se anuló: ${e.message}. Anúlalo desde el calendario.`);
        }
        try { await this.addComment(solicitud.id_solicitud, idUsuario, mensajes.join('\n'), false, [], null, true); } catch (e) { logger.warn(`No se pudo anotar en la solicitud: ${e.message}`); }
    }

    /**
     * Agrega un comentario al hilo
     */
    async addComment(idSolicitud, idUsuario, mensaje, esPrivado = false, files = [], transaction = null, esSistema = false) {
        try {
            const pool = await getConnection();
            const request = transaction ? new sql.Request(transaction) : pool.request();
            
            const result = await request
                .input('idSol', sql.Numeric(10, 0), idSolicitud)
                .input('idUsr', sql.Numeric(10, 0), idUsuario)
                .input('msg', sql.NVarChar(sql.MAX), mensaje)
                .input('privado', sql.Bit, esPrivado)
                .input('sistema', sql.Bit, esSistema)
                .query(`
                    INSERT INTO mae_solicitud_comentario (id_solicitud, id_usuario, mensaje, es_privado, fecha, es_sistema)
                    OUTPUT INSERTED.id_comentario, INSERTED.id_solicitud, INSERTED.id_usuario, INSERTED.mensaje, INSERTED.es_privado, INSERTED.es_sistema,
                           CONVERT(VARCHAR(33), INSERTED.fecha, 126) + 'Z' as fecha
                    VALUES (@idSol, @idUsr, @msg, @privado, GETUTCDATE(), @sistema)
                `);
            const comentario = result.recordset[0];

            // Process Attachments if any (Phase 27)
            if (files && files.length > 0) {
                await this.processAttachments(idSolicitud, comentario.id_comentario, files);
            }

            const privado = [true, 1, 'true', '1'].includes(esPrivado);
            if (!esSistema && !privado) {
                this._avisarAlTelefono(idSolicitud, `Mensaje en solicitud #${idSolicitud}`, mensaje);
            }

            // Trigger UNS — Fix 4: Only for real user comments, NOT system-generated ones
            if (!esSistema) {
                import('./uns.service.js').then(async uns => {
                        const reqData = await pool.request()
                            .input('id', sql.Numeric(10, 0), idSolicitud)
                            .input('idUsr', sql.Numeric(10, 0), idUsuario)
                            .query(`
                                SELECT s.id_tipo, s.id_solicitante, t.nombre as nombre_tipo, u.usuario as nombre_autor
                                FROM mae_solicitud s
                                JOIN mae_solicitud_tipo t ON s.id_tipo = t.id_tipo
                                JOIN mae_usuario u ON u.id_usuario = @idUsr
                                WHERE s.id_solicitud = @id
                            `);
                    
                    if (reqData.recordset.length > 0) {
                        const req = reqData.recordset[0];
                        uns.default.trigger('SOLICITUD_COMENTARIO_NUEVO', {
                            id_solicitud: idSolicitud,
                            id_tipo: req.id_tipo,
                            id_solicitante: req.id_solicitante,
                            id_usuario: idUsuario,
                            id_usuario_accion: idUsuario,
                            id_usuario_propietario: req.id_solicitante,
                            usuario_accion: req.nombre_autor,
                            nombre_tipo: req.nombre_tipo,
                            mensaje,
                            es_privado: esPrivado
                        });
                    }
                }).catch(err => logger.error('UNS addComment notification error:', err));
            }

            return comentario;
        } catch (error) {
            logger.error('Error in UrsService.addComment:', error);
            throw error;
        }
    }

    /** Aviso en el teléfono de quien creó la solicitud desde ADL SAMPLING. No espera ni hace fallar la acción que lo pidió. */
    async _avisarAlTelefono(idSolicitud, titulo, mensaje) {
        try {
            const pool = await getConnection();
            const s = (await pool.request().input('id', sql.Numeric(10, 0), idSolicitud)
                .query('SELECT id_solicitante, datos_json FROM mae_solicitud WHERE id_solicitud = @id')).recordset[0];
            let datos = {};
            try { datos = JSON.parse(s?.datos_json || '{}'); } catch { datos = {}; }
            const idMuestreador = idMuestreadorDeApp(s, datos);
            if (idMuestreador) await avisarEnLaApp(idMuestreador, titulo, String(mensaje).slice(0, 200), { id_solicitud: Number(idSolicitud) });
        } catch (e) {
            logger.warn(`Solicitud ${idSolicitud}: no se envió el aviso al teléfono: ${e.message}`);
        }
    }

    /** Un muestreador escribió desde ADL SAMPLING (el mensaje ya está guardado): se avisa al equipo. Devuelve false si no existe. */
    async avisarMensajeDeMuestreador(idSolicitud, idComentario) {
        const pool = await getConnection();
        const fila = (await pool.request().input('s', sql.Numeric(10, 0), idSolicitud).input('c', sql.Numeric(10, 0), idComentario).query(`
            SELECT c.mensaje, m.nombre_muestreador, s.id_tipo, t.nombre AS nombre_tipo
            FROM mae_solicitud_comentario c
            JOIN mae_muestreador m ON m.id_muestreador = -c.id_usuario
            JOIN mae_solicitud s ON s.id_solicitud = c.id_solicitud
            JOIN mae_solicitud_tipo t ON t.id_tipo = s.id_tipo
            WHERE c.id_comentario = @c AND c.id_solicitud = @s AND c.id_usuario < 0`)).recordset[0];
        if (!fila) return false;
        const uns = (await import('./uns.service.js')).default;
        // Sin actor ni propietario: quien escribió es un muestreador y su número puede ser el de un usuario de la web
        await uns.trigger('SOLICITUD_COMENTARIO_NUEVO', {
            id_solicitud: Number(idSolicitud),
            id_tipo: fila.id_tipo,
            id_usuario: 0,
            id_usuario_accion: 0,
            usuario_accion: nombreComoMuestreador(fila.nombre_muestreador),
            nombre_tipo: fila.nombre_tipo,
            mensaje: fila.mensaje,
            es_privado: false,
        });
        return true;
    }

    /**
     * Deriva una solicitud a otra área, rol o usuario
     */
    async derive(idSolicitud, idUsuarioOrigen, areaDestino, idUsuarioDestino = null, motivo = '', idRolDestino = null) {
        try {
            const pool = await getConnection();
            
            // Obtener area origen actual
            const currentRes = await pool.request()
                .input('id', sql.Numeric(10, 0), idSolicitud)
                .query('SELECT area_actual FROM mae_solicitud WHERE id_solicitud = @id');
            
            const areaOrigen = currentRes.recordset[0]?.area_actual || 'S/A';

            const transaction = new sql.Transaction(pool);
            await transaction.begin();

            try {
                // 1. Registrar Derivación
                await new sql.Request(transaction)
                    .input('idSol', sql.Numeric(10, 0), idSolicitud)
                    .input('usrOr', sql.Numeric(10, 0), idUsuarioOrigen)
                    .input('areaOr', sql.VarChar(50), areaOrigen)
                    .input('usrDs', sql.Numeric(10, 0), idUsuarioDestino)
                    .input('rolDs', sql.Numeric(10, 0), idRolDestino)
                    .input('areaDs', sql.VarChar(50), areaDestino)
                    .input('motivo', sql.NVarChar(sql.MAX), motivo)
                    .query(`
                        INSERT INTO mae_solicitud_derivacion (id_solicitud, usuario_origen, area_origen, usuario_destino, id_rol_destino, area_destino, motivo, fecha)
                        VALUES (@idSol, @usrOr, @areaOr, @usrDs, @rolDs, @areaDs, @motivo, GETUTCDATE())
                    `);

                // 2. Actualizar solicitud
                const updateRes = await new sql.Request(transaction)
                    .input('id', sql.Numeric(10, 0), idSolicitud)
                    .input('area', sql.VarChar(50), areaDestino)
                    .query(`
                        UPDATE mae_solicitud 
                        SET area_actual = @area, fecha_actualizacion = GETUTCDATE()
                        OUTPUT INSERTED.*
                        WHERE id_solicitud = @id
                    `);

                await transaction.commit();
                
                const solicitudActualizada = updateRes.recordset[0];

                // Trigger UNS Alert
                import('./uns.service.js').then(async uns => {
                    const reqData = await pool.request()
                        .input('id', sql.Numeric(10, 0), idSolicitud)
                        .input('idUsrAct', sql.Numeric(10, 0), idUsuarioOrigen)
                        .input('idUsrDst', sql.Numeric(10, 0), idUsuarioDestino)
                        .query(`
                            SELECT s.*, t.nombre as nombre_tipo, u_sol.usuario as nombre_solicitante, 
                                   u_act.usuario as nombre_autor, u_dst.usuario as nombre_destino
                            FROM mae_solicitud s
                            JOIN mae_solicitud_tipo t ON s.id_tipo = t.id_tipo
                            JOIN mae_usuario u_sol ON u_sol.id_usuario = s.id_solicitante
                            JOIN mae_usuario u_act ON u_act.id_usuario = @idUsrAct
                            LEFT JOIN mae_usuario u_dst ON u_dst.id_usuario = @idUsrDst
                            WHERE s.id_solicitud = @id
                        `);

                    if (reqData.recordset.length > 0) {
                        const fullSol = reqData.recordset[0];
                        uns.default.trigger('SOLICITUD_DERIVACION', {
                            ...fullSol,
                            id_solicitud: idSolicitud,
                            id_tipo: fullSol.id_tipo,
                            id_solicitante: fullSol.id_solicitante,
                            id_usuario_accion: idUsuarioOrigen,
                            id_usuario_propietario: fullSol.id_solicitante,
                            solicitante: fullSol.nombre_solicitante,
                            usuario_accion: fullSol.nombre_autor,
                            nombre_tipo: fullSol.nombre_tipo,
                            nombre_destino: fullSol.nombre_destino,
                            area_origen: areaOrigen,
                            area_destino: areaDestino,
                            usuario_origen_id: idUsuarioOrigen,
                            usuario_destino_id: idUsuarioDestino,
                            id_rol_destino: idRolDestino,
                            motivo
                        });
                    }
                }).catch(err => logger.error('UNS derive notification error:', err));

                return solicitudActualizada;
            } catch (err) {
                await transaction.rollback();
                throw err;
            }
        } catch (error) {
            logger.error('Error in UrsService.derive:', error);
            throw error;
        }
    }

    /**
     * Procesa y guarda archivos adjuntos
     */
    async processAttachments(idSolicitud, idComentario, files, transaction = null) {
        try {
            const pool = await getConnection();
            const baseDir = process.env.UPLOAD_PATH || path.resolve('uploads');
            const uploadDir = path.join(baseDir, 'solicitudes');
            
            if (!fs.existsSync(uploadDir)) {
                fs.mkdirSync(uploadDir, { recursive: true });
            }

            for (const file of files) {
                // Generar nombre único para evitar colisiones
                const fileName = `${Date.now()}_${file.originalname.replace(/\s+/g, '_')}`;
                const filePath = path.join(uploadDir, fileName);
                const relativePath = `solicitudes/${fileName}`;

                // Guardar archivo físico
                fs.writeFileSync(filePath, file.buffer);

                // Registrar en DB - Using transaction if provided
                const request = transaction ? new sql.Request(transaction) : pool.request();
                
                await request
                    .input('idSol', sql.Numeric(10, 0), idSolicitud)
                    .input('idCom', sql.Numeric(10, 0), idComentario || null)
                    .input('name', sql.NVarChar(255), file.originalname)
                    .input('path', sql.NVarChar(500), relativePath)
                    .input('type', sql.NVarChar(100), file.mimetype || 'application/octet-stream')
                    .query(`
                        INSERT INTO mae_solicitud_adjunto (id_solicitud, id_comentario, nombre_archivo, ruta_archivo, tipo_archivo, fecha)
                        VALUES (@idSol, @idCom, @name, @path, @type, GETUTCDATE())
                    `);
            }
        } catch (error) {
            logger.error('Error in processAttachments:', error);
            throw error;
        }
    }
    async getAttachmentById(id) {
        try {
            const pool = await getConnection();
            const result = await pool.request()
                .input('id', sql.Numeric(10, 0), id)
                .query(`SELECT TOP 1 * FROM mae_solicitud_adjunto WHERE id_adjunto = @id`);
            return result.recordset[0];
        } catch (error) {
            logger.error('Error in getAttachmentById:', error);
            throw error;
        }
    }

    async getUnreadCount(userId, isAdmin = false) {
        try {
            const pool = await getConnection();
            const request = pool.request();
            request.input('userId', sql.Numeric(10, 0), userId);
            request.input('isAdmin', sql.Bit, isAdmin ? 1 : 0);

            // Mirror the same visibility rules as getRequests so the count matches the inbox
            const result = await request.query(`
                SELECT COUNT(DISTINCT s.id_solicitud) as unread_count
                FROM mae_solicitud s
                LEFT JOIN rel_solicitud_tipo_permiso p ON s.id_tipo = p.id_tipo AND p.tipo_acceso IN ('GESTION', 'VISTA')
                LEFT JOIN rel_usuario_rol ur ON (p.id_rol = ur.id_rol AND ur.id_usuario = @userId)
                WHERE (
                    @isAdmin = 1
                    OR s.id_solicitante = @userId
                    OR p.id_usuario = @userId
                    OR ur.id_rol IS NOT NULL
                    OR EXISTS (
                        SELECT 1 FROM mae_solicitud_derivacion d
                        LEFT JOIN rel_usuario_rol ur_d ON (d.id_rol_destino = ur_d.id_rol AND ur_d.id_usuario = @userId)
                        WHERE d.id_solicitud = s.id_solicitud
                        AND (d.usuario_destino = @userId OR ur_d.id_rol IS NOT NULL)
                        AND d.fecha = (SELECT MAX(fecha) FROM mae_solicitud_derivacion WHERE id_solicitud = s.id_solicitud)
                    )
                )
                AND EXISTS (
                    SELECT 1 FROM mae_notificacion n
                    WHERE n.id_referencia = s.id_solicitud
                    AND n.id_usuario = @userId
                    AND n.leido = 0
                )
            `);
            return result.recordset[0].unread_count || 0;
        } catch (error) {
            logger.error('Error in getUnreadCount:', error);
            throw error;
        }
    }
}

export default new UrsService();
