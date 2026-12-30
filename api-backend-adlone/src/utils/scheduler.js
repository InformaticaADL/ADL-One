import { avisarCancelaciones } from './avisoCancelaciones.js';
import { SIN_LABORATORIO_PENDIENTE } from './informeCompleto.js';
import { equipoService } from '../services/equipo.service.js';
import { equipoVencimientosService } from '../services/equipo-vencimientos.service.js';
import { notificarPlazosQuejasApelaciones } from '../services/quejasApelaciones.alertas.js';
import calidadArchivoService from '../services/calidadArchivo.service.js';
import { getConnection } from '../config/database.js';
import sql from 'mssql';
import unsService from '../services/uns.service.js';
import fichaService from '../services/ficha.service.js';
import verificacionTemperaturaService from '../services/verificacionTemperatura.service.js';
import facturacionService from '../services/facturacion.service.js';
import { runAnalysis as runKpiAnalyst } from '../services/kpi-analyst.service.js';
import kpiAnalystConfig from '../config/kpi-analyst.config.js';
import logger from './logger.js';
import { idMuestreadorDeApp, nombreComoMuestreador } from './solicitanteApp.js';

export const initScheduler = () => {
    logger.info('Initializing Scheduler (ADL ONE V3.0)...');

    // --- 1. Daily Equipment Expiration Check ---
    const runDailyCheck = async () => {
        logger.info('Running Daily Expiration Check...');
        // Equipos cuya «Fecha Dado de Baja» ya llegó: quedan Dados de Baja.
        try {
            const r = await equipoService.darDeBajaPorFecha();
            if (r.processed > 0) logger.info(`Daily Check: ${r.processed} equipment(s) decommissioned by their baja date: ${r.codigos.join(', ')}`);
        } catch (error) {
            logger.error('Error decommissioning equipment by baja date:', error);
        }
        try {
            const result = await equipoService.inactivateExpiredEquipos();
            if (result.processed > 0) {
                logger.info(`Daily Check Complete: Inactivated ${result.processed} equipment(s).`);
            } else {
                logger.info('Daily Check Complete: No expired equipment found.');
            }
        } catch (error) {
            logger.error('Error verifying expired equipment:', error);
        }
        // Equipos inactivados por vencimiento que ya tienen una revisión vigente.
        try {
            const r = await equipoService.reactivarEquiposRenovados();
            if (r.processed > 0) logger.info(`Daily Check: reactivated ${r.processed} renewed equipment(s): ${r.codigos.join(', ')}`);
        } catch (error) {
            logger.error('Error reactivating renewed equipment:', error);
        }
        // Avisos a Gestión de Calidad 30 y 7 días antes del vencimiento.
        try {
            const r = await equipoVencimientosService.notificarProximosVencimientos();
            if (r.enviadas > 0) logger.info(`Daily Check: sent ${r.enviadas} expiration notice(s).`);
        } catch (error) {
            logger.error('Error sending expiration notices:', error);
        }
        // Quejas y apelaciones por vencer o vencidas (base de ADLWeb) → aviso a Gestión de Calidad.
        try {
            const r = await notificarPlazosQuejasApelaciones();
            if (r.enviadas > 0) logger.info(`Daily Check: sent ${r.enviadas} complaint/appeal deadline notice(s).`);
        } catch (error) {
            logger.error('Error sending complaint/appeal deadline notices:', error);
        }
        // Verificaciones de temperatura con fecha futura cuya fecha ya llegó: recién ahí se aplican al equipo.
        try {
            const r = await verificacionTemperaturaService.aplicarVerificacionesPendientes();
            if (r.aplicadas > 0) logger.info(`Daily Check: applied ${r.aplicadas} scheduled temperature verification(s): ${r.codigos.join(', ')}`);
        } catch (error) {
            logger.error('Error applying scheduled temperature verifications:', error);
        }
    };

    // --- 2. URS Notification Watcher (Vigilante) ---
    // Polls database for new requests that hasn't been notified yet (Mobile Resilience)
    let _pollRunning = false;
    const pollNewRequests = async () => {
        if (_pollRunning) return;
        _pollRunning = true;
        try {
            const pool = await getConnection();
            
            // Find requests with notification flag = 0
            const pending = await pool.request()
                .query(`
                    SELECT TOP 10 s.*, t.nombre as nombre_tipo, u.usuario as solicitante
                    FROM mae_solicitud s
                    JOIN mae_solicitud_tipo t ON s.id_tipo = t.id_tipo
                    LEFT JOIN mae_usuario u ON s.id_solicitante = u.id_usuario
                    WHERE (s.notificado_uns = 0 OR s.notificado_uns IS NULL)
                    ORDER BY s.fecha_creacion ASC
                `);

            for (const req of pending.recordset) {
                let currentIdTipo = req.id_tipo;
                let datosJSONObj = {};
                try {
                    datosJSONObj = typeof req.datos_json === 'string' ? JSON.parse(req.datos_json) : (req.datos_json || {});
                } catch(e) {}

                // Mobile Sub-type Remapping (Architecture 3.1)
                // If the app sends 13 (General), we check relacion_tipo OR presence of IDs to specialize it
                if (currentIdTipo === 13) {
                    const relTipo = (datosJSONObj.relacion_tipo || '').toUpperCase();
                    const hasEq = !!(datosJSONObj.id_equipo || datosJSONObj.idEquipo || datosJSONObj.equipo);
                    const hasFi = !!(datosJSONObj.id_ficha || datosJSONObj.num_ficha || datosJSONObj.id_muestreo);

                    let newId = 13;
                    if (relTipo === 'EQUIPO' || (relTipo === '' && hasEq)) {
                        newId = 14;
                    } else if (relTipo === 'SERVICIO' || relTipo === 'FICHA' || (relTipo === '' && hasFi)) {
                        newId = 15;
                    }

                    if (newId && newId !== 13) {
                        currentIdTipo = newId;
                        logger.info(`[Vigilante] Remapeando solicitud #${req.id_solicitud} de tipo 13 a ${currentIdTipo} (Rel: ${relTipo || 'DETECCIÓN POR ID'})`);
                        // Persist the specialized type back to DB
                        await pool.request()
                            .input('id', sql.Numeric(10, 0), req.id_solicitud)
                            .input('newId', sql.Int, currentIdTipo)
                            .query('UPDATE mae_solicitud SET id_tipo = @newId WHERE id_solicitud = @id');
                    }
                }

                const eventMap = {
                    10: 'AVISO_PROBLEMA_NUEVO',
                    11: 'AVISO_PERDIDO_NUEVO',
                    12: 'AVISO_CANCELACION_NUEVA',
                    13: 'AVISO_CONSULTA_NUEVA',
                    14: 'AVISO_CONSULTA_EQUIPO_NUEVA',
                    15: 'AVISO_CONSULTA_FICHA_NUEVA'
                };
                const eventCode = eventMap[currentIdTipo] || `AVISO_CONSULTA_NUEVA`;
                
                logger.info(`[Vigilante] Procesando notificación para solicitud #${req.id_solicitud} (Tipo Final: ${currentIdTipo})`);

                try {
                    // --- ROBUST RESOLUTION LAYER (Vigilante Edition) ---
                    
                    // 1. Resolve Technician Identity (Fix for ID 466/229 + Generic Sistema)
                    let nombreTecnico = req.solicitante;
                    const isGenericRequester = Number(req.id_solicitante) === 466 || Number(req.id_solicitante) === 229 || req.solicitante === 'Sistema';
                    
                    if (isGenericRequester) {
                        const samplerId = datosJSONObj.id_muestreador || datosJSONObj.muestreador_id || datosJSONObj.idMuestreador || datosJSONObj.id_tecnico || datosJSONObj.idTecnico;
                        if (samplerId) {
                            try {
                                const samplerRes = await pool.request()
                                    .input('sid', sql.Int, Number(samplerId))
                                    .query("SELECT nombre_muestreador FROM mae_muestreador WHERE id_muestreador = @sid");
                                if (samplerRes.recordset.length > 0) {
                                    nombreTecnico = samplerRes.recordset[0].nombre_muestreador;
                                    logger.info(`[Vigilante] Resolved technician name for ID ${samplerId}: ${nombreTecnico}`);
                                }
                            } catch (idErr) { logger.error('[Vigilante] Error resolving technician:', idErr); }
                        }
                        
                        if (nombreTecnico === 'Sistema' || !nombreTecnico) {
                            nombreTecnico = 'Técnico en Terreno (App)';
                        }
                    }

                    // Creada desde ADL SAMPLING: el solicitante es el muestreador (ver utils/solicitanteApp.js)
                    const idDeApp = idMuestreadorDeApp(req, datosJSONObj);
                    if (idDeApp) {
                        try {
                            const r = await pool.request().input('sid', sql.Int, idDeApp)
                                .query('SELECT nombre_muestreador FROM mae_muestreador WHERE id_muestreador = @sid');
                            nombreTecnico = nombreComoMuestreador(r.recordset[0]?.nombre_muestreador) || 'Técnico en Terreno (App)';
                        } catch (idErr) { logger.error('[Vigilante] Error resolving sampler:', idErr); }
                    }

                    let displayReferencia = 'en terreno';

                    // 2. Resolve Equipment (Always force [CODE] format from DB)
                    // Types: 10 (Problema), 11 (Perdido), 13 (Consulta Otro), 14 (Consulta Equipo), 16 (Other hardware)
                    if ([10, 11, 13, 14, 16].includes(currentIdTipo)) {
                        const eqId = datosJSONObj.id_equipo || datosJSONObj.equipo_id || datosJSONObj.idEquipo || datosJSONObj.equipo;
                        if (eqId) {
                            try {
                                const eqRes = await pool.request()
                                    .input('eqId', sql.Int, Number(eqId))
                                    .query("SELECT LTRIM(RTRIM(nombre)) + ' [' + LTRIM(RTRIM(codigo)) + ']' as full_name FROM mae_equipo WHERE id_equipo = @eqId");
                                if (eqRes.recordset.length > 0) {
                                    const eqData = eqRes.recordset[0];
                                    datosJSONObj.nombre_equipo_full = eqData.full_name;
                                    displayReferencia = eqData.full_name;
                                    logger.info(`[Vigilante] Equipment full_name resolved: ${eqData.full_name}`);
                                }
                            } catch (eqErr) { logger.error(`[Vigilante] Error resolving equipment:`, eqErr); }
                        } else {
                            displayReferencia = datosJSONObj.nombre_equipo_full || datosJSONObj.nombre_equipo || 'equipo';
                        }
                    }

                    // 3. Resolve Ficha/Servicio
                    else if ([12, 15].includes(currentIdTipo)) {
                        const correlativo = datosJSONObj.correlativo || datosJSONObj.caso_adlab || datosJSONObj.numero_ficha || datosJSONObj.id_muestreo || '';
                        if (correlativo) {
                            displayReferencia = correlativo;
                        } else {
                            displayReferencia = datosJSONObj.nombre_ficha_full || 'servicio';
                        }
                    }

                    // 4. Standardize Dates (DD-MM-YYYY)
                    const rawDate = datosJSONObj.fecha_extravio || datosJSONObj.fecha_suceso || '';
                    let fechaSuceso = rawDate;
                    if (typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}(\D.*)?$/.test(rawDate)) {
                        const parts = rawDate.split(/\D/);
                        if (parts.length >= 3 && parts[0].length === 4) {
                            fechaSuceso = `${parts[2]}-${parts[1]}-${parts[0]}`;
                        }
                    }

                    // Update DB with resolved data
                    await pool.request()
                        .input('id', sql.Numeric(10, 0), req.id_solicitud)
                        .input('datos', sql.NVarChar(sql.MAX), JSON.stringify(datosJSONObj))
                        .query('UPDATE mae_solicitud SET datos_json = @datos WHERE id_solicitud = @id');

                    // Prepare Date/Time for corporate template (V4)
                    const reqDate = req.fecha_creacion ? new Date(req.fecha_creacion) : new Date();
                    const fechaStr = reqDate.toLocaleDateString('es-CL');
                    const horaStr = reqDate.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hour12: true });

                    // Trigger UNS Trigger Logic (V4: Synchronized placeholders)
                    await unsService.trigger(eventCode, {
                        ...datosJSONObj,
                        datos_json: datosJSONObj, 
                        id_solicitud: req.id_solicitud,
                        id_tipo: currentIdTipo,
                        nombre_tipo: req.nombre_tipo, 
                        TIPO_SOLICITUD: req.nombre_tipo,
                        CORRELATIVO: datosJSONObj.correlativo || datosJSONObj.num_ficha || datosJSONObj.id_muestreo || String(req.id_solicitud),
                        SOLICITANTE: nombreTecnico,
                        USUARIO: nombreTecnico,
                        solicitante: nombreTecnico,
                        nombre_autor: nombreTecnico,
                        usuario_accion: nombreTecnico,
                        FECHA: fechaStr,
                        HORA: horaStr,
                        FECHA_SOLICITUD: `${fechaStr} ${horaStr}`,
                        equipo_nombre: displayReferencia,
                        nombre_equipo_full: displayReferencia,
                        equipo: displayReferencia,
                        ficha_nombre: displayReferencia,
                        fecha_suceso: fechaSuceso,
                        fecha_extravio: fechaSuceso,
                        motivo: req.observaciones || datosJSONObj.motivo || 'N/A',
                        observaciones: req.observaciones,
                        id_usuario_accion: req.id_solicitante,
                    });

                    // Mark as notified so we don't repeat
                    await pool.request()
                        .input('id', sql.Numeric(10, 0), req.id_solicitud)
                        .query('UPDATE mae_solicitud SET notificado_uns = 1 WHERE id_solicitud = @id');
                    
                    logger.info(`[Vigilante] ✅ Notificación enviada para #${req.id_solicitud}`);
                } catch (triggerError) {
                    logger.error(`[Vigilante] ❌ Error notificando #${req.id_solicitud}:`, triggerError);
                }
            }
        } catch (pollError) {
            // Silently log or ignore if DB is down
            if (pollError.message?.includes('ConnectionError') || pollError.message?.includes('deadlock')) {
                logger.debug('[Vigilante] DB unreachable or busy, skipping poll');
            } else {
                logger.error('[Vigilante] Error during polling:', pollError);
            }
        } finally {
            _pollRunning = false;
        }
    };

    // --- 2b. Muestreo Completado Watcher ---
    // Polls App_Ma_Agenda_MUESTREOS for samplings that just finished
    // (id_estadomuestreo = 3, "Ejecutado") and haven't been notified yet.
    // Covers both Puntual (single process) and Compuesta (only fires when
    // the second/retiro process completes), since both end up with
    // id_estadomuestreo = 3 in App_Ma_Agenda_MUESTREOS.
    let _pollMuestreosRunning = false;
    const pollMuestreosCompletados = async () => {
        if (_pollMuestreosRunning) return;
        _pollMuestreosRunning = true;
        try {
            const pool = await getConnection();

            const pending = await pool.request()
                .query(`
                    SELECT TOP 10 a.id_agendamam, a.frecuencia_correlativo
                    FROM App_Ma_Agenda_MUESTREOS a
                    WHERE a.id_estadomuestreo = 3
                      AND (a.notificado_completado = 0 OR a.notificado_completado IS NULL)
                    ORDER BY a.id_agendamam ASC
                `);

            for (const row of pending.recordset) {
                try {
                    await fichaService.notificarMuestreoCompletado(row.frecuencia_correlativo);
                } catch (rowError) {
                    logger.error(`[MuestreoCompletado] Error procesando agenda #${row.id_agendamam}:`, rowError);
                }
            }
        } catch (pollError) {
            if (pollError.message?.includes('ConnectionError') || pollError.message?.includes('deadlock')) {
                logger.debug('[MuestreoCompletado] DB unreachable or busy, skipping poll');
            } else if (pollError.number === 207 && pollError.message?.includes('notificado_completado')) {
                logger.debug('[MuestreoCompletado] Columna notificado_completado pendiente de migración, omitiendo poll');
            } else {
                logger.error('[MuestreoCompletado] Error during polling:', pollError);
            }
        } finally {
            _pollMuestreosRunning = false;
        }
    };

    // --- 2c. Informe Completo Watcher ---
    // Polls App_Ma_Agenda_MUESTREOS for muestreos whose informe_emitido just
    // turned 'S' (trg_App_Ma_Resultados_InformeCompleto lo cierra en cuanto
    // todos sus análisis tienen resultado, sin importar si lo escribió ADL
    // SAMPLING o el laboratorio en ADL ONE) y aún no fueron notificados.
    // Deliberadamente separado del watcher de "Muestreo Completado": ese
    // descarta la fila apenas la notifica una vez (notificado_completado), y
    // el informe puede cerrar mucho después del retiro — este poller sigue
    // revisando la fila hasta que informe_emitido efectivamente pase a 'S'.
    let _pollInformesRunning = false;
    const pollInformesCompletos = async () => {
        if (_pollInformesRunning) return;
        _pollInformesRunning = true;
        try {
            const pool = await getConnection();

            const pending = await pool.request()
                .query(`
                    SELECT TOP 10 a.id_agendamam, a.frecuencia_correlativo
                    FROM App_Ma_Agenda_MUESTREOS a
                    WHERE a.informe_emitido = 'S'
                      AND (a.informe_notificado = 'N' OR a.informe_notificado IS NULL)
                      AND ${SIN_LABORATORIO_PENDIENTE}
                    ORDER BY a.id_agendamam ASC
                `);

            for (const row of pending.recordset) {
                try {
                    await fichaService.notificarInformeCompleto(row.frecuencia_correlativo);
                } catch (rowError) {
                    logger.error(`[InformeCompleto] Error procesando agenda #${row.id_agendamam}:`, rowError);
                }
            }
        } catch (pollError) {
            if (pollError.message?.includes('ConnectionError') || pollError.message?.includes('deadlock')) {
                logger.debug('[InformeCompleto] DB unreachable or busy, skipping poll');
            } else if (pollError.number === 207 && pollError.message?.includes('informe_emitido')) {
                logger.debug('[InformeCompleto] Columnas informe_emitido/informe_notificado pendientes de migración, omitiendo poll');
            } else {
                logger.error('[InformeCompleto] Error during polling:', pollError);
            }
        } finally {
            _pollInformesRunning = false;
        }
    };

    // --- 2d. Folio SII Watcher ---
    // Lee adl_facturacion.dbo.ventas (cross-DB, solo lectura) por cada
    // fac_emision pendiente de folio. Cuando el Sistema de Ventas ya emitió
    // (ventas.nrodoc poblado, nulo=0), cierra la pre-factura sin re-tecleo.
    // Cadencia más relajada que los watchers internos: depende de un
    // sistema externo, no de un trigger propio.
    let _pollFoliosRunning = false;
    const pollFoliosSii = async () => {
        if (_pollFoliosRunning) return;
        _pollFoliosRunning = true;
        try {
            const { cerrados } = await facturacionService.cerrarFoliosPendientes();
            if (cerrados > 0) logger.info(`[FolioSII] ${cerrados} pre-factura(s) cerradas con folio.`);
        } catch (pollError) {
            if (pollError.message?.includes('ConnectionError') || pollError.message?.includes('deadlock')) {
                logger.debug('[FolioSII] DB unreachable or busy, skipping poll');
            } else {
                logger.error('[FolioSII] Error during polling:', pollError);
            }
        } finally {
            _pollFoliosRunning = false;
        }
    };

    // --- 2e. UF diaria (Banco Central vía mindicador.cl) ---
    const actualizarUfDiaria = async () => {
        try {
            const result = await facturacionService.actualizarValorUfHoy();
            if (result.actualizado) logger.info(`[UF] Actualizada a ${result.valor} para ${result.fecha}.`);
        } catch (error) {
            logger.error(`[UF] Error en actualización diaria: ${error.message}`);
        }
    };

    // --- 2f. Cotizaciones vencidas ---
    // Sin esto, una cotización ENVIADA cuya vigencia pasó se queda ahí para
    // siempre: aceptarla ya estaba bloqueado, pero la bandeja seguía diciendo
    // que estaba vigente.
    const expirarCotizaciones = async () => {
        try {
            const r = await facturacionService.expirarCotizacionesVencidas();
            if (r.expiradas > 0) logger.info(`[Cotizaciones] ${r.expiradas} marcada(s) como EXPIRADA.`);
        } catch (error) {
            logger.error(`[Cotizaciones] Error al expirar vencidas: ${error.message}`);
        }
    };

    // --- 3. KPI Analyst Dashboard Automation ---
    const runKpiAgent = async (mode = 'interval') => {
        try {
            await runKpiAnalyst({ mode });
        } catch (error) {
            logger.error(`[KPI Analyst] Error during ${mode} execution:`, error);
        }
    };

    // --- 4. Hoy en Vivo: purga de historial GPS (retención 30 días) ---
    const purgeTrackingHistory = async () => {
        try {
            const pool = await getConnection();
            const result = await pool.request().query(`
                DELETE FROM mam_ubicaciones_tracking
                WHERE creado_en < DATEADD(day, -30, GETDATE())
            `);
            const rowsDeleted = result.rowsAffected?.[0] ?? 0;
            if (rowsDeleted > 0) {
                logger.info(`[Tracking Purge] Eliminadas ${rowsDeleted} posiciones GPS con más de 30 días de antigüedad.`);
            } else {
                logger.info('[Tracking Purge] No hay posiciones antiguas para eliminar.');
            }
        } catch (error) {
            logger.error('[Tracking Purge] Error al purgar historial de ubicaciones:', error);
        }
    };

    // --- Equipos nuevos de un muestreador en sus muestreos ya asignados (cada 10 min; solo agrega lo que falta) ---
    const sincronizarEquiposMuestreos = async () => {
        try {
            const r = await fichaService.sincronizarEquiposMuestreo();
            if (r.agregados > 0) logger.info(`[EQUIPOS] Sincronización periódica: ${r.agregados} equipos agregados.`);
        } catch (error) {
            logger.error('[EQUIPOS] Error en la sincronización periódica:', error);
        }
    };

    // --- Quejas y apelaciones cerradas en ADLWeb → archivo de ADL-One (cada 15 min; solo copia lo nuevo o cambiado) ---
    const archivarQuejasCerradas = async () => {
        try {
            await calidadArchivoService.sincronizar();
        } catch (error) {
            logger.error('[Archivo quejas] Error en la copia periódica:', error);
        }
    };

    // --- Startup Execution ---
    setTimeout(() => {
        archivarQuejasCerradas();
        runDailyCheck();
        pollNewRequests();
        pollMuestreosCompletados();
        pollInformesCompletos();
        pollFoliosSii();
        purgeTrackingHistory();
        actualizarUfDiaria();
        expirarCotizaciones();
        sincronizarEquiposMuestreos();
    }, 10000);

    setTimeout(() => {
        runKpiAgent('startup');
    }, kpiAnalystConfig.orchestration.startupDelayMs);

    // --- Active Loops ---
    // Every 24 hours
    setInterval(runDailyCheck, 24 * 60 * 60 * 1000);

    // Every 24 hours (Tracking history purge — retention: 30 days)
    setInterval(purgeTrackingHistory, 24 * 60 * 60 * 1000);

    // Cada hora (UF diaria — Banco Central). Antes corría cada 24 h contadas desde que arrancó el
    // servidor: la UF del día quedaba sin registrar hasta esa hora, o todo el día si mindicador.cl
    // fallaba en ese único intento. Es idempotente: si la de hoy ya está, no hace nada.
    setInterval(actualizarUfDiaria, 60 * 60 * 1000);

    // Every 24 hours (Cotizaciones cuya vigencia venció)
    setInterval(expirarCotizaciones, 24 * 60 * 60 * 1000);

    // Cada 10 minutos (equipos nuevos de los muestreadores en sus muestreos asignados)
    setInterval(sincronizarEquiposMuestreos, 10 * 60 * 1000);

    // Cada 15 minutos (quejas y apelaciones cerradas en ADLWeb → archivo de ADL-One)
    setInterval(archivarQuejasCerradas, 15 * 60 * 1000);

    // Every 20 seconds (Vigilante poll)
    setInterval(pollNewRequests, 20 * 1000);

    // Cancelaciones hechas desde ADL SAMPLING: correo informativo
    setInterval(avisarCancelaciones, 20 * 1000);

    // Every 20 seconds (Muestreo Completado watcher)
    setInterval(pollMuestreosCompletados, 20 * 1000);

    // Every 20 seconds (Informe Completo watcher)
    setInterval(pollInformesCompletos, 20 * 1000);

    // Every 60 seconds (Folio SII watcher — depende de sistema externo)
    setInterval(pollFoliosSii, 60 * 1000);

    // KPI analyst interval execution
    setInterval(() => {
        runKpiAgent('interval');
    }, kpiAnalystConfig.orchestration.refreshIntervalMs);

    logger.info('Scheduler initialized: Daily check, URS Watcher, Muestreo Completado Watcher, Informe Completo Watcher, Folio SII Watcher, Tracking Purge, and KPI Analyst active.');
};
