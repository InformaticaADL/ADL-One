import { sqlAnulacionPendiente } from '../utils/detalleAnulacion.js';
import { registrarCancelacion } from './cancelaciones.service.js';
import { comoAvisoDePunto } from '../utils/registroDelPunto.js';
import { detalleDeVisitaCompletada } from '../utils/visitaCompletada.js';
import { SIN_LABORATORIO_PENDIENTE } from '../utils/informeCompleto.js';
import sql from '../config/database.js';
import { modoOiDePrograma, repartirOi } from '../utils/modoOi.js';
import { getConnection } from '../config/database.js';
import logger from '../utils/logger.js';
import notificationService from './notification.service.js';
import auditService from './audit.service.js';
import unsService from './uns.service.js';
import gemUsuariosService, { ROL_GEM } from './gemUsuarios.service.js';
import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit-table';
import ExcelJS from 'exceljs';
import { getTransporter } from '../config/mailer.js';
import { ubicacionDesdeUtm, formatearCoordenadasUtm } from '../utils/utm.js';
import { resolverGoogleMapsLink } from '../utils/resolverGoogleMapsLink.js';
import { sqlAnalisisVigentes, sqlQuitarSobrantes, muestreoSinEmpezar, tieneCopiaDeAnalisis, sqlMuestreosDeLaFicha, sqlBorrarCopiaSinResultado, sqlInsertarVigentes } from '../utils/analisisDelMuestreo.js';
import { sumarIndicacion, completarHistorial, LARGO_INDICACION } from '../utils/indicacionMuestreador.js';

// Columnas observaciones_jefaturatecnica y observaciones_coordinador.
const LARGO_OBSERVACION = 1000;
import { SQL_VERSION_OI } from '../utils/informeLab.js';
import { filaVigente, textoCambioFrecuencia, ESTADO_QUITADO, quitadoPorFrecuencia, sqlNoQuitado } from '../utils/frecuenciaAgenda.js';

class FichaIngresoService {

    // Si la ficha trae coordenadas UTM pero no se pudo sacar una ubicación (no hay enlace de Google Maps, o no se pudo leer), se calcula la latitud y
    // la longitud desde las UTM y, si la referencia está vacía, se deja el enlace de Google Maps generado: así la ficha queda lista para armar rutas.
    // Un enlace de Google Maps escrito por el usuario nunca se pisa. Modifica `ant`.
    _completarUbicacion(ant) {
        if (!ant || (ant.ubicacion_lat !== null && ant.ubicacion_lat !== undefined && ant.ubicacion_lon !== null && ant.ubicacion_lon !== undefined)) return;
        const u = ubicacionDesdeUtm({ zona: ant.zona, utmNorte: ant.utmNorte, utmEste: ant.utmEste });
        if (!u) return;
        ant.ubicacion_lat = Number(u.lat.toFixed(7));
        ant.ubicacion_lon = Number(u.lon.toFixed(7));
        if (!String(ant.refGoogle || '').trim()) ant.refGoogle = u.enlace;
    }

    async getFichaContextForNotification(idFicha, usuario, accionText, poolOrTransaction) {
        try {
            const dbReq = new sql.Request(poolOrTransaction);
            dbReq.input('idF', sql.Numeric(10, 0), idFicha);
            const res = await dbReq.query(`
                SELECT 
                    f.tipo_fichaingresoservicio as tipo_ficha,
                    l.nombre_lugaranalisis as base_operaciones,
                    c.nombre_empresa as empresa_facturar,
                    es.nombre_empresaservicios as empresa_servicio,
                    cen.nombre_centro as fuente_emisora,
                    f.ma_punto_muestreo as punto_muestreo,
                    obj.nombre_objetivomuestreo_ma as objetivo_muestreo,
                    f.observaciones_comercial,
                    f.observaciones_jefaturatecnica,
                    f.observaciones_coordinador
                FROM App_Ma_FichaIngresoServicio_ENC f
                LEFT JOIN mae_lugaranalisis l ON f.id_lugaranalisis = l.id_lugaranalisis
                LEFT JOIN mae_empresa c ON f.id_empresa = c.id_empresa
                LEFT JOIN mae_empresaservicios es ON f.id_empresaservicio = es.id_empresaservicio
                LEFT JOIN mae_centro cen ON f.id_centro = cen.id_centro
                LEFT JOIN mae_objetivomuestreo_ma obj ON f.id_objetivomuestreo_ma = obj.id_objetivomuestreo_ma
                WHERE f.id_fichaingresoservicio = @idF
            `);
            
            const data = res.recordset[0] || {};

            // Si la ficha es un punto de una visita, los avisos y correos hablan de la VISITA (centro y cantidad de puntos), no de una ficha suelta.
            let puntosVisita = [];
            try {
                const g = await new sql.Request(poolOrTransaction).input('idF2', sql.Numeric(10, 0), idFicha).query(`
                    SELECT e.ma_punto_muestreo AS punto
                    FROM App_Ma_GrupoMuestreo_Ficha gf
                    JOIN App_Ma_FichaIngresoServicio_ENC e ON e.id_fichaingresoservicio = gf.id_fichaingresoservicio
                    WHERE gf.id_grupo = (SELECT TOP 1 id_grupo FROM App_Ma_GrupoMuestreo_Ficha WHERE id_fichaingresoservicio = @idF2)
                    ORDER BY gf.orden, gf.id_fichaingresoservicio`);
                puntosVisita = g.recordset.map((r) => String(r.punto || '').trim()).filter(Boolean);
            } catch (e) { /* sin grupo: se avisa como ficha suelta */ }
            const esVisita = puntosVisita.length > 1;
            const centro = String(data.fuente_emisora || 'Sin centro').trim();
            
            // Determinar observacion más reciente (simplificado, o puedes pasarla como param)
            
            const now = new Date();
            return {
                // Cómo se llama el registro en textos y correos: «Visita «Edwards» (6 puntos)» o «Ficha #1081»
                TIPO_REGISTRO: esVisita ? 'Visita' : 'Ficha',
                TIPO_REGISTRO_MIN: esVisita ? 'visita' : 'ficha',
                REGISTRO: esVisita ? `«${centro}» (${puntosVisita.length} puntos)` : `#${idFicha}`,
                LISTA_PUNTOS_VISITA: esVisita ? puntosVisita.join(', ') : '',
                PUNTO_FICHA: esVisita ? '' : String(data.punto_muestreo || puntosVisita[0] || '').trim(),
                PUNTO_PROPIO: String(data.punto_muestreo || '').trim(), // el punto de ESTA ficha, sea o no parte de una visita
                CORRELATIVO: String(idFicha),
                ID_FICHA: String(idFicha),
                ACCION_AREA: accionText,
                TIPO_FICHA_INFO: `Monitoreo Agua/Ril - ${data.tipo_ficha || 'No definido'}`,
                BASE_OPERACIONES: data.base_operaciones || 'No aplica',
                EMPRESA_FACTURAR: data.empresa_facturar || 'No aplica',
                EMPRESA_SERVICIO: data.empresa_servicio || 'No aplica',
                FUENTE_EMISORA: data.fuente_emisora || 'No aplica',
                OBJETIVO_MUESTREO: data.objetivo_muestreo || 'No aplica',
                USUARIO: usuario || 'Sistema',
                FECHA: now.toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' }),
                HORA: now.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
            };
        } catch (error) {
            logger.error('Error fetching ficha context for notification:', error);
            // Fallback context
            const now = new Date();
            return {
                TIPO_REGISTRO: 'Ficha',
                TIPO_REGISTRO_MIN: 'ficha',
                REGISTRO: `#${idFicha}`,
                LISTA_PUNTOS_VISITA: '',
                PUNTO_FICHA: '',
                CORRELATIVO: String(idFicha),
                ID_FICHA: String(idFicha),
                ACCION_AREA: accionText,
                TIPO_FICHA_INFO: 'Monitoreo Agua/Ril - Desconocido',
                BASE_OPERACIONES: 'Desconocido',
                EMPRESA_FACTURAR: 'Desconocido',
                EMPRESA_SERVICIO: 'Desconocido',
                FUENTE_EMISORA: 'Desconocido',
                OBJETIVO_MUESTREO: 'Desconocido',
                USUARIO: usuario || 'Sistema',
                FECHA: now.toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' }),
                HORA: now.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
            };
        }
    }

    /**
     * Construye y dispara la notificación FICHA_MUESTREO_COMPLETADO para una
     * fila de App_Ma_Agenda_MUESTREOS identificada por su frecuencia_correlativo,
     * si todavía no fue notificada. Reutilizada tanto por el endpoint interno
     * (aviso inmediato desde api-app-mam) como por el poller de respaldo
     * (scheduler.js) — es la única lógica que sabe armar este contexto, para
     * no duplicarla entre ambos caminos.
     *
     * Nota: el SELECT y el UPDATE no van en una transacción, así que si el
     * endpoint y el poller leen la misma fila casi al mismo tiempo, ambos
     * podrían notificarla (riesgo ya aceptado, igual al que tenía el poller
     * original antes de este refactor — solo se amplía levemente al haber
     * ahora dos llamadores concurrentes en vez de uno).
     *
     * @param {string} frecuenciaCorrelativo
     * @returns {Promise<{notificado: boolean, motivo?: string}>}
     */
    async notificarMuestreoCompletado(frecuenciaCorrelativo) {
        const pool = await getConnection();

        const pending = await pool.request()
            .input('frecuencia', sql.VarChar(50), frecuenciaCorrelativo)
            .query(`
                SELECT TOP 1
                    a.id_agendamam,
                    a.id_fichaingresoservicio,
                    a.frecuencia_correlativo,
                    e.id_usuario as id_usuario_propietario,
                    e.fichaingresoservicio as correlativo_txt,
                    COALESCE(m2.nombre_muestreador, m1.nombre_muestreador) as nombre_muestreador,
                    (SELECT COUNT(*)
                     FROM App_Ma_Agenda_MUESTREOS a2
                     WHERE a2.id_fichaingresoservicio = a.id_fichaingresoservicio
                       AND (a2.estado_caso IS NULL OR a2.estado_caso != 'CANCELADO')) as total_servicios
                FROM App_Ma_Agenda_MUESTREOS a
                INNER JOIN App_Ma_FichaIngresoServicio_ENC e ON e.id_fichaingresoservicio = a.id_fichaingresoservicio
                LEFT JOIN mae_muestreador m1 ON a.id_muestreador = m1.id_muestreador
                LEFT JOIN mae_muestreador m2 ON a.id_muestreador2 = m2.id_muestreador
                WHERE a.frecuencia_correlativo = @frecuencia
                  AND a.id_estadomuestreo = 3
                  AND (a.notificado_completado = 0 OR a.notificado_completado IS NULL)
            `);

        if (pending.recordset.length === 0) {
            return { notificado: false, motivo: 'No encontrado, no está completo, o ya fue notificado.' };
        }

        const row = pending.recordset[0];

        // Visita con varios puntos (grupo): un solo aviso por visita, cuando completa el último punto.
        // Los puntos hermanos son las otras fichas del grupo con el mismo número de servicio (Y de "X-Y-Estado-Z").
        let hermanosIds = [];
        try {
            const numServ = (row.frecuencia_correlativo || '').split('-')[1];
            const peers = await pool.request()
                .input('f', sql.Numeric(10, 0), row.id_fichaingresoservicio)
                .query(`
                    SELECT a.id_agendamam, a.frecuencia_correlativo, a.id_estadomuestreo, a.estado_caso, a.notificado_completado
                    FROM App_Ma_GrupoMuestreo_Ficha gf
                    INNER JOIN App_Ma_GrupoMuestreo_Ficha gh ON gh.id_grupo = gf.id_grupo AND gh.id_fichaingresoservicio <> gf.id_fichaingresoservicio
                    INNER JOIN App_Ma_Agenda_MUESTREOS a ON a.id_fichaingresoservicio = gh.id_fichaingresoservicio
                    WHERE gf.id_fichaingresoservicio = @f`);
            const mismos = peers.recordset.filter(p =>
                (p.frecuencia_correlativo || '').split('-')[1] === numServ && p.estado_caso !== 'CANCELADO');
            if (mismos.some(p => p.id_estadomuestreo !== 3)) {
                return { notificado: false, motivo: 'Visita con varios puntos: faltan puntos por completar.' };
            }
            hermanosIds = mismos.filter(p => !p.notificado_completado).map(p => p.id_agendamam);
        } catch (e) {
            logger.error('[MuestreoCompletado] No se pudo revisar el grupo de la visita; se notifica el punto solo:', e);
        }

        try {
            const baseContext = await this.getFichaContextForNotification(
                row.id_fichaingresoservicio,
                row.nombre_muestreador || 'Muestreador',
                'Muestreo Completado',
                pool
            );

            // El correlativo "X-Y-Estado-Z" codifica el numero de servicio (Y) dentro de la ficha (X)
            const correlativoParts = (row.frecuencia_correlativo || '').split('-');
            const numeroServicio = correlativoParts.length >= 2 ? correlativoParts[1] : '1';

            // Detalle de los puntos de la visita (o del único punto): si no se puede leer, el aviso sale igual sin él
            let detalle = {};
            try {
                const filas = (await pool.request().input('f', sql.Numeric(10, 0), row.id_fichaingresoservicio).query(`
                    SELECT a.id_fichaingresoservicio AS ficha, a.frecuencia_correlativo, a.estado_caso, a.motivo_cancelacion, gf.orden, e.ma_punto_muestreo AS punto,
                        CONVERT(varchar(10), a.ma_muestreo_fechai, 103) AS fecha_inicio, a.ma_muestreo_horai AS hora_inicio,
                        CONVERT(varchar(10), a.ma_muestreo_fechat, 103) AS fecha_termino, a.ma_muestreo_horat AS hora_termino,
                        m.nombre_muestreador AS muestreador, s.nombre_muestreador AS supervisor,
                        ISNULL(NULLIF(a.nombre_observadorterreno_retiro, ''), a.nombre_observadorterreno) AS observador,
                        ISNULL(NULLIF(a.cargo_observadorterreno_retiro, ''), a.cargo_observadorterreno) AS cargo_observador
                    FROM App_Ma_Agenda_MUESTREOS a
                    INNER JOIN App_Ma_FichaIngresoServicio_ENC e ON e.id_fichaingresoservicio = a.id_fichaingresoservicio
                    LEFT JOIN App_Ma_GrupoMuestreo_Ficha gf ON gf.id_fichaingresoservicio = a.id_fichaingresoservicio
                    LEFT JOIN mae_muestreador m ON m.id_muestreador = ISNULL(NULLIF(a.id_muestreador2, 0), a.id_muestreador)
                    LEFT JOIN mae_muestreador s ON s.id_muestreador = ISNULL(NULLIF(a.id_supervisor_retiro, 0), a.id_supervisor)
                    WHERE a.id_fichaingresoservicio = @f
                       OR a.id_fichaingresoservicio IN (SELECT gh.id_fichaingresoservicio FROM App_Ma_GrupoMuestreo_Ficha gg
                            INNER JOIN App_Ma_GrupoMuestreo_Ficha gh ON gh.id_grupo = gg.id_grupo WHERE gg.id_fichaingresoservicio = @f)`)).recordset;
                detalle = detalleDeVisitaCompletada(filas, numeroServicio);
            } catch (e) {
                logger.warn(`[MuestreoCompletado] Sin detalle de puntos para la ficha ${row.id_fichaingresoservicio}: ${e.message}`);
            }

            await unsService.trigger('FICHA_MUESTREO_COMPLETADO', {
                ...baseContext,
                ...detalle,
                correlativo: (row.correlativo_txt || String(row.id_fichaingresoservicio)).trim(),
                numero_servicio: numeroServicio,
                total_servicios: row.total_servicios || 1,
                id_usuario_propietario: row.id_usuario_propietario,
                id_usuario_accion: 0,
            });

            logger.info(`[MuestreoCompletado] Notificación enviada para agenda #${row.id_agendamam}`);
        } catch (triggerError) {
            logger.error(`[MuestreoCompletado] Error notificando agenda #${row.id_agendamam}:`, triggerError);
        }

        // Se marca como notificado incluso si el trigger falló, para no reintentar
        // en bucle sobre una fila que falla de forma permanente (mismo criterio
        // que ya usaba el poller antes de este refactor).
        await pool.request()
            .input('id', sql.Numeric(10, 0), row.id_agendamam)
            .query('UPDATE App_Ma_Agenda_MUESTREOS SET notificado_completado = 1 WHERE id_agendamam = @id');

        // Marca también los demás puntos de la visita para que el poller no los avise de nuevo.
        for (const idH of hermanosIds) {
            await pool.request()
                .input('id', sql.Numeric(10, 0), idH)
                .query('UPDATE App_Ma_Agenda_MUESTREOS SET notificado_completado = 1 WHERE id_agendamam = @id');
        }

        return { notificado: true };
    }

    /**
     * Construye y dispara FICHA_INFORME_COMPLETO para un muestreo cuyo
     * informe_emitido pasó a 'S' (lo cierra trg_App_Ma_Resultados_InformeCompleto
     * en cuanto todos sus análisis tienen resultado). Deliberadamente
     * independiente de notificarMuestreoCompletado / notificado_completado:
     * el informe puede cerrar mucho después del retiro (cuando el laboratorio
     * termina de cargar resultados), así que necesita su propio poller que no
     * descarte la fila hasta que el informe efectivamente cierre.
     *
     * Si además esto deja CERRADO EL CICLO COMPLETO de la ficha (todas sus
     * frecuencias con informe_emitido='S' o canceladas — lo detecta el mismo
     * trigger subiendo id_validaciontecnica a 8), dispara también
     * FICHA_CICLO_FINALIZADO una sola vez por ficha.
     *
     * @param {string} frecuenciaCorrelativo
     * @returns {Promise<{notificado: boolean, motivo?: string}>}
     */
    async notificarInformeCompleto(frecuenciaCorrelativo) {
        const pool = await getConnection();

        const pending = await pool.request()
            .input('frecuencia', sql.VarChar(50), frecuenciaCorrelativo)
            .query(`
                SELECT TOP 1
                    a.id_agendamam,
                    a.id_fichaingresoservicio,
                    a.frecuencia_correlativo,
                    e.id_usuario as id_usuario_propietario,
                    e.fichaingresoservicio as correlativo_txt,
                    e.id_validaciontecnica,
                    e.ciclo_notificado
                FROM App_Ma_Agenda_MUESTREOS a
                INNER JOIN App_Ma_FichaIngresoServicio_ENC e ON e.id_fichaingresoservicio = a.id_fichaingresoservicio
                WHERE a.frecuencia_correlativo = @frecuencia
                  AND a.informe_emitido = 'S'
                  AND (a.informe_notificado = 'N' OR a.informe_notificado IS NULL)
                  AND ${SIN_LABORATORIO_PENDIENTE}
            `);

        if (pending.recordset.length === 0) {
            return { notificado: false, motivo: 'No encontrado, informe no cerrado, o ya fue notificado.' };
        }

        const row = pending.recordset[0];

        try {
            const delaFicha = await this.getFichaContextForNotification(
                row.id_fichaingresoservicio,
                'Sistema',
                'Informe Completo',
                pool
            );
            // Informe completo y ciclo finalizado son de ESTA ficha: se nombra su punto, no la visita completa
            const baseContext = comoAvisoDePunto(delaFicha, delaFicha.PUNTO_PROPIO);

            await unsService.trigger('FICHA_INFORME_COMPLETO', {
                ...baseContext,
                correlativo: (row.correlativo_txt || String(row.id_fichaingresoservicio)).trim(),
                id_usuario_propietario: row.id_usuario_propietario,
                id_usuario_accion: 0,
            });

            logger.info(`[InformeCompleto] Notificación enviada para agenda #${row.id_agendamam}`);

            // Si el trigger ya cerró el ciclo completo de la ficha (id_validaciontecnica=8),
            // avisar una sola vez, controlado por ciclo_notificado.
            const pendientesDeLaFicha = (await pool.request().input('idFicha', sql.Numeric(10, 0), row.id_fichaingresoservicio).query(`
                SELECT COUNT(*) AS n FROM App_Ma_Agenda_MUESTREOS a
                WHERE a.id_fichaingresoservicio = @idFicha AND ISNULL(a.estado_caso, '') NOT IN ('CANCELADO', 'ANULADA') AND NOT (${SIN_LABORATORIO_PENDIENTE})`)).recordset[0].n;
            if (row.id_validaciontecnica === 8 && row.ciclo_notificado !== 'S' && pendientesDeLaFicha === 0) {
                await unsService.trigger('FICHA_CICLO_FINALIZADO', {
                    ...baseContext,
                    correlativo: (row.correlativo_txt || String(row.id_fichaingresoservicio)).trim(),
                    id_usuario_propietario: row.id_usuario_propietario,
                    id_usuario_accion: 0,
                });
                await pool.request()
                    .input('idFicha', sql.Numeric(10, 0), row.id_fichaingresoservicio)
                    .query("UPDATE App_Ma_FichaIngresoServicio_ENC SET ciclo_notificado = 'S' WHERE id_fichaingresoservicio = @idFicha");
                logger.info(`[CicloFinalizado] Notificación enviada para ficha #${row.id_fichaingresoservicio}`);
            }
        } catch (triggerError) {
            logger.error(`[InformeCompleto] Error notificando agenda #${row.id_agendamam}:`, triggerError);
        }

        // Se marca como notificado incluso si el trigger falló, mismo criterio
        // que notificarMuestreoCompletado (evita reintentar en bucle una fila
        // que falla de forma permanente).
        await pool.request()
            .input('id', sql.Numeric(10, 0), row.id_agendamam)
            .query("UPDATE App_Ma_Agenda_MUESTREOS SET informe_notificado = 'S' WHERE id_agendamam = @id");

        return { notificado: true };
    }

    /**
     * Carga (cacheada) TODAS las combinaciones normativa/tabla donde existen los
     * análisis de terreno pH y Temperatura, con sus límites y errores. La
     * normativa/tabla ya NO es fija: el usuario elige (form manual) o se hereda
     * de la ficha (carga masiva). Devuelve { combos, directaId, directaNombre }.
     */
    async _loadTerrenoCombos() {
        if (FichaIngresoService._terrenoCombosCache) return FichaIngresoService._terrenoCombosCache;
        const norm = (s) => String(s || '')
            .normalize('NFD').replace(/[̀-ͯ]/g, '')
            .toUpperCase().replace(/N[°º]/g, ' ').replace(/[.°º]/g, ' ')
            .replace(/\s+/g, ' ').trim();
        const pool = await getConnection();

        const res = await pool.request().query(`
            SELECT LTRIM(RTRIM(t.nombre_tecnica)) AS tecnica, t.id_tecnica,
                   n.id_normativa, n.nombre_normativa,
                   nr.id_normativareferencia, nr.nombre_normativareferencia,
                   ra.id_referenciaanalisis, ra.limitemax_d, ra.limitemax_h,
                   ra.llevaerror, ra.error_min, ra.error_max
            FROM App_Ma_ReferenciaAnalisis ra
            JOIN mae_tecnica t ON ra.id_tecnica = t.id_tecnica
            JOIN mae_normativareferencia nr ON ra.id_normativareferencia = nr.id_normativareferencia
            JOIN mae_Normativa n ON nr.id_normativa = n.id_normativa
            WHERE LTRIM(RTRIM(t.nombre_tecnica)) IN ('pH','Temperatura')
            ORDER BY t.nombre_tecnica, n.nombre_normativa, nr.nombre_normativareferencia
        `).catch((e) => { logger.warn('[DefaultAnalyses] combos query failed: ' + e.message); return { recordset: [] }; });

        const teRes = await pool.request().execute('Maestro_Tipoentrega').catch(() => ({ recordset: [] }));
        const directa = teRes.recordset
            .map(r => ({ id: r.id_tipoentrega || r.id, nombre: (r.nombre_tipoentrega || r.nombre || '').trim() }))
            .find(t => norm(t.nombre).includes('DIRECTA'));

        const combos = res.recordset.map(r => ({
            tecnica: r.tecnica, id_tecnica: r.id_tecnica,
            id_normativa: r.id_normativa, nombre_normativa: (r.nombre_normativa || '').trim(),
            id_normativareferencia: r.id_normativareferencia, nombre_normativareferencia: (r.nombre_normativareferencia || '').trim(),
            id_referenciaanalisis: r.id_referenciaanalisis,
            limitemax_d: r.limitemax_d, limitemax_h: r.limitemax_h,
            llevaerror: r.llevaerror || 'N', error_min: r.error_min, error_max: r.error_max
        }));
        FichaIngresoService._terrenoCombosCache = { combos, directaId: directa?.id || 0, directaNombre: directa?.nombre || 'Directa' };
        return FichaIngresoService._terrenoCombosCache;
    }

    _terrenoBaseRow(tecnica, opciones, directaId, directaNombre) {
        return {
            _fijo: true, _fijoTecnica: tecnica,
            nombre_tecnica: tecnica,
            tipo_analisis: 'Terreno',
            uf_individual: 0,
            // Sin selección de normativa/tabla → sin límites hasta que el usuario elija
            id_tecnica: null, id_referenciaanalisis: null,
            id_normativa: null, nombre_normativa: '',
            id_normativareferencia: null, nombre_normativareferencia: '',
            limitemax_d: null, limitemax_h: null, llevaerror: 'N', error_min: null, error_max: null,
            id_laboratorioensayo: 0, nombre_laboratorioensayo: '',
            id_laboratorioensayo_2: 0, nombre_laboratorioensayo_2: '',
            id_tipoentrega: directaId, nombre_tipoentrega: directaNombre,
            id_transporte: 0,
            resultado_fecha: '  /  /    ',
            opciones
        };
    }

    /**
     * Form manual: pH y Temperatura pre-agregados SIN normativa fija, cada uno
     * con su lista de `opciones` (normativa/tabla + límites/errores) para elegir.
     */
    async getDefaultTerrenoAnalyses() {
        try {
            const { combos, directaId, directaNombre } = await this._loadTerrenoCombos();
            if (!combos.length) { logger.warn('[DefaultAnalyses] Sin combinaciones pH/Temperatura'); return []; }
            const optsOf = (tec) => combos
                .filter(c => c.tecnica.toLowerCase() === tec.toLowerCase())
                .map(c => ({
                    id_referenciaanalisis: c.id_referenciaanalisis, id_tecnica: c.id_tecnica,
                    id_normativa: c.id_normativa, nombre_normativa: c.nombre_normativa,
                    id_normativareferencia: c.id_normativareferencia, nombre_normativareferencia: c.nombre_normativareferencia,
                    limitemax_d: c.limitemax_d, limitemax_h: c.limitemax_h,
                    llevaerror: c.llevaerror, error_min: c.error_min, error_max: c.error_max
                }));
            const out = [];
            const phOpts = optsOf('pH');
            const tempOpts = optsOf('Temperatura');
            if (phOpts.length) out.push(this._terrenoBaseRow('pH', phOpts, directaId, directaNombre));
            if (tempOpts.length) out.push(this._terrenoBaseRow('Temperatura', tempOpts, directaId, directaNombre));
            logger.info(`[DefaultAnalyses] pH(${phOpts.length} opciones) + Temperatura(${tempOpts.length} opciones)`);
            return out;
        } catch (e) {
            logger.error('[DefaultAnalyses] Error:', e);
            return [];
        }
    }

    /**
     * Carga masiva: pH/Temperatura resueltos a una normativa/tabla concreta
     * (la de la ficha). Solo devuelve los que existen en esa tabla.
     */
    async resolveTerrenoAnalysesForRef(idNormativaReferencia) {
        if (!idNormativaReferencia) return [];
        try {
            const { combos, directaId, directaNombre } = await this._loadTerrenoCombos();
            const rows = [];
            for (const tec of ['pH', 'Temperatura']) {
                const c = combos.find(x => x.tecnica.toLowerCase() === tec.toLowerCase()
                    && String(x.id_normativareferencia) === String(idNormativaReferencia));
                if (!c) continue;
                rows.push({
                    _fijo: true, nombre_tecnica: c.tecnica, id_tecnica: c.id_tecnica,
                    id_referenciaanalisis: c.id_referenciaanalisis,
                    id_normativa: c.id_normativa, nombre_normativa: c.nombre_normativa,
                    id_normativareferencia: c.id_normativareferencia, nombre_normativareferencia: c.nombre_normativareferencia,
                    limitemax_d: c.limitemax_d, limitemax_h: c.limitemax_h,
                    llevaerror: c.llevaerror, error_min: c.error_min, error_max: c.error_max,
                    tipo_analisis: 'Terreno', uf_individual: 0,
                    id_laboratorioensayo: 0, id_laboratorioensayo_2: 0,
                    id_tipoentrega: directaId, nombre_tipoentrega: directaNombre, id_transporte: 0
                });
            }
            return rows;
        } catch (e) {
            logger.warn('[DefaultAnalyses] resolveTerrenoAnalysesForRef error: ' + e.message);
            return [];
        }
    }

    // opts.transaction: transacción de quien llama (grupo de puntos). Si viene, ni se abre ni se confirma acá, y el
    //   resultado trae despuesDeConfirmar() con la notificación y la auditoría, que se ejecutan tras confirmar.
    // opts.sinNotificar: no avisa de esta ficha (en un grupo se avisa una sola vez, desde la primera).
    async createFicha(data, opts = {}) {
        // data structure: { antecedentes: {}, analisis: [], observaciones: "", user: { id: 1 } }
        const pool = await getConnection();
        const externa = !!opts.transaction;
        const transaction = opts.transaction || new sql.Transaction(pool);

        try {
            if (!externa) await transaction.begin();
            logger.info('Transaction started for createFicha');

            // 1. Generar ID Ficha (Manual MAX+1 logic from FoxPro)
            logger.debug('Generando nuevo ID de Ficha...');
            const requestCheck = new sql.Request(transaction);
            const idResult = await requestCheck.query('SELECT ISNULL(MAX(id_fichaingresoservicio), 0) + 1 as NewId FROM App_Ma_FichaIngresoServicio_ENC WITH (UPDLOCK, HOLDLOCK)');
            const newId = idResult.recordset[0].NewId;
            const fechaHoy = new Date(); // Use server time
            logger.info(`Nuevo ID generado: ${newId}`);

            // 2. Insertar Encabezado (ENC)
            logger.debug('Preparando insert Encabezado...');
            const requestEnc = new sql.Request(transaction);

            // Map antecedente fields
            const ant = data.antecedentes || {};
            this._completarUbicacion(ant);
            const obs = data.observaciones || '';
            // Costo Operativo: SIEMPRE se persiste como una fila adicional en DET
            // con tipo_analisis = 'CostoOperativo'. Si no aplica, uf_individual = 0
            // (el frontend lo mostrará como "No aplica").
            const co = data.costoOperativo || { activo: false, uf: 0 };
            const userId = data.user ? (data.user.id_usuario || data.user.id || 1) : 1;

            // AUTO-APROBACIÓN (solo carga masiva): la ficha nace ya aprobada por
            // Área Técnica y Área Coordinación, entrando directo a PROGRAMACIÓN
            // (id_validaciontecnica = 6). En creación manual sigue el flujo normal
            // (id_validaciontecnica = 3 → Pendiente Técnica).
            const autoAprobar = data.autoAprobar === true;
            const idValidacionTecnica = autoAprobar ? 6 : 3;
            const estadoFichaInicial = autoAprobar ? 'PENDIENTE PROGRAMACIÓN' : 'PENDIENTE TÉCNICA';

            // Helper for empty strings/nulls
            const val = (v) => v === undefined || v === null || v === '' ? null : v;
            const valStr = (v, len) => {
                if (v === 'No Aplica' || v === 'No aplica') return 'No Aplica';
                const vres = val(v); return vres !== null ? String(v).substring(0, len) : null;
            };
            const valNum = (v) => {
                if (v === 'No Aplica' || v === 'No aplica') return 0;
                const vres = val(v); return vres !== null ? Number(v) : null;
            };

            // Construct Instrumento Ambiental string (F-01f)
            let instrumento = null;
            if (ant.selectedInstrumento && ant.selectedInstrumento !== 'No aplica') {
                const sel = String(ant.selectedInstrumento).trim();
                const nro = (ant.nroInstrumento || '').toString().trim();
                const anio = (ant.anioInstrumento || '').toString().trim();
                // Si el instrumento es "Otro", el usuario puso el texto completo en nroInstrumento → no prefijar.
                if (sel.toLowerCase() === 'otro') {
                    instrumento = nro || sel;
                } else if (!nro && !anio) {
                    instrumento = sel;
                } else if (!anio) {
                    instrumento = `${sel} ${nro}`;
                } else if (!nro) {
                    instrumento = `${sel} /${anio}`;
                } else {
                    instrumento = `${sel} ${nro}/${anio}`;
                }
            } else if (ant.selectedInstrumento === 'No aplica') {
                instrumento = 'No aplica';
            }

            // Construct Coordinates
            let coordenadas = null;
            if (ant.zona && ant.zona !== 'No aplica') {
                coordenadas = (String(ant.utmNorte || '').trim() || String(ant.utmEste || '').trim()) ? `${ant.zona} UTM ${ant.utmNorte || ''}E ${ant.utmEste || ''}S` : ant.zona; // sin coordenadas: solo la zona
            } else if (ant.zona === 'No aplica') {
                coordenadas = 'No aplica';
            }

            // Log payload for debugging
            logger.debug('Encabezado Payload:', JSON.stringify({
                id: newId,
                tipo_ficha: ant.tipoMonitoreo,
                id_usuario: userId
            }));

            requestEnc.input('id', sql.Numeric(10, 0), newId);
            requestEnc.input('tipo_ficha', sql.VarChar(20), valStr(ant.tipoMonitoreo, 20));
            requestEnc.input('ficha_txt', sql.VarChar(20), String(newId));
            requestEnc.input('id_lugaranalisis', sql.Numeric(10, 0), valNum(ant.selectedLugar));
            requestEnc.input('id_empresaservicio', sql.Numeric(10, 0), valNum(ant.selectedEmpresa));
            requestEnc.input('id_empresa', sql.Numeric(10, 0), valNum(ant.selectedCliente));
            requestEnc.input('id_centro', sql.Numeric(10, 0), valNum(ant.selectedFuente));
            requestEnc.input('id_tipoagua', sql.Numeric(10, 0), valNum(ant.idTipoAgua) || null);

            requestEnc.input('instrumento', sql.VarChar(50), valStr(instrumento, 50));
            requestEnc.input('id_objetivo', sql.Numeric(10, 0), valNum(ant.selectedObjetivo));
            requestEnc.input('nombre_tabla', sql.VarChar(150), valStr(ant.glosa, 150));
            requestEnc.input('etfa', sql.VarChar(1), ant.esETFA === 'Si' ? 'S' : 'N');
            requestEnc.input('punto_muestreo', sql.VarChar(250), valStr(ant.puntoMuestreo, 250));
            requestEnc.input('coordenadas', sql.VarChar(50), valStr(coordenadas, 50));

            requestEnc.input('id_tipomuestra', sql.Numeric(10, 0), valNum(ant.selectedComponente));
            requestEnc.input('id_subarea', sql.Numeric(10, 0), valNum(ant.selectedSubArea));
            requestEnc.input('id_tipodescarga', sql.Numeric(10, 0), valNum(ant.selectedTipoDescarga));
            requestEnc.input('id_contacto', sql.Numeric(10, 0), valNum(ant.selectedContacto));
            requestEnc.input('cliente_entrega', sql.VarChar(80), valStr(ant.contactoNombre || 'Cliente', 80));

            // Fix: id_tipomuestreo was missing input? No it was there.
            requestEnc.input('id_tipomuestreo', sql.Numeric(10, 0), valNum(ant.selectedTipoMuestreo));
            requestEnc.input('id_tipomuestra_ma', sql.Numeric(10, 0), valNum(ant.selectedTipoMuestra)); // Corrected column name
            requestEnc.input('id_actividad', sql.Numeric(10, 0), valNum(ant.selectedActividad));
            requestEnc.input('duracion', sql.VarChar(10), valStr(ant.duracion, 10));

            requestEnc.input('ref_google', sql.VarChar(200), valStr(ant.refGoogle, 200));
            requestEnc.input('lat', sql.Decimal(10, 7), ant.ubicacion_lat ?? null);
            requestEnc.input('lon', sql.Decimal(10, 7), ant.ubicacion_lon ?? null);
            requestEnc.input('medicion_caudal', sql.VarChar(10), valStr(ant.medicionCaudal, 10));
            requestEnc.input('id_modalidad', sql.Numeric(10, 0), valNum(ant.selectedModalidad));
            requestEnc.input('id_formacanal', sql.Numeric(10, 0), valNum(ant.formaCanal));
            requestEnc.input('formacanal_medida', sql.VarChar(50), valStr(ant.detalleCanal, 50));
            requestEnc.input('id_dispositivohidraulico', sql.Numeric(10, 0), valNum(ant.dispositivo));
            requestEnc.input('dispositivohidraulico_medida', sql.VarChar(50), valStr(ant.detalleDispositivo, 50));

            // ... (previous inputs)
            requestEnc.input('id_disp', sql.Numeric(10, 0), valNum(ant.dispositivo));
            requestEnc.input('disp_medida', sql.VarChar(50), valStr(ant.detalleDispositivo, 50));
            requestEnc.input('id_um_formacanal', sql.Int, valNum(ant.tipoMedidaCanal));
            requestEnc.input('id_um_dispositivohidraulico', sql.Int, valNum(ant.tipoMedidaDispositivo));

            // FoxPro Parity: Missing Fields defaults
            requestEnc.input('cond_flujo', sql.VarChar(1), '');
            requestEnc.input('cond_velocidad', sql.VarChar(1), '');
            requestEnc.input('cond_obs', sql.VarChar(250), '');
            requestEnc.input('cond_cumple', sql.VarChar(20), '');
            requestEnc.input('id_jefatura', sql.Numeric(10, 0), 0);
            requestEnc.input('fecha_jefatura', sql.Date, new Date('1900-01-01'));
            requestEnc.input('hora_jefatura', sql.VarChar(10), '');
            requestEnc.input('coord_ruta', sql.VarChar(30), '');
            requestEnc.input('id_val_tecnica', sql.Numeric(10, 0), idValidacionTecnica); // 3 = Pendiente Técnica; 6 = aprobada (carga masiva)
            requestEnc.input('estado_ficha', sql.VarChar(40), estadoFichaInicial);
            requestEnc.input('obs_jefatura', sql.VarChar(250), '');
            requestEnc.input('obs_coordinador', sql.VarChar(250), '');


            const hours = String(fechaHoy.getHours()).padStart(2, '0');
            const minutes = String(fechaHoy.getMinutes()).padStart(2, '0');
            const seconds = String(fechaHoy.getSeconds()).padStart(2, '0');
            const horaStr = `${hours}:${minutes}:${seconds}`;

            requestEnc.input('id_usuario', sql.Numeric(10, 0), userId);
            requestEnc.input('fecha', sql.Date, fechaHoy);
            requestEnc.input('hora', sql.VarChar(20), horaStr);
            requestEnc.input('responsable', sql.VarChar(20), valStr(ant.responsableMuestreo, 20));
            requestEnc.input('obs_comercial', sql.VarChar(250), valStr(obs, 250));
            requestEnc.input('ubicacion', sql.VarChar(200), valStr(ant.ubicacion, 200));
            requestEnc.input('id_cargo', sql.Numeric(10, 0), valNum(ant.cargoResponsable));

            // Remuestreo tracking
            requestEnc.input('es_remuestreo', sql.VarChar(1), data.isRemuestreo ? 'S' : 'N');
            requestEnc.input('id_ficha_original', sql.Numeric(10, 0), data.isRemuestreo ? valNum(data.originalFichaId) : null);

            // Cotización de origen: deja la trazabilidad cotización → ficha →
            // casos → pre-factura. NULL en las fichas que no nacen de una.
            requestEnc.input('id_cotizacion', sql.Int, valNum(data.idCotizacion));

            const queryEnc = `
                INSERT INTO App_Ma_FichaIngresoServicio_ENC (
                    id_fichaingresoservicio, tipo_fichaingresoservicio, fichaingresoservicio,
                    id_lugaranalisis, id_empresaservicio, id_empresa, id_centro, id_tipoagua,
                    instrumento_ambiental, id_objetivomuestreo_ma, nombre_tabla_largo,
                    etfa, ma_punto_muestreo, ma_coordenadas, 
                    id_tipomuestra, id_subarea, id_tipodescarga, id_contacto, cliente_entrega,
                    id_tipomuestreo, id_tipomuestra_ma, id_actividadmuestreo, ma_duracion_muestreo,
                    ficha_habilitado, estado_ficha, sincronizado, 
                    referencia_googlemaps, medicion_caudal, id_modalidad,
                    id_formacanal, formacanal_medida, id_dispositivohidraulico, dispositivohidraulico_medida,
                    id_um_formacanal, id_um_dispositivohidraulico,
                    condicionmedicion_flujolaminar, condicionmedicion_velocidaduniforme, condicionmedicion_observacion,
                    condicionmedicion_cumple, id_jefaturatecnica, fecha_jefaturatecnica,
                    hora_jefaturatecnica, coordenadas_ruta, id_validaciontecnica,
                    observaciones_jefaturatecnica, observaciones_coordinador,
                    id_usuario, fecha_fichacomercial, hora_fichacomercial,
                    responsablemuestreo, id_cargo, observaciones_comercial, ubicacion,
                    es_remuestreo, id_ficha_original,
                    ubicacion_lat, ubicacion_lon, id_cotizacion
                ) VALUES (
                    @id, @tipo_ficha, @ficha_txt,
                    @id_lugaranalisis, @id_empresaservicio, @id_empresa, @id_centro, @id_tipoagua,
                    @instrumento, @id_objetivo, @nombre_tabla,
                    @etfa, @punto_muestreo, @coordenadas,
                    @id_tipomuestra, @id_subarea, @id_tipodescarga, @id_contacto, @cliente_entrega,
                    @id_tipomuestreo, @id_tipomuestra_ma, @id_actividad, @duracion,
                    'S', @estado_ficha, 'N',
                    @ref_google, @medicion_caudal, @id_modalidad,
                    @id_formacanal, @formacanal_medida, @id_disp, @disp_medida,
                    @id_um_formacanal, @id_um_dispositivohidraulico,
                    @cond_flujo, @cond_velocidad, @cond_obs,
                    @cond_cumple, @id_jefatura, @fecha_jefatura,
                    @hora_jefatura, @coord_ruta, @id_val_tecnica,
                    @obs_jefatura, @obs_coordinador,
                    @id_usuario, @fecha, @hora,
                    @responsable, @id_cargo, @obs_comercial, @ubicacion,
                    @es_remuestreo, @id_ficha_original,
                    @lat, @lon, @id_cotizacion
                )
            `;
            await requestEnc.query(queryEnc);
            logger.info('Encabezado insertado correctamente');

            // Observación para el muestreador (se lee en el teléfono)
            const indicacion = String(data.observacionMuestreador ?? '').trim().slice(0, 500);
            if (indicacion) {
                await new sql.Request(transaction).input('id', sql.Numeric(10, 0), newId).input('obs', sql.VarChar(500), indicacion)
                    .query('UPDATE App_Ma_FichaIngresoServicio_ENC SET observacion_muestreador = @obs WHERE id_fichaingresoservicio = @id');
            }

            // 3. Insertar Detalle (DET)
            const analisisList = data.analisis || [];
            const costoUF = co && co.activo ? Number(co.uf || 0) : 0;
            let itemCounter = 1;
            logger.info(`Insertando ${analisisList.length} items de detalle + fila Costo Operativo (UF=${costoUF})...`);

            if (analisisList.length > 0) {
                // --- BATCH INSERT FOR ANALYSES ---
                const batchReq = new sql.Request(transaction);
                const valueRows = [];
                const defaultDate = new Date('1900-01-01');

                for (const [i, row] of analisisList.entries()) {
                    const isTerreno = row.tipo_analisis && String(row.tipo_analisis).trim() === 'Terreno';
                    const idLab = isTerreno ? 0 : valNum(row.id_laboratorioensayo);
                    const idLab2 = isTerreno ? 0 : valNum(row.id_laboratorioensayo_2);
                    const p = (name) => `@d${i}_${name}`;

                    batchReq.input(`d${i}_fid`, sql.Numeric(10, 0), newId);
                    batchReq.input(`d${i}_tec`, sql.Numeric(10, 0), valNum(row.id_tecnica));
                    batchReq.input(`d${i}_nor`, sql.Numeric(10, 0), valNum(row.id_normativa));
                    batchReq.input(`d${i}_norref`, sql.Numeric(10, 0), valNum(row.id_normativareferencia));
                    batchReq.input(`d${i}_ref`, sql.Numeric(10, 0), valNum(row.id_referenciaanalisis));
                    batchReq.input(`d${i}_lmaxd`, sql.Numeric(18, 5), valNum(row.limitemax_d));
                    batchReq.input(`d${i}_lmaxh`, sql.Numeric(18, 5), valNum(row.limitemax_h));
                    batchReq.input(`d${i}_err`, sql.VarChar(1), (row.llevaerror === true || row.llevaerror === 'S' || row.llevaerror === 'Y') ? 'S' : 'N');
                    batchReq.input(`d${i}_ermin`, sql.Numeric(18, 5), valNum(row.error_min));
                    batchReq.input(`d${i}_ermax`, sql.Numeric(18, 5), valNum(row.error_max));
                    batchReq.input(`d${i}_tipo`, sql.VarChar(20), valStr(row.tipo_analisis, 20));
                    batchReq.input(`d${i}_uf`, sql.Numeric(18, 5), valNum(row.uf_individual));
                    batchReq.input(`d${i}_item`, sql.Numeric(10, 0), itemCounter + i);
                    batchReq.input(`d${i}_lab`, sql.Numeric(10, 0), idLab);
                    batchReq.input(`d${i}_lab2`, sql.Numeric(10, 0), idLab2);
                    batchReq.input(`d${i}_tent`, sql.Numeric(10, 0), valNum(row.id_tipoentrega || ant.id_tipoentrega));
                    batchReq.input(`d${i}_tran`, sql.Numeric(10, 0), valNum(row.id_transporte || ant.id_transporte));
                    batchReq.input(`d${i}_rdate`, sql.Date, defaultDate);

                    valueRows.push(`(${p('fid')},${p('tec')},${p('nor')},${p('norref')},${p('ref')},${p('lmaxd')},${p('lmaxh')},${p('err')},${p('ermin')},${p('ermax')},${p('tipo')},${p('uf')},${p('item')},${p('lab')},${p('lab2')},${p('tent')},${p('tran')},'',${p('rdate')},'','N','','','','','',1)`);
                }

                await batchReq.query(`
                    INSERT INTO App_Ma_FichaIngresoServicio_DET(
                        id_fichaingresoservicio,id_tecnica,id_normativa,id_normativareferencia,id_referenciaanalisis,
                        limitemax_d,limitemax_h,llevaerror,error_min,error_max,
                        tipo_analisis,uf_individual,item,id_laboratorioensayo,id_laboratorioensayo_2,id_tipoentrega,
                        id_transporte,transporte_orden,resultado_fecha,resultado_hora,
                        llevatraduccion,traduccion_0,traduccion_1,
                        estado,cumplimiento,cumplimiento_app,activo
                    ) VALUES ${valueRows.join(',')}
                `);
                itemCounter += analisisList.length;
            }

            // 3.b INSERT FILA "COSTO OPERATIVO" (siempre presente; UF=0 si no aplica)
            const reqCo = new sql.Request(transaction);
            reqCo.input('id_ficha', sql.Numeric(10, 0), newId);
            reqCo.input('uf', sql.Numeric(18, 5), costoUF);
            reqCo.input('item', sql.Numeric(10, 0), itemCounter);
            await reqCo.query(`
                INSERT INTO App_Ma_FichaIngresoServicio_DET(
                    id_fichaingresoservicio, id_tecnica, id_normativa, id_normativareferencia, id_referenciaanalisis,
                    limitemax_d, limitemax_h, llevaerror, error_min, error_max,
                    tipo_analisis, uf_individual, item, id_laboratorioensayo, id_laboratorioensayo_2, id_tipoentrega,
                    id_transporte, transporte_orden, resultado_fecha, resultado_hora,
                    llevatraduccion, traduccion_0, traduccion_1,
                    estado, cumplimiento, cumplimiento_app, activo
                ) VALUES(
                    @id_ficha, NULL, NULL, NULL, NULL,
                    NULL, NULL, 'N', NULL, NULL,
                    'CostoOperativo', @uf, @item, 0, 0, 0,
                    0, '', '1900-01-01', '',
                    'N', '', '',
                    '', '', '', 1
                )
            `);
            itemCounter++;

            // 4. Crear Agenda (MUESTREOS)
            logger.info('Generando Agenda (Muestreos)...');
            const totalServicios = valNum(ant.totalServicios) || 1;
            const frecuencia = valNum(ant.frecuencia) || 1;
            const factor = valNum(ant.factor) || 1;

            let idFrecuencia = valNum(ant.periodo);
            if (!idFrecuencia && ant.periodo && typeof ant.periodo === 'string' && ant.periodo.startsWith('freq-')) {
                idFrecuencia = Number(ant.periodo.replace('freq-', ''));
            }

            for (let i = 1; i <= totalServicios; i++) {
                const requestAgenda = new sql.Request(transaction);
                requestAgenda.input('id_ficha', sql.Numeric(10, 0), newId);
                requestAgenda.input('id_inspector', sql.Numeric(10, 0), valNum(ant.selectedInspector));
                requestAgenda.input('frecu', sql.Numeric(10, 0), frecuencia);
                requestAgenda.input('id_frecu', sql.Numeric(10, 0), idFrecuencia);
                requestAgenda.input('def_date', sql.Date, new Date('1900-01-01'));
                requestAgenda.input('calc_factor', sql.Numeric(10, 0), factor);
                requestAgenda.input('total_serv', sql.Numeric(10, 0), totalServicios);
                requestAgenda.input('dummy_corr', sql.VarChar(50), 'PorAsignar');

                await requestAgenda.query(`
                    INSERT INTO App_Ma_Agenda_MUESTREOS(
                        id_fichaingresoservicio, id_inspectorambiental, fecha_muestreo, frecuencia, frecuencia_correlativo, id_frecuencia,
                        id_caso, caso_adlab, estado_caso, id_coordinador, id_muestreador, id_supervisor,
                        dia, mes, ano, id_estadomuestreo, totalizador_inicio, totalizador_final, vdd,
                        calculo_horas, frecuencia_factor, total_servicios,
                        fecha_coordinador, fecha_muestreador, fechaderivado, ma_muestreo_fechai, ma_muestreo_fechat, ma_fecha_compuesta, muestreador_fechai, muestreador_fechat
                    ) VALUES(
                        @id_ficha, @id_inspector, NULL, @frecu, @dummy_corr, @id_frecu,
                        9999999998, '', '', 0, 0, 0,
                        0, 0, 0, 0, 0.00, 0.00, 0.00,
                        0.00, @calc_factor, @total_serv,
                        @def_date, @def_date, @def_date, @def_date, @def_date, @def_date, @def_date, @def_date
                    )
                `);
            }

            // Assign Correlativos (Direct approach - no SP dependency)
            logger.info('Generating frecuencia_correlativo values...');

            const requestGetAgendas = new sql.Request(transaction);
            requestGetAgendas.input('id_ficha', sql.Numeric(10, 0), newId);

            const agendasResult = await requestGetAgendas.query(`
                SELECT id_agendamam
                FROM App_Ma_Agenda_MUESTREOS
                WHERE id_fichaingresoservicio = @id_ficha
                ORDER BY id_agendamam ASC
            `);

            if (agendasResult.recordset && agendasResult.recordset.length > 0) {
                let correlativoCounter = 1;
                for (const row of agendasResult.recordset) {
                    const idAgenda = row.id_agendamam;
                    const nuevoCorrelativo = `${newId}-${correlativoCounter}-Pendiente-${idAgenda}`;

                    const requestUpdateCorr = new sql.Request(transaction);
                    requestUpdateCorr.input('corr', sql.VarChar(50), nuevoCorrelativo);
                    requestUpdateCorr.input('id_ag', sql.Numeric(10, 0), idAgenda);

                    await requestUpdateCorr.query('UPDATE App_Ma_Agenda_MUESTREOS SET frecuencia_correlativo = @corr WHERE id_agendamam = @id_ag');
                    logger.info(`Generated correlativo: ${nuevoCorrelativo}`);
                    correlativoCounter++;
                }
                logger.info(`Generated ${correlativoCounter - 1} correlativos for ficha ${newId}`);
            }

            // 5. History
            await this.logHistorial(transaction, {
                idFicha: newId,
                idUsuario: userId,
                accion: 'CREACION_FICHA',
                estadoAnterior: '',
                estadoNuevo: 'Pendiente Técnica', // Default Initial State
                observacion: obs // Restore user observation
            });
            if (indicacion) {
                await this.logHistorial(transaction, {
                    idFicha: newId,
                    idUsuario: userId,
                    accion: 'OBSERVACION_MUESTREADOR',
                    estadoAnterior: '',
                    estadoNuevo: 'Pendiente Técnica',
                    observacion: `Observación para el muestreador: ${indicacion}`
                });
            }

            if (!externa) await transaction.commit();
            logger.info(`Ficha creada${externa ? ' (a la espera de confirmar el grupo)' : ' con éxito'}. ID: ${newId}`);

            // Notificación y auditoría: van DESPUÉS de confirmar. Con transacción ajena las ejecuta quien confirma.
            const despuesDeConfirmar = async () => {
            // Notificacion
            const notifDate = new Date();
            const notifFecha = notifDate.toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' });
            const notifHora = notifDate.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
            // Intentar obtener nombre de usuario, fallback a ID o 'Usuario Sistema'
            let notifUser = data.user ? (data.user.usuario || data.user.nombre_usuario || data.user.name) : null;

            if (!notifUser && userId) {
                try {
                    const uRes = await pool.request().input('uid', sql.Int, userId).query('SELECT usuario FROM mae_usuario WHERE id_usuario = @uid');
                    if (uRes.recordset.length > 0) {
                        notifUser = uRes.recordset[0].usuario;
                    }
                } catch (e) { logger.warn('Could not fetch user name for notif', e); }
            }
            notifUser = notifUser || 'Usuario Sistema';

            // Intentar obtener el nombre del cliente para la notificación
            let nombreCliente = ant.contactoNombre || 'un Cliente';
            if (ant.selectedCliente) {
                try {
                    const cRes = await pool.request().input('cid', sql.Int, valNum(ant.selectedCliente)).query('SELECT TOP 1 nombre_empresa FROM mae_empresa WHERE id_empresa = @cid');
                    if (cRes.recordset.length > 0) {
                        nombreCliente = cRes.recordset[0].nombre_empresa;
                    }
                } catch (e) { logger.warn('Could not fetch client name for notif', e); }
            }

            const fichaEventCode = data.isRemuestreo ? 'FICHA_REMUESTREO_CREADA' : 'FICHA_CREADA';
            const accionText = data.isRemuestreo ? 'Ficha de Remuestreo Creada' : 'Ficha Comercial Creada';

            if (!opts.sinNotificar) this.getFichaContextForNotification(newId, notifUser, accionText, pool).then(baseContext => {
                const fullContext = {
                    ...baseContext,
                    id_usuario_accion: userId || (data.user ? (data.user.id_usuario || data.user.id) : 0),
                    cliente: nombreCliente,
                    OBSERVACION: obs || 'Sin observaciones',
                    ficha_original: data.isRemuestreo ? String(data.originalFichaId) : null
                };
                unsService.trigger(fichaEventCode, fullContext).catch(e => logger.warn('UNS trigger failed:', e));
            }).catch(err => logger.error('Error fetching context:', err));

            // AUDITORIA INMUTABLE
            auditService.log({
                usuario_id: userId,
                area_key: ant.tipoMonitoreo === 'Terreno' ? 'it' : 'comercial', // Heuristic
                modulo_nombre: 'Fichas de Ingreso',
                evento_tipo: 'FICHA_CREACION',
                entidad_nombre: 'App_Ma_FichaIngresoServicio_ENC',
                entidad_id: newId,
                descripcion_humana: `El usuario ${notifUser} creó la ficha de ingreso #${newId}`,
                datos_nuevos: { ...ant, observaciones: obs },
                severidad: 1
            });

            };

            if (externa) return { success: true, id: newId, message: 'Ficha creada correctamente', despuesDeConfirmar };
            await despuesDeConfirmar();
            return { success: true, id: newId, message: 'Ficha creada correctamente' };

        } catch (error) {
            logger.error('Error creating ficha:', error);
            if (!externa) { try { await transaction.rollback(); } catch (e) { } }
            throw error;
        }
    }

    // ----------------------------------------------------
    // UPDATE FICHA (RESTORED & IMPROVED)
    // ----------------------------------------------------
    // Con `opts.transaction` trabaja dentro de la transacción de quien llama (no la abre, no la confirma ni la revierte) y deja lo que debe pasar DESPUÉS de
    // confirmar (auditoría) en `opts.despues` para que quien llama lo ejecute al hacer commit.
    async updateFicha(id, data, user, opts = {}) {
        const pool = await getConnection();
        const externa = !!opts.transaction;
        const transaction = opts.transaction || new sql.Transaction(pool);

        try {
            if (!externa) await transaction.begin();
            logger.info(`Transaction started for updateFicha ID: ${id}`);
            {
                const est = (await new sql.Request(transaction).input('eid', sql.Numeric(10, 0), id).query('SELECT id_validaciontecnica v FROM App_Ma_FichaIngresoServicio_ENC WHERE id_fichaingresoservicio = @eid')).recordset[0];
                if (!est) throw this._errorDatos('La ficha no existe.', 404);
                if ([7, 8].includes(Number(est.v))) throw this._errorDatos('La ficha está cancelada o ya cerró su ciclo: no se puede editar.', 409);
                // Editar SOLO los análisis (soloAnalisis) se permite aunque haya muestreos ejecutados: vale para los que faltan y los ejecutados quedan igual (ver _resincronizarMuestreosPendientes).
                if ([5, 6].includes(Number(est.v)) && data.soloAnalisis !== true) await this._exigirSinEjecucion(transaction, [id], 'editar la ficha');
            }
            // FIX: Ensure User Name is available for logs
            logger.info('DEBUG updateFicha - user object:', user);
            let userName = String(user.usuario || user.nombre_usuario || user.name || 'Sistema');
            if (!userName || userName === 'undefined' || userName === 'Sistema') {
                if (user.id && user.id !== 0) {
                    try {
                        const uReq = new sql.Request(transaction);
                        uReq.input('uid', sql.Numeric(10, 0), user.id);
                        const uRes = await uReq.query('SELECT usuario FROM mae_usuario WHERE id_usuario = @uid');
                        if (uRes.recordset.length > 0) {
                            userName = String(uRes.recordset[0].usuario);
                        }
                    } catch (e) { logger.warn('Failed to fetch user name', e); }
                }
            }
            if (!userName || userName === 'undefined') userName = 'Sistema';
            logger.info(`DEBUG updateFicha - resolved userName: "${userName}"`);


            const ant = data.antecedentes || {};
            if (data.soloAnalisis !== true) this._completarUbicacion(ant);
            const analisisList = data.analisis || [];
            const obs = data.observaciones || '';

            // Helper validators
            const val = (v) => v === undefined || v === null || v === '' ? null : v;
            const valStr = (v, len) => {
                if (v === 'No Aplica' || v === 'No aplica') return 'No Aplica';
                const vres = val(v); return vres !== null ? String(v).substring(0, len) : null;
            };
            const valNum = (v) => {
                if (v === 'No Aplica' || v === 'No aplica') return 0;
                const vres = val(v); return vres !== null ? Number(v) : null;
            };

            // Construct Instrumento/Coordinates (Same logic as Create - F-01f)
            let instrumento = null;
            if (ant.selectedInstrumento && ant.selectedInstrumento !== 'No aplica') {
                const sel = String(ant.selectedInstrumento).trim();
                const nro = (ant.nroInstrumento || '').toString().trim();
                const anio = (ant.anioInstrumento || '').toString().trim();
                if (sel.toLowerCase() === 'otro') {
                    instrumento = nro || sel;
                } else if (!nro && !anio) {
                    instrumento = sel;
                } else if (!anio) {
                    instrumento = `${sel} ${nro}`;
                } else if (!nro) {
                    instrumento = `${sel} /${anio}`;
                } else {
                    instrumento = `${sel} ${nro}/${anio}`;
                }
            } else if (ant.selectedInstrumento === 'No aplica') { instrumento = 'No aplica'; }

            let coordenadas = null;
            if (ant.zona && ant.zona !== 'No aplica') {
                coordenadas = (String(ant.utmNorte || '').trim() || String(ant.utmEste || '').trim()) ? `${ant.zona} UTM ${ant.utmNorte || ''}E ${ant.utmEste || ''}S` : ant.zona; // sin coordenadas: solo la zona
            } else if (ant.zona === 'No aplica') { coordenadas = 'No aplica'; }

            // Edición de una visita: soloAntecedentes = no toca los análisis ni el costo operativo; soloAnalisis = no toca el encabezado ni la agenda.
            const soloAnalisis = data.soloAnalisis === true;
            const soloAntecedentes = data.soloAntecedentes === true;
            if (!soloAnalisis) {
            // 2. UPDATE ENCABEZADO (Antecedentes)
            const request = new sql.Request(transaction);
            request.input('id', sql.Numeric(10, 0), id);

            // Map ALL fields to verify parity
            request.input('id_lugaranalisis', sql.Numeric(10, 0), valNum(ant.selectedLugar));
            request.input('id_empresaservicio', sql.Numeric(10, 0), valNum(ant.selectedEmpresa));
            request.input('id_cliente', sql.Numeric(10, 0), valNum(ant.selectedCliente));
            request.input('id_centro', sql.Numeric(10, 0), valNum(ant.selectedFuente));
            request.input('id_tipoagua', sql.Numeric(10, 0), valNum(ant.idTipoAgua));
            request.input('instrumento', sql.VarChar(50), valStr(instrumento, 50));
            request.input('id_objetivo', sql.Numeric(10, 0), valNum(ant.selectedObjetivo));
            request.input('nombre_tabla', sql.VarChar(150), valStr(ant.glosa, 150));
            request.input('etfa', sql.VarChar(1), ant.esETFA === 'Si' ? 'S' : 'N');
            request.input('punto_muestreo', sql.VarChar(250), valStr(ant.puntoMuestreo, 250));
            request.input('coordenadas', sql.VarChar(50), valStr(coordenadas, 50));
            request.input('id_tipomuestra', sql.Numeric(10, 0), valNum(ant.selectedComponente));
            request.input('id_subarea', sql.Numeric(10, 0), valNum(ant.selectedSubArea));
            request.input('id_tipodescarga', sql.Numeric(10, 0), valNum(ant.selectedTipoDescarga));
            request.input('id_contacto', sql.Numeric(10, 0), valNum(ant.selectedContacto));
            request.input('cliente_entrega', sql.VarChar(80), valStr(ant.contactoNombre || 'Cliente', 80));
            request.input('id_tipomuestreo', sql.Numeric(10, 0), valNum(ant.selectedTipoMuestreo));
            request.input('id_tipomuestra_ma', sql.Numeric(10, 0), valNum(ant.selectedTipoMuestra));
            request.input('id_actividad', sql.Numeric(10, 0), valNum(ant.selectedActividad));
            request.input('duracion', sql.VarChar(10), valStr(ant.duracion, 10));
            request.input('ref_google', sql.VarChar(200), valStr(ant.refGoogle, 200));
            request.input('lat', sql.Decimal(10, 7), ant.ubicacion_lat ?? null);
            request.input('lon', sql.Decimal(10, 7), ant.ubicacion_lon ?? null);
            request.input('medicion_caudal', sql.VarChar(10), valStr(ant.medicionCaudal, 10));
            request.input('id_modalidad', sql.Numeric(10, 0), valNum(ant.selectedModalidad));
            request.input('id_formacanal', sql.Numeric(10, 0), valNum(ant.formaCanal));
            request.input('formacanal_medida', sql.VarChar(50), valStr(ant.detalleCanal, 50));
            request.input('id_disp', sql.Numeric(10, 0), valNum(ant.dispositivo));
            request.input('disp_medida', sql.VarChar(50), valStr(ant.detalleDispositivo, 50));
            request.input('id_um_formacanal', sql.Int, valNum(ant.tipoMedidaCanal));
            request.input('id_um_dispositivohidraulico', sql.Int, valNum(ant.tipoMedidaDispositivo));

            // Condition Metrics defaults (simplified update for existing fields)
            request.input('cond_flujo', sql.VarChar(1), '');
            request.input('ubicacion', sql.VarChar(200), valStr(ant.ubicacion, 200));
            request.input('responsable', sql.VarChar(20), valStr(ant.responsableMuestreo, 20));
            // Al editar una visita, `observaciones` es la nota del cambio (historial): la observación de la ficha se conserva
            request.input('obs_comercial', sql.VarChar(250), soloAntecedentes ? null : valStr(obs, 250));
            request.input('id_cargo', sql.Numeric(10, 0), valNum(ant.cargoResponsable));
            request.input('tipo_ficha', sql.VarChar(20), valStr(ant.tipoMonitoreo, 20));

            await request.query(`
                UPDATE App_Ma_FichaIngresoServicio_ENC
                SET 
                    id_validaciontecnica = 3,
                    estado_ficha = 'PENDIENTE TÉCNICA',
                    tipo_fichaingresoservicio = @tipo_ficha,
                    id_lugaranalisis = @id_lugaranalisis,
                    id_empresaservicio = @id_empresaservicio,
                    id_empresa = @id_cliente,
                    id_centro = @id_centro,
                    id_tipoagua = @id_tipoagua,
                    instrumento_ambiental = @instrumento,
                    id_objetivomuestreo_ma = @id_objetivo,
                    nombre_tabla_largo = @nombre_tabla,
                    etfa = @etfa,
                    ma_punto_muestreo = @punto_muestreo,
                    ma_coordenadas = @coordenadas,
                    id_tipomuestra = @id_tipomuestra,
                    id_subarea = @id_subarea,
                    id_tipodescarga = @id_tipodescarga,
                    id_contacto = @id_contacto,
                    cliente_entrega = @cliente_entrega,
                    id_tipomuestreo = @id_tipomuestreo,
                    id_tipomuestra_ma = @id_tipomuestra_ma,
                    id_actividadmuestreo = @id_actividad,
                    ma_duracion_muestreo = @duracion,
                    referencia_googlemaps = @ref_google,
                    medicion_caudal = @medicion_caudal,
                    id_modalidad = @id_modalidad,
                    id_formacanal = @id_formacanal,
                    formacanal_medida = @formacanal_medida,
                    id_um_formacanal = @id_um_formacanal,
                    id_dispositivohidraulico = @id_disp,
                    dispositivohidraulico_medida = @disp_medida,
                    id_um_dispositivohidraulico = @id_um_dispositivohidraulico,
                    ubicacion = @ubicacion,
                    responsablemuestreo = @responsable,
                    observaciones_comercial = COALESCE(@obs_comercial, observaciones_comercial),
                    id_cargo = @id_cargo,
                    ubicacion_lat = @lat,
                    ubicacion_lon = @lon
                WHERE id_fichaingresoservicio = @id
            `);

            }
            if (!soloAntecedentes) {
            // 3. UPDATE DETALLE (Analysis Upsert/Soft Delete)
            let itemCounter = 1;

            // Fetch existing IDs for Soft Delete
            const requestCheckAnalysis = new sql.Request(transaction);
            requestCheckAnalysis.input('id', sql.Numeric(10, 0), id);
            const existingAnalysis = await requestCheckAnalysis.query('SELECT id_referenciaanalisis FROM App_Ma_FichaIngresoServicio_DET WHERE id_fichaingresoservicio = @id');
            const existingMap = new Set(existingAnalysis.recordset.map(r => Number(r.id_referenciaanalisis)));
            const processedIds = new Set();

            // --- LOOP WILL FOLLOW IN THE REST OF THE FILE ---
            if (analisisList.length > 0) {

                for (const row of analisisList) {
                    const refId = valNum(row.id_referenciaanalisis);
                    processedIds.add(refId);

                    if (existingMap.has(refId)) {
                        // --- UPDATE EXISTING ---
                        const reqUpdateDet = new sql.Request(transaction);
                        reqUpdateDet.input('id_ficha', sql.Numeric(10, 0), id);
                        reqUpdateDet.input('id_ref', sql.Numeric(10, 0), refId);
                        reqUpdateDet.input('id_tecnica', sql.Numeric(10, 0), valNum(row.id_tecnica));
                        reqUpdateDet.input('id_normativa', sql.Numeric(10, 0), valNum(row.id_normativa));
                        reqUpdateDet.input('id_normativareferencia', sql.Numeric(10, 0), valNum(row.id_normativareferencia));
                        reqUpdateDet.input('limitemax_d', sql.Numeric(18, 5), valNum(row.limitemax_d));
                        reqUpdateDet.input('limitemax_h', sql.Numeric(18, 5), valNum(row.limitemax_h));
                        reqUpdateDet.input('llevaerror', sql.VarChar(1), row.llevaerror === true || row.llevaerror === 'S' || row.llevaerror === 'Y' ? 'S' : 'N');
                        reqUpdateDet.input('error_min', sql.Numeric(18, 5), valNum(row.error_min));
                        reqUpdateDet.input('error_max', sql.Numeric(18, 5), valNum(row.error_max));
                        reqUpdateDet.input('tipo_analisis', sql.VarChar(20), valStr(row.tipo_analisis, 20));
                        reqUpdateDet.input('uf', sql.Numeric(18, 5), valNum(row.uf_individual));
                        // Update Order
                        reqUpdateDet.input('item', sql.Numeric(10, 0), itemCounter);

                        let idLab = valNum(row.id_laboratorioensayo);
                        if (row.tipo_analisis && row.tipo_analisis.trim() === 'Terreno') { idLab = 0; }
                        reqUpdateDet.input('id_laboratorio', sql.Numeric(10, 0), idLab);

                        let idLab2 = valNum(row.id_laboratorioensayo_2);
                        if (row.tipo_analisis && row.tipo_analisis.trim() === 'Terreno') { idLab2 = 0; }
                        reqUpdateDet.input('id_laboratorio_2', sql.Numeric(10, 0), idLab2);

                        reqUpdateDet.input('id_tipoentrega', sql.Numeric(10, 0), valNum(row.id_tipoentrega || ant.id_tipoentrega));
                        reqUpdateDet.input('id_transporte', sql.Numeric(10, 0), valNum(row.id_transporte || ant.id_transporte));

                        await reqUpdateDet.query(`
                            UPDATE App_Ma_FichaIngresoServicio_DET
                            SET
                                id_tecnica = @id_tecnica,
                                id_normativa = @id_normativa,
                                id_normativareferencia = @id_normativareferencia,
                                limitemax_d = @limitemax_d,
                                limitemax_h = @limitemax_h,
                                llevaerror = @llevaerror,
                                error_min = @error_min,
                                error_max = @error_max,
                                tipo_analisis = @tipo_analisis,
                                uf_individual = @uf,
                                item = @item,
                                id_laboratorioensayo = @id_laboratorio,
                                id_laboratorioensayo_2 = @id_laboratorio_2,
                                id_tipoentrega = @id_tipoentrega,
                                id_transporte = @id_transporte,
                                activo = 1 -- REVIVE if it was deleted
                            WHERE id_fichaingresoservicio = @id_ficha AND id_referenciaanalisis = @id_ref
                        `);

                    } else {
                        // --- INSERT NEW ---
                        const requestDet = new sql.Request(transaction);
                        requestDet.input('id_ficha', sql.Numeric(10, 0), id);
                        requestDet.input('id_tecnica', sql.Numeric(10, 0), valNum(row.id_tecnica));
                        requestDet.input('id_normativa', sql.Numeric(10, 0), valNum(row.id_normativa));
                        requestDet.input('id_normativareferencia', sql.Numeric(10, 0), valNum(row.id_normativareferencia));
                        requestDet.input('id_referenciaanalisis', sql.Numeric(10, 0), valNum(row.id_referenciaanalisis));
                        requestDet.input('limitemax_d', sql.Numeric(18, 5), valNum(row.limitemax_d));
                        requestDet.input('limitemax_h', sql.Numeric(18, 5), valNum(row.limitemax_h));
                        requestDet.input('llevaerror', sql.VarChar(1), row.llevaerror === true || row.llevaerror === 'S' || row.llevaerror === 'Y' ? 'S' : 'N');
                        requestDet.input('error_min', sql.Numeric(18, 5), valNum(row.error_min));
                        requestDet.input('error_max', sql.Numeric(18, 5), valNum(row.error_max));
                        requestDet.input('tipo_analisis', sql.VarChar(20), valStr(row.tipo_analisis, 20));
                        requestDet.input('uf', sql.Numeric(18, 5), valNum(row.uf_individual));
                        requestDet.input('item', sql.Numeric(10, 0), itemCounter);

                        let idLab = valNum(row.id_laboratorioensayo);
                        if (row.tipo_analisis && row.tipo_analisis.trim() === 'Terreno') { idLab = 0; }
                        requestDet.input('id_laboratorio', sql.Numeric(10, 0), idLab);

                        let idLab2 = valNum(row.id_laboratorioensayo_2);
                        if (row.tipo_analisis && row.tipo_analisis.trim() === 'Terreno') { idLab2 = 0; }
                        requestDet.input('id_laboratorio_2', sql.Numeric(10, 0), idLab2);

                        requestDet.input('id_tipoentrega', sql.Numeric(10, 0), valNum(row.id_tipoentrega || ant.id_tipoentrega));
                        requestDet.input('id_transporte', sql.Numeric(10, 0), valNum(row.id_transporte || ant.id_transporte));

                        requestDet.input('transporte_orden', sql.VarChar(20), '');
                        requestDet.input('res_fecha', sql.Date, new Date('1900-01-01'));
                        requestDet.input('res_hora', sql.VarChar(10), '');
                        requestDet.input('llevatrad', sql.VarChar(1), 'N');
                        requestDet.input('trad_0', sql.VarChar(250), '');
                        requestDet.input('trad_1', sql.VarChar(250), '');

                        await requestDet.query(`
                            INSERT INTO App_Ma_FichaIngresoServicio_DET(
                                id_fichaingresoservicio, id_tecnica, id_normativa, id_normativareferencia, id_referenciaanalisis,
                                limitemax_d, limitemax_h, llevaerror, error_min, error_max,
                                tipo_analisis, uf_individual, item, id_laboratorioensayo, id_laboratorioensayo_2, id_tipoentrega,
                                id_transporte, transporte_orden, resultado_fecha, resultado_hora,
                                llevatraduccion, traduccion_0, traduccion_1,
                                estado, cumplimiento, cumplimiento_app, activo
                            ) VALUES(
                                @id_ficha, @id_tecnica, @id_normativa, @id_normativareferencia, @id_referenciaanalisis,
                                @limitemax_d, @limitemax_h, @llevaerror, @error_min, @error_max,
                                @tipo_analisis, @uf, @item, @id_laboratorio, @id_laboratorio_2, @id_tipoentrega,
                                @id_transporte, @transporte_orden, @res_fecha, @res_hora,
                                @llevatrad, @trad_0, @trad_1,
                                '', '', '', 1
                            )
                        `);
                    }
                    itemCounter++;
                }
            }

            // 3.2 SOFT DELETE Missing items
            // Update activo = 0 for items that were present but now removed from list
            // Excluimos null (fila Costo Operativo) — se maneja aparte
            const idsToDelete = [...existingMap].filter(x => x !== null && x !== 0 && !processedIds.has(x));
            if (idsToDelete.length > 0) {
                logger.info(`Soft Deleting ${idsToDelete.length} removed analysis items.`);
                // Loop delete
                for (const delId of idsToDelete) {
                    const reqDelete = new sql.Request(transaction);
                    reqDelete.input('id_ficha', sql.Numeric(10, 0), id);
                    reqDelete.input('id_ref', sql.Numeric(10, 0), delId);
                    await reqDelete.query('UPDATE App_Ma_FichaIngresoServicio_DET SET activo = 0 WHERE id_fichaingresoservicio = @id_ficha AND id_referenciaanalisis = @id_ref');
                }
            }

            // 3.3 Costo Operativo: UPSERT como fila DET con tipo_analisis='CostoOperativo'
            // SIEMPRE existe una fila (UF=0 cuando no aplica).
            const coUpd = data.costoOperativo || { activo: false, uf: 0 };
            const coUF = coUpd.activo ? Number(coUpd.uf || 0) : 0;
            const reqCoCheck = new sql.Request(transaction);
            reqCoCheck.input('id_ficha', sql.Numeric(10, 0), id);
            const coExists = await reqCoCheck.query(
                "SELECT TOP 1 1 AS x FROM App_Ma_FichaIngresoServicio_DET WHERE id_fichaingresoservicio = @id_ficha AND tipo_analisis = 'CostoOperativo'"
            );
            const reqCo = new sql.Request(transaction);
            reqCo.input('id_ficha', sql.Numeric(10, 0), id);
            reqCo.input('uf', sql.Numeric(18, 5), coUF);
            reqCo.input('item', sql.Numeric(10, 0), itemCounter);
            if (coExists.recordset.length > 0) {
                await reqCo.query(
                    "UPDATE App_Ma_FichaIngresoServicio_DET SET uf_individual = @uf, activo = 1, item = @item WHERE id_fichaingresoservicio = @id_ficha AND tipo_analisis = 'CostoOperativo'"
                );
            } else {
                await reqCo.query(`
                    INSERT INTO App_Ma_FichaIngresoServicio_DET(
                        id_fichaingresoservicio, id_tecnica, id_normativa, id_normativareferencia, id_referenciaanalisis,
                        limitemax_d, limitemax_h, llevaerror, error_min, error_max,
                        tipo_analisis, uf_individual, item, id_laboratorioensayo, id_laboratorioensayo_2, id_tipoentrega,
                        id_transporte, transporte_orden, resultado_fecha, resultado_hora,
                        llevatraduccion, traduccion_0, traduccion_1,
                        estado, cumplimiento, cumplimiento_app, activo
                    ) VALUES(
                        @id_ficha, NULL, NULL, NULL, NULL,
                        NULL, NULL, 'N', NULL, NULL,
                        'CostoOperativo', @uf, @item, 0, 0, 0,
                        0, '', '1900-01-01', '',
                        'N', '', '',
                        '', '', '', 1
                    )
                `);
            }

            // Los muestreos ya asignados tienen su propia copia de los análisis: los que no han empezado se ajustan a lo nuevo; los demás no se tocan.
            const resumenMuestreos = await this._resincronizarMuestreosPendientes(transaction, id);
            if (opts.resumenMuestreos) { opts.resumenMuestreos.actualizados += resumenMuestreos.actualizados; opts.resumenMuestreos.conservados += resumenMuestreos.conservados; }

            }
            let cambioFrecuencia = null;
            if (!soloAnalisis) {
            // 4. SMART SYNC AGENDA
            // ---------------------------------------------------------
            // 4.1 Get current Agenda Logic
            const requestCheckAgenda = new sql.Request(transaction);
            requestCheckAgenda.input('id', sql.Numeric(10, 0), id);

            // Get ALL agenda items (including ANULADAS for potential reactivation)
            const allAgendaQuery = await requestCheckAgenda.query(`
                SELECT id_agendamam, frecuencia, total_servicios, frecuencia_factor, id_frecuencia, id_estadomuestreo, estado_caso, frecuencia_correlativo
                FROM App_Ma_Agenda_MUESTREOS 
                WHERE id_fichaingresoservicio = @id
                ORDER BY id_agendamam ASC
            `);

            const allRows = allAgendaQuery.recordset || [];
            const activeRows = allRows.filter(r => r.estado_caso !== 'CANCELADO');
            const anuladaRows = allRows.filter(r => r.estado_caso === 'CANCELADO');
            const currentCount = activeRows.length;
            const newTotalServicios = valNum(ant.totalServicios) || 1;
            const newFrecuencia = valNum(ant.frecuencia) || 1;
            const newFactor = valNum(ant.factor) || 1;
            let newIdFrecuencia = valNum(ant.periodo);
            if (!newIdFrecuencia && ant.periodo && typeof ant.periodo === 'string' && ant.periodo.startsWith('freq-')) {
                newIdFrecuencia = Number(ant.periodo.replace('freq-', ''));
            }

            logger.info(`Agenda Sync: Active=${currentCount}, Anuladas=${anuladaRows.length}, New=${newTotalServicios}, Freq=${newFrecuencia}`);

            // Para el historial: qué frecuencia tenía y cuál queda.
            const anterior = activeRows[0];
            if (anterior) {
                const nombres = (await new sql.Request(transaction).query('SELECT id_frecuencia, nombre_frecuencia FROM mae_frecuencia')).recordset;
                const nombreDe = (idf) => nombres.find((n) => Number(n.id_frecuencia) === Number(idf))?.nombre_frecuencia?.trim();
                cambioFrecuencia = textoCambioFrecuencia(
                    { idFrecuencia: anterior.id_frecuencia, nombre: nombreDe(anterior.id_frecuencia), frecuencia: anterior.frecuencia, total: currentCount },
                    { idFrecuencia: newIdFrecuencia, nombre: nombreDe(newIdFrecuencia), frecuencia: newFrecuencia, total: newTotalServicios });
            }

            // 4.2 Strategy: Update Existing Metadata for ALL overlapping items
            const countToUpdate = Math.min(currentCount, newTotalServicios);

            for (let i = 0; i < countToUpdate; i++) {
                const row = activeRows[i];
                // Update key metadata even if ID is preserved
                const reqUpdateAg = new sql.Request(transaction);
                reqUpdateAg.input('id_ag', sql.Numeric(10, 0), row.id_agendamam);
                reqUpdateAg.input('frecu', sql.Numeric(10, 0), newFrecuencia);
                reqUpdateAg.input('id_frecu', sql.Numeric(10, 0), newIdFrecuencia);
                reqUpdateAg.input('factor', sql.Numeric(10, 0), newFactor);
                reqUpdateAg.input('total', sql.Numeric(10, 0), newTotalServicios);

                logger.info(`Updating agenda item ${row.id_agendamam}: freq=${newFrecuencia}, id_freq=${newIdFrecuencia}, factor=${newFactor}, total=${newTotalServicios}`);

                await reqUpdateAg.query(`
                    UPDATE App_Ma_Agenda_MUESTREOS
                    SET frecuencia = @frecu, 
                        id_frecuencia = @id_frecu, 
                        frecuencia_factor = @factor, 
                        total_servicios = @total,
                        id_muestreador = 0,
                        ma_muestreo_fechai = '1900-01-01',
                        muestreador_fechai = '1900-01-01'
                    WHERE id_agendamam = @id_ag
                `);
            }

            // 4.3 Strategy: Increase servicios (Reactivate ANULADAS first, then create new)
            if (newTotalServicios > currentCount) {
                const itemsNeeded = newTotalServicios - currentCount;
                logger.info(`Agenda Sync: Need ${itemsNeeded} more items. Checking CANCELADOS for reactivation...`);

                let itemsReactivated = 0;
                let itemsCreated = 0;

                // STEP 1: Reactivate CANCELADOS (up to itemsNeeded)
                for (let i = 0; i < Math.min(itemsNeeded, anuladaRows.length); i++) {
                    const rowToReactivate = anuladaRows[i];
                    const reqReactivate = new sql.Request(transaction);
                    reqReactivate.input('id_ag', sql.Numeric(10, 0), rowToReactivate.id_agendamam);
                    reqReactivate.input('frecu', sql.Numeric(10, 0), newFrecuencia);
                    reqReactivate.input('id_frecu', sql.Numeric(10, 0), newIdFrecuencia);
                    reqReactivate.input('factor', sql.Numeric(10, 0), newFactor);
                    reqReactivate.input('total', sql.Numeric(10, 0), newTotalServicios);

                    await reqReactivate.query(`
                        UPDATE App_Ma_Agenda_MUESTREOS
                        SET estado_caso = NULL,
                            id_estadomuestreo = 0,
                            frecuencia = @frecu,
                            id_frecuencia = @id_frecu,
                            frecuencia_factor = @factor,
                            total_servicios = @total
                        WHERE id_agendamam = @id_ag
                    `);

                    logger.info(`Reactivated CANCELADO agenda item ${rowToReactivate.id_agendamam}`);
                    itemsReactivated++;
                }

                // STEP 2: Create NEW items (if still needed)
                const stillNeeded = itemsNeeded - itemsReactivated;
                if (stillNeeded > 0) {
                    logger.info(`Creating ${stillNeeded} new agenda items...`);

                    for (let i = 0; i < stillNeeded; i++) {
                        const requestAgenda = new sql.Request(transaction);
                        requestAgenda.input('id_ficha', sql.Numeric(10, 0), id);
                        requestAgenda.input('id_inspector', sql.Numeric(10, 0), valNum(ant.selectedInspector));
                        requestAgenda.input('frecu', sql.Numeric(10, 0), newFrecuencia);
                        requestAgenda.input('id_frecu', sql.Numeric(10, 0), newIdFrecuencia);
                        requestAgenda.input('def_date', sql.Date, new Date('1900-01-01'));
                        requestAgenda.input('calc_factor', sql.Numeric(10, 0), newFactor);
                        requestAgenda.input('total_serv', sql.Numeric(10, 0), newTotalServicios);
                        requestAgenda.input('dummy_corr', sql.VarChar(50), 'PorAsignar');

                        await requestAgenda.query(`
                            INSERT INTO App_Ma_Agenda_MUESTREOS(
                                id_fichaingresoservicio, id_inspectorambiental, fecha_muestreo, frecuencia, frecuencia_correlativo, id_frecuencia,
                                id_caso, caso_adlab, estado_caso, id_coordinador, id_muestreador, id_supervisor,
                                dia, mes, ano, id_estadomuestreo, totalizador_inicio, totalizador_final, vdd,
                                calculo_horas, frecuencia_factor, total_servicios,
                                fecha_coordinador, fecha_muestreador, fechaderivado, ma_muestreo_fechai, ma_muestreo_fechat, ma_fecha_compuesta, muestreador_fechai, muestreador_fechat
                            ) VALUES(
                                @id_ficha, @id_inspector, NULL, @frecu, @dummy_corr, @id_frecu,
                                9999999998, '', '', 0, 0, 0,
                                0, 0, 0, 0, 0.00, 0.00, 0.00,
                                0.00, @calc_factor, @total_serv,
                                @def_date, @def_date, @def_date, @def_date, @def_date, @def_date, @def_date, @def_date
                            )
                        `);
                        itemsCreated++;
                    }
                }

                logger.info(`Agenda increase complete: ${itemsReactivated} reactivated, ${itemsCreated} created`);
            }
            // 4.4 Strategy: Trim items
            else if (newTotalServicios < currentCount) {
                const itemsToRemove = currentCount - newTotalServicios;
                logger.info(`Agenda Sync: Reducing items by ${itemsToRemove}. Marking as CANCELADO.`);

                // We remove from the END (Tail)
                // e.g. if we have 4 items [0,1,2,3] and want 2, we mark indices 2 and 3 as CANCELADO.
                for (let i = newTotalServicios; i < currentCount; i++) {
                    const rowToRemove = activeRows[i];

                    // Get current correlativo and update it to ANULA
                    const currentCorr = rowToRemove.frecuencia_correlativo || '';
                    const newCorr = currentCorr.replace('-Pendiente-', '-CANCEL-');

                    const reqAnul = new sql.Request(transaction);
                    reqAnul.input('id_ag', sql.Numeric(10, 0), rowToRemove.id_agendamam);
                    reqAnul.input('new_corr', sql.VarChar(50), newCorr);

                    await reqAnul.query(`
                        UPDATE App_Ma_Agenda_MUESTREOS 
                        SET estado_caso = 'CANCELADO', 
                            id_estadomuestreo = ${ESTADO_QUITADO},
                            frecuencia_correlativo = @new_corr
                        WHERE id_agendamam = @id_ag
                    `);

                    logger.info(`Marked agenda item ${rowToRemove.id_agendamam} as CANCELADO with correlativo ${newCorr}`);
                }
            }


            // 4.5 REGENERATE ALL CORRELATIVOS (Ensure consistency)
            logger.info('Regenerating all frecuencia_correlativo values...');

            const reqGetAll = new sql.Request(transaction);
            reqGetAll.input('id_ficha', sql.Numeric(10, 0), id);

            const allFinalAgenda = await reqGetAll.query(`
                SELECT id_agendamam, estado_caso
                FROM App_Ma_Agenda_MUESTREOS
                WHERE id_fichaingresoservicio = @id_ficha
                ORDER BY id_agendamam ASC
            `);

            let corrCounter = 1;
            for (const agRow of allFinalAgenda.recordset) {
                const estado = agRow.estado_caso === 'CANCELADO' ? 'CANCEL' : 'Pendiente';
                const newCorr = `${id}-${corrCounter}-${estado}-${agRow.id_agendamam}`;

                const reqUpdCorr = new sql.Request(transaction);
                reqUpdCorr.input('corr', sql.VarChar(50), newCorr);
                reqUpdCorr.input('aid', sql.Numeric(10, 0), agRow.id_agendamam);

                await reqUpdCorr.query('UPDATE App_Ma_Agenda_MUESTREOS SET frecuencia_correlativo = @corr WHERE id_agendamam = @aid');
                corrCounter++;
            }

            logger.info(`Regenerated ${corrCounter - 1} correlativos for ficha ${id}`);

            }
            // 5. HISTORY
            await this.logHistorial(transaction, {
                idFicha: id,
                idUsuario: user.id,
                accion: 'EDICION_POR_AREA_COMERCIAL',
                estadoAnterior: 'Modificado',
                estadoNuevo: 'Pendiente Técnica',
                observacion: [obs, cambioFrecuencia].filter(Boolean).join('\n')
            });

            if (!externa) await transaction.commit();
            logger.info(`Ficha ${id} updated successfully`);

            // AUDITORIA INMUTABLE
            const auditar = () => auditService.log({
                usuario_id: user.id,
                area_key: ant.tipoMonitoreo === 'Terreno' ? 'it' : (user.area || 'comercial'),
                modulo_nombre: 'Fichas de Ingreso',
                evento_tipo: 'CAMBIO_COMERCIAL',
                entidad_nombre: 'App_Ma_FichaIngresoServicio_ENC',
                entidad_id: id,
                descripcion_humana: `El usuario ${userName} actualizó la ficha #${id} (Edición Comercial)`,
                datos_nuevos: { ...ant, observaciones: obs },
                severidad: 1
            });
            if (externa && Array.isArray(opts.despues)) opts.despues.push(auditar); else auditar();

            return { success: true, message: 'Ficha actualizada correctamente' };

        } catch (error) {
            logger.error('Error updating ficha:', error);
            if (!externa) { try { await transaction.rollback(); } catch (e) { } }
            throw error;
        }
    }
    // Resumen para la portada de cada usuario, según SUS permisos (`permisos`) y su id. Todo en visitas (grupo de puntos = una visita).
    //  comercial     (FI_CREAR): mis visitas rechazadas por corregir, las que tengo en validación y las que creé hoy.
    //  tecnica       (FI_APROBAR_TEC / FI_RECHAZAR_TEC): visitas pendientes de validación técnica, la más antigua primero.
    //  coordinacion  (FI_APROBAR_COO / FI_RECHAZAR_COO): visitas pendientes de validación de coordinación.
    //  programar     (FI_ASIG_GRUPO): visitas aprobadas que esperan fecha y muestreador.
    //  operacion     (calendario / coordinación): visitas de hoy y visitas que no se realizaron en su fecha.
    async getResumenInicio({ userId, permisos = [] }) {
        const pool = await getConnection();
        const tiene = (...ps) => ps.some((p) => permisos.includes(p));
        const salida = {};
        const base = `
            WITH p AS (
                SELECT f.id_fichaingresoservicio AS id, ISNULL(f.id_validaciontecnica, 0) AS v, f.fecha_fichacomercial AS fecha, f.id_usuario,
                       ce.nombre_centro AS centro, es.nombre_empresaservicios AS empresa, om.nombre_objetivomuestreo_ma AS programa,
                       (SELECT TOP 1 gf.id_grupo FROM App_Ma_GrupoMuestreo_Ficha gf WHERE gf.id_fichaingresoservicio = f.id_fichaingresoservicio) AS grupo
                FROM App_Ma_FichaIngresoServicio_ENC f
                LEFT JOIN mae_centro ce ON ce.id_centro = f.id_centro
                LEFT JOIN mae_empresaservicios es ON es.id_empresaservicio = f.id_empresaservicio
                LEFT JOIN mae_objetivomuestreo_ma om ON om.id_objetivomuestreo_ma = f.id_objetivomuestreo_ma
                WHERE ISNULL(f.id_validaciontecnica, 0) IN (0, 1, 2, 3, 4, 6)
            ), vis AS (
                SELECT COALESCE('g' + CAST(grupo AS varchar(20)), 'f' + CAST(id AS varchar(20))) AS clave,
                       MIN(id) AS id, COUNT(*) AS puntos, MIN(fecha) AS desde, MAX(id_usuario) AS id_usuario,
                       LTRIM(RTRIM(MAX(centro))) AS centro, LTRIM(RTRIM(MAX(empresa))) AS empresa, LTRIM(RTRIM(MAX(programa))) AS programa,
                       SUM(CASE WHEN v IN (0, 3) THEN 1 ELSE 0 END) AS tec, SUM(CASE WHEN v = 1 THEN 1 ELSE 0 END) AS coo,
                       SUM(CASE WHEN v IN (2, 4) THEN 1 ELSE 0 END) AS rech, SUM(CASE WHEN v = 6 THEN 1 ELSE 0 END) AS prog
                FROM p GROUP BY COALESCE('g' + CAST(grupo AS varchar(20)), 'f' + CAST(id AS varchar(20)))
            )`;
        const lista = async (cond, extra = '') => {
            const rq = pool.request();
            rq.input('uid', sql.Numeric(10, 0), Number(userId) || 0);
            const total = (await rq.query(`${base} SELECT COUNT(*) AS n, DATEDIFF(day, MIN(desde), GETDATE()) AS dias FROM vis WHERE ${cond}`)).recordset[0];
            const rq2 = pool.request();
            rq2.input('uid', sql.Numeric(10, 0), Number(userId) || 0);
            const filas = (await rq2.query(`${base} SELECT TOP 6 id, puntos, centro, empresa, programa, CONVERT(varchar(10), desde, 23) AS desde,
                                                   DATEDIFF(day, desde, GETDATE()) AS dias ${extra} FROM vis WHERE ${cond} ORDER BY desde ASC, id ASC`)).recordset;
            return { total: total.n || 0, diasMasAntigua: total.dias, filas };
        };
        if (tiene('FI_CREAR')) {
            const rechazadas = await lista('rech > 0 AND id_usuario = @uid',
                ", (SELECT TOP 1 ISNULL(NULLIF(LTRIM(RTRIM(e.observaciones_jefaturatecnica)), ''), e.observaciones_coordinador) FROM App_Ma_FichaIngresoServicio_ENC e WHERE e.id_fichaingresoservicio = vis.id) AS motivo");
            const enValidacion = await lista('(tec > 0 OR coo > 0) AND id_usuario = @uid');
            const hoyRq = pool.request(); hoyRq.input('uid', sql.Numeric(10, 0), Number(userId) || 0);
            const creadasHoy = (await hoyRq.query('SELECT COUNT(*) AS n FROM App_Ma_FichaIngresoServicio_ENC WHERE id_usuario = @uid AND CAST(fecha_fichacomercial AS date) = CAST(GETDATE() AS date)')).recordset[0].n;
            salida.comercial = { rechazadas, enValidacion, creadasHoy };
        }
        if (tiene('FI_APROBAR_TEC', 'FI_RECHAZAR_TEC')) salida.tecnica = await lista('tec > 0');
        if (tiene('FI_APROBAR_COO', 'FI_RECHAZAR_COO')) salida.coordinacion = await lista('coo > 0');
        if (tiene('FI_ASIG_GRUPO')) salida.programar = await lista('prog > 0 AND tec = 0 AND coo = 0');
        if (tiene('MA_CALENDARIO_ACCESO', 'MA_COORDINACION_ACCESO', 'FI_ASIG_GRUPO')) {
            const d = await this.getDashboardOperativo({ atras: 120, adelante: 1 });
            const hoy = new Date();
            const hoyStr = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
            const marcado = (x) => x === true || x === 1 || ['S', 'SI', '1', 'TRUE'].includes(String(x ?? '').trim().toUpperCase());
            const visitas = new Map();
            for (const f of d.agenda) {
                if (String(f.estado_caso || '').toUpperCase().includes('CANCELAD')) continue;
                const servicio = String(f.correlativo || '').split('-')[1] || '';
                const clave = `${f.id_grupo ? `g${f.id_grupo}-${servicio}` : `a${f.id_agenda}`}|${f.fecha}`;
                const ejecutada = f.id_estadomuestreo === 3 || marcado(f.realizado_por_gem)
                    || (marcado(f.instalacion_completado) && (String(f.tipo_ficha || '').toLowerCase() === 'puntual' || marcado(f.retiro_completado)));
                const v = visitas.get(clave) || { fecha: f.fecha, filas: 0, hechas: 0 };
                v.filas++; if (ejecutada) v.hechas++;
                visitas.set(clave, v);
            }
            const todas = [...visitas.values()];
            salida.operacion = {
                visitasHoy: todas.filter((v) => v.fecha === hoyStr).length,
                visitasHoyRealizadas: todas.filter((v) => v.fecha === hoyStr && v.hechas === v.filas).length,
                noRealizadas: todas.filter((v) => v.fecha < hoyStr && v.hechas < v.filas).length,
            };
        }
        return salida;
    }

    // Datos del Dashboard Operativo, contados en VISITAS (varios puntos agrupados = una visita; una ficha suelta = una visita).
    //  - etapas: cuántas visitas hay en cada etapa del flujo (técnica → coordinación → programación → en terreno) y las rechazadas por
    //    corregir; una visita está en la etapa MÁS atrasada de sus puntos, y es «rechazada» si alguno lo está.
    //  - agenda: los servicios agendados entre `atras` días antes y `adelante` días después de hoy (una fila por punto y servicio), de fichas
    //    no canceladas; el frontend los agrupa en visitas y calcula realizadas, no realizadas, carga por muestreador, etc.
    async getDashboardOperativo({ atras = 90, adelante = 45 } = {}) {
        const pool = await getConnection();
        const rq = pool.request();
        rq.input('atras', sql.Int, Math.min(Math.max(Number(atras) || 90, 1), 400));
        rq.input('adelante', sql.Int, Math.min(Math.max(Number(adelante) || 45, 1), 200));
        const etapasRes = await rq.query(`
            WITH puntos AS (
                SELECT f.id_fichaingresoservicio AS id, ISNULL(f.id_validaciontecnica, 0) AS v, f.fecha_fichacomercial AS fecha,
                       (SELECT TOP 1 gf.id_grupo FROM App_Ma_GrupoMuestreo_Ficha gf WHERE gf.id_fichaingresoservicio = f.id_fichaingresoservicio) AS grupo
                FROM App_Ma_FichaIngresoServicio_ENC f
                WHERE ISNULL(f.id_validaciontecnica, 0) IN (0, 1, 2, 3, 4, 5, 6)
            ), visitas AS (
                SELECT COALESCE('g' + CAST(grupo AS varchar(20)), 'f' + CAST(id AS varchar(20))) AS clave,
                       COUNT(*) AS puntos, MIN(fecha) AS desde,
                       SUM(CASE WHEN v IN (2, 4) THEN 1 ELSE 0 END) AS rechazados,
                       MIN(CASE v WHEN 0 THEN 0 WHEN 3 THEN 0 WHEN 1 THEN 1 WHEN 6 THEN 2 WHEN 5 THEN 3 ELSE 9 END) AS etapa
                FROM puntos GROUP BY COALESCE('g' + CAST(grupo AS varchar(20)), 'f' + CAST(id AS varchar(20)))
            )
            SELECT CASE WHEN rechazados > 0 THEN 'rechazada' WHEN etapa = 0 THEN 'tecnica' WHEN etapa = 1 THEN 'coordinacion'
                        WHEN etapa = 2 THEN 'programacion' WHEN etapa = 3 THEN 'terreno' ELSE 'otra' END AS etapa,
                   COUNT(*) AS visitas, SUM(puntos) AS puntos, DATEDIFF(day, MIN(desde), GETDATE()) AS dias_mas_antigua
            FROM visitas GROUP BY CASE WHEN rechazados > 0 THEN 'rechazada' WHEN etapa = 0 THEN 'tecnica' WHEN etapa = 1 THEN 'coordinacion'
                        WHEN etapa = 2 THEN 'programacion' WHEN etapa = 3 THEN 'terreno' ELSE 'otra' END`);
        const rq2 = pool.request();
        rq2.input('atras', sql.Int, Math.min(Math.max(Number(atras) || 90, 1), 400));
        rq2.input('adelante', sql.Int, Math.min(Math.max(Number(adelante) || 45, 1), 200));
        const agendaRes = await rq2.query(`
            SELECT a.id_agendamam AS id_agenda, f.id_fichaingresoservicio AS id_ficha, f.ma_punto_muestreo AS punto,
                   (SELECT TOP 1 gf.id_grupo FROM App_Ma_GrupoMuestreo_Ficha gf WHERE gf.id_fichaingresoservicio = f.id_fichaingresoservicio) AS id_grupo,
                   a.frecuencia_correlativo AS correlativo, CONVERT(varchar(10), a.fecha_muestreo, 23) AS fecha,
                   CONVERT(varchar(10), a.fecha_retiro, 23) AS fecha_retiro, a.id_muestreador, m.nombre_muestreador AS muestreador,
                   ce.nombre_centro AS centro, es.nombre_empresaservicios AS empresa_servicio, om.nombre_objetivomuestreo_ma AS programa,
                   f.tipo_fichaingresoservicio AS tipo_ficha, a.id_estadomuestreo, a.instalacion_completado, a.retiro_completado,
                   a.realizado_por_gem, a.estado_caso
            FROM App_Ma_Agenda_MUESTREOS a
            INNER JOIN App_Ma_FichaIngresoServicio_ENC f ON f.id_fichaingresoservicio = a.id_fichaingresoservicio
            LEFT JOIN mae_muestreador m ON m.id_muestreador = a.id_muestreador
            LEFT JOIN mae_centro ce ON ce.id_centro = f.id_centro
            LEFT JOIN mae_empresaservicios es ON es.id_empresaservicio = f.id_empresaservicio
            LEFT JOIN mae_objetivomuestreo_ma om ON om.id_objetivomuestreo_ma = f.id_objetivomuestreo_ma
            WHERE ISNULL(f.id_validaciontecnica, 0) IN (5, 8)
              AND a.fecha_muestreo IS NOT NULL AND YEAR(a.fecha_muestreo) > 1900
              AND a.fecha_muestreo >= DATEADD(day, -@atras, CAST(GETDATE() AS date))
              AND a.fecha_muestreo <= DATEADD(day, @adelante, CAST(GETDATE() AS date))
              AND ISNULL(a.id_muestreador, 0) > 0`);
        return { etapas: etapasRes.recordset, agenda: agendaRes.recordset, generado: new Date().toISOString() };
    }

    async getEnProcesoFichas(month, year) {
        const pool = await getConnection();
        try {
            const request = pool.request();
            // id_validaciontecnica = 8 ("CICLO FINALIZADO", ver mae_validaciontecnica) se pone cuando
            // la ficha ya completó TODAS sus visitas agendadas — una Puntual de una sola visita pasa
            // de 5 a 8 el mismo día que se ejecuta. Sin incluirlo acá, la ficha desaparecía del
            // calendario justo el día que se completó, en vez de seguir mostrando esa visita.
            // Las fichas que quedaron totalmente canceladas (7) siguen viéndose en su fecha si la cancelación quedó registrada
            let whereClause = `WHERE (f.id_validaciontecnica IN (5, 8) OR (f.id_validaciontecnica = 7 AND a.fecha_muestreo IS NOT NULL
                AND EXISTS (SELECT 1 FROM App_Ma_Cancelacion cx WHERE cx.id_agendamam = a.id_agendamam AND cx.deshecha_en IS NULL)))`;

            // C-01 (revisado): según QA, una ficha SIEMPRE debe tener fecha de instalación y de retiro juntas.
            // Una compuesta puede cruzar de mes (instalación 30/09, retiro 01/10) — si solo miráramos
            // fecha_muestreo, el retiro jamás aparecería al navegar al mes/día siguiente. Se incluye
            // la ficha si CUALQUIERA de las dos fechas cae en el mes/año pedido.
            if (month && year) {
                request.input('month', sql.Int, parseInt(month));
                request.input('year', sql.Int, parseInt(year));
                whereClause += ` AND (
                    (MONTH(a.fecha_muestreo) = @month AND YEAR(a.fecha_muestreo) = @year)
                    OR (MONTH(a.fecha_retiro) = @month AND YEAR(a.fecha_retiro) = @year)
                )`;
            } else if (year) {
                request.input('year', sql.Int, parseInt(year));
                whereClause += ` AND (YEAR(a.fecha_muestreo) = @year OR YEAR(a.fecha_retiro) = @year)`;
            }

            const result = await request.query(`
                SELECT
                    a.id_agendamam as id_agenda,
                    f.id_fichaingresoservicio as id,
                    f.fichaingresoservicio as ficha_correlativo,
                    a.frecuencia_correlativo as correlativo,
                    a.fecha_muestreo as fecha,
                    a.id_muestreador,
                    a.id_muestreador2,
                    m.nombre_muestreador as muestreador,
                    m2.nombre_muestreador as muestreador_retiro,
                    f.tipo_fichaingresoservicio as tipo_ficha,
                    es.nombre_empresaservicios as empresa_servicio,
                    es.email_empresaservicios as correo_empresa_servicio,
                    emp.nombre_empresa as cliente,
                    emp.email_empresa as email_cliente,
                    CASE WHEN f.id_contacto > 0 AND (co.email_contacto NOT LIKE '%adldiagnostic.cl' OR co.email_contacto IS NULL) THEN co.nombre_contacto ELSE NULL END as contacto,
                    CASE WHEN f.id_contacto > 0 AND (co.email_contacto NOT LIKE '%adldiagnostic.cl' OR co.email_contacto IS NULL) THEN co.email_contacto ELSE NULL END as correo_contacto,
                    CASE WHEN f.id_contacto > 0 AND (co.email_contacto NOT LIKE '%adldiagnostic.cl' OR co.email_contacto IS NULL) THEN NULLIF(LTRIM(RTRIM(co.fono_contacto)), '') ELSE NULL END as telefono_contacto,
                    NULLIF(LTRIM(RTRIM(ce.ubicacion)), '') as ubicacion_centro,
                    f.observacion_muestreador as indicacion_muestreador,
                    (SELECT COUNT(*) FROM App_Ma_FichaIngresoServicio_DET d WHERE d.id_fichaingresoservicio = f.id_fichaingresoservicio AND d.activo = 1 AND d.tipo_analisis = 'Laboratorio') as n_laboratorio,
                    (SELECT COUNT(*) FROM App_Ma_FichaIngresoServicio_DET d WHERE d.id_fichaingresoservicio = f.id_fichaingresoservicio AND d.activo = 1 AND d.tipo_analisis = 'Terreno') as n_terreno,
                    STUFF((SELECT DISTINCT ', ' + LTRIM(RTRIM(le.nombre_laboratorioensayo))
                           FROM App_Ma_FichaIngresoServicio_DET d INNER JOIN mae_laboratorioensayo le ON le.id_laboratorioensayo = d.id_laboratorioensayo
                           WHERE d.id_fichaingresoservicio = f.id_fichaingresoservicio AND d.activo = 1 AND d.tipo_analisis = 'Laboratorio'
                           FOR XML PATH(''), TYPE).value('.', 'nvarchar(max)'), 1, 2, '') as laboratorios,
                    om.nombre_objetivomuestreo_ma as objetivo,
                    sa.nombre_subarea as subarea,
                    f.ma_punto_muestreo as punto_muestreo,
                    DAY(a.fecha_muestreo) as dia,
                    MONTH(a.fecha_muestreo) as mes,
                    YEAR(a.fecha_muestreo) as ano,
                    ce.nombre_centro as centro,
                    l.nombre_lugaranalisis as base_operaciones,
                    a.fecha_retiro,
                    f.nombre_tabla_largo as glosa,
                    a.estado_caso,
                    a.motivo_cancelacion,
                    a.id_estadomuestreo,
                    a.instalacion_completado,
                    a.retiro_completado,
                    a.realizado_por_gem,
                    ${sqlAnulacionPendiente('a.frecuencia_correlativo')} AS solicitud_anulacion,
                    f.id_validaciontecnica,
                    f.es_remuestreo,
                    f.id_ficha_original,
                    red.id_ejecucion as id_ejecucion_ruta,
                    red.orden as orden_ruta,
                    (SELECT TOP 1 gf.id_grupo FROM App_Ma_GrupoMuestreo_Ficha gf WHERE gf.id_fichaingresoservicio = f.id_fichaingresoservicio) as id_grupo
                FROM App_Ma_FichaIngresoServicio_ENC f
                INNER JOIN App_Ma_Agenda_MUESTREOS a ON f.id_fichaingresoservicio = a.id_fichaingresoservicio
                LEFT JOIN mae_muestreador m ON a.id_muestreador = m.id_muestreador
                LEFT JOIN mae_muestreador m2 ON a.id_muestreador2 = m2.id_muestreador
                LEFT JOIN mae_empresaservicios es ON f.id_empresaservicio = es.id_empresaservicio
                LEFT JOIN mae_empresa emp ON f.id_empresa = emp.id_empresa
                LEFT JOIN mae_contacto co ON f.id_contacto = co.id_contacto
                LEFT JOIN mae_objetivomuestreo_ma om ON f.id_objetivomuestreo_ma = om.id_objetivomuestreo_ma
                LEFT JOIN mae_subarea sa ON f.id_subarea = sa.id_subarea
                LEFT JOIN mae_centro ce ON f.id_centro = ce.id_centro
                LEFT JOIN mae_lugaranalisis l ON f.id_lugaranalisis = l.id_lugaranalisis
                LEFT JOIN mae_rutas_ejecuciones_detalle red ON red.id_agendamam = a.id_agendamam
                ${whereClause}
                ORDER BY
                    CASE
                        WHEN a.fecha_muestreo IS NULL THEN 1
                        WHEN CAST(a.fecha_muestreo AS DATE) = '1900-01-01' THEN 1
                        ELSE 0
                    END ASC,
                    a.fecha_muestreo ASC,
                    CASE WHEN red.id_ejecucion IS NULL THEN 1 ELSE 0 END ASC,
                    red.id_ejecucion ASC,
                    red.orden ASC,
                    f.id_fichaingresoservicio DESC
            `);
            return result.recordset;
        } catch (error) {
            logger.error('Error fetching en proceso fichas:', error);
            throw error;
        }
    }

    async getAllFichas() {
        const pool = await getConnection();
        // Updated to use the correct Stored Procedure provided by user
        try {
            const result = await pool.request().execute('MAM_FichaComercial_ConsultaComercial');
            // Sort by id descending since the SP might not guarantee order
            if (result.recordset) {
                result.recordset.sort((a, b) => (b.id || b.id_fichaingresoservicio) - (a.id || a.id_fichaingresoservicio));
            }
            return result.recordset;
        } catch (error) {
            // Fallback to manual query only if SP fails (e.g. not present in DB)
            logger.warn('SP MAM_FichaComercial_ConsultaComercial failed, falling back to manual query', error);
            const resultFallback = await pool.request().query(`
            SELECT
            f.id_fichaingresoservicio as id,
                f.fichaingresoservicio as correlativo,
                f.fecha_fichacomercial as fecha,
                e.nombre_empresa as cliente,
                c.nombre_centro as centro,
                es.nombre_empresaservicios as empresa_servicio,
                om.nombre_objetivomuestreo_ma as objetivo,
                sa.nombre_subarea as subarea,
                f.responsablemuestreo as responsable,
                u.nombre_usuario as usuario,
                f.tipo_fichaingresoservicio as tipo_ficha,
                f.estado_ficha as estado,
                CASE WHEN f.id_validaciontecnica = 1 THEN 'Aprobada' 
                         WHEN f.id_validaciontecnica = 2 THEN 'Rechazada'
                         ELSE 'Pendiente' END as estado_tecnico
                FROM App_Ma_FichaIngresoServicio_ENC f
                LEFT JOIN mae_empresa e ON f.id_empresa = e.id_empresa
                LEFT JOIN mae_centro c ON f.id_centro = c.id_centro
                LEFT JOIN mae_empresaservicios es ON f.id_empresaservicio = es.id_empresaservicio
                LEFT JOIN mae_objetivomuestreo_ma om ON f.id_objetivomuestreo_ma = om.id_objetivomuestreo_ma
                LEFT JOIN mae_subarea sa ON f.id_subarea = sa.id_subarea
                LEFT JOIN mae_usuario u ON f.id_usuario = u.id_usuario
                ORDER BY f.id_fichaingresoservicio DESC
            `);
            return resultFallback.recordset;
        }
    }

    async getFichaById(id) {
        const io = await getConnection();
        const pool = await getConnection();
        const request = pool.request();
        // Param for legacy SP
        request.input('xunafichacomercial', sql.Numeric(10, 0), id);

        try {
            // 1. Get Encabezado (ENC) using legacy SP
            // 1. Get Encabezado (ENC) using legacy SP
            const requestEnc = pool.request();
            requestEnc.input('xunafichacomercial', sql.Numeric(10, 0), id);
            const resultEnc = await requestEnc.execute('MAM_FichaComercial_ConsultaComercial_ENC_unaficha');

            let ficha = null;
            if (!resultEnc.recordset || resultEnc.recordset.length === 0) {
                logger.warn(`Ficha ID ${id} not found via SP ENC. Attempting fallback query...`);

                const fallbackEnc = await pool.request()
                    .input('id', sql.Numeric(10, 0), id)
                    .query(`
                    SELECT f.*,
                        f.es_remuestreo,
                        f.id_ficha_original,
                        e.nombre_empresaservicios,
                        em.nombre_empresa,
                        c.nombre_centro,
                        ta.nombre_tipoagua,
                        (SELECT u.nombre_usuario FROM mae_usuario u WHERE u.id_usuario = f.id_usuario) as nombre_usuario
                    FROM App_Ma_FichaIngresoServicio_ENC f
                    LEFT JOIN mae_empresaservicios e ON f.id_empresaservicio = e.id_empresaservicio
                    LEFT JOIN mae_empresa em ON f.id_empresa = em.id_empresa
                    LEFT JOIN mae_centro c ON f.id_centro = c.id_centro
                    LEFT JOIN mae_tipoagua ta ON f.id_tipoagua = ta.id_tipoagua
                    WHERE f.id_fichaingresoservicio = @id
                `);

                if (!fallbackEnc.recordset || fallbackEnc.recordset.length === 0) {
                    logger.warn(`Ficha ID ${id} completely missing. Fallback returned 0 rows.`);
                    return null;
                }
                ficha = fallbackEnc.recordset[0];
            } else {
                ficha = resultEnc.recordset[0];
                
                // DATA ENRICHMENT: Si el SP no incluye campos de remuestreo, los buscamos manualmente
                if (ficha.es_remuestreo === undefined || ficha.es_remuestreo === null) {
                    const extraRes = await pool.request()
                        .input('id', sql.Numeric(10, 0), id)
                        .query('SELECT es_remuestreo, id_ficha_original FROM App_Ma_FichaIngresoServicio_ENC WHERE id_fichaingresoservicio = @id');
                    if (extraRes.recordset.length > 0) {
                        ficha.es_remuestreo = extraRes.recordset[0].es_remuestreo;
                        ficha.id_ficha_original = extraRes.recordset[0].id_ficha_original;
                    }
                }
            }
            // PATCH: Fetch real status from 'mae_validaciontecnica' (Correct source for Ficha Status).
            // Mapping it to 'nombre_estadomuestreo' to force Frontend display priority.
            try {
                const patchReq = pool.request();
                patchReq.input('pid', sql.Numeric(10, 0), id);
                const patchRes = await patchReq.query(`
                    SELECT vt.nombre_validaciontecnica, f.observaciones_comercial, f.observacion_muestreador
                    FROM App_Ma_FichaIngresoServicio_ENC f 
                    LEFT JOIN mae_validaciontecnica vt ON f.id_validaciontecnica = vt.id_validaciontecnica 
                    WHERE f.id_fichaingresoservicio = @pid
                `);

                if (patchRes.recordset.length > 0) {
                    const extra = patchRes.recordset[0];
                    // La observación se lee de la tabla: la ficha la muestra y la permite editar, venga o no en el procedimiento
                    ficha.observaciones_comercial = extra.observaciones_comercial;
                    ficha.observacion_muestreador = extra.observacion_muestreador;
                    if (extra.nombre_validaciontecnica) {
                        ficha.nombre_estadomuestreo = extra.nombre_validaciontecnica;
                        ficha.estado_ficha = extra.nombre_validaciontecnica; // UI Fix
                        ficha.nombre_validaciontecnica = extra.nombre_validaciontecnica; // Update both for consistency
                    }
                }
            } catch (errPatch) {
                logger.warn('Failed to patch nombre_validaciontecnica:', errPatch);
            }

            logger.info(`Ficha ID ${id} Encabezado retrieved.Obs: ${ficha.observaciones_comercial} `);

            // 2. Get Agenda (MUESTREOS) using legacy SP
            const requestAgenda = pool.request();
            requestAgenda.input('xunafichacomercial', sql.Numeric(10, 0), id);
            const resultAgenda = await requestAgenda.execute('MAM_FichaComercial_ConsultaComercial_Agenda_MUESTREOS_unaficha');
            // El procedimiento entrega una fila por cada frecuencia que tuvo la ficha, sin decir cuál está cancelada.
            const agendaRows = resultAgenda.recordset || [];
            ficha.agenda = agendaRows.length > 0 ? { ...agendaRows[agendaRows.length - 1] } : {};
            // La frecuencia vigente es la de las filas no canceladas (también la usa el formulario de edición al guardar).
            const vigente = filaVigente((await pool.request().input('id', sql.Numeric(10, 0), id).query(`
                SELECT a.id_frecuencia, a.frecuencia, a.frecuencia_factor, a.total_servicios, a.estado_caso, f.nombre_frecuencia
                FROM App_Ma_Agenda_MUESTREOS a LEFT JOIN mae_frecuencia f ON f.id_frecuencia = a.id_frecuencia
                WHERE a.id_fichaingresoservicio = @id ORDER BY a.id_agendamam`)).recordset);
            if (vigente) {
                const { estado_caso, ...frecuencia } = vigente;
                Object.assign(ficha.agenda, frecuencia);
            }
            logger.info(`Ficha ID ${id} Agenda retrieved.Inspector: ${ficha.agenda.nombre_inspector} `);

            // 3. Get Detalle (DET) using legacy SP
            const requestDet = pool.request();
            requestDet.input('xunafichacomercial', sql.Numeric(10, 0), id);
            let resultDet;
            try {
                resultDet = await requestDet.execute('MAM_FichaComercial_ConsultaComercial_DET_unaficha');
                ficha.detalles = resultDet.recordset || [];

                // DATA ENRICHMENT: F-01b — enriquecer detalles con nombre_normativa y nombre_normativareferencia POR ROW
                // (el SP a veces devuelve solo el id sin los nombres unidos)
                if (ficha.detalles.length > 0) {
                    const enrichmentRes = await pool.request()
                        .input('fid', sql.Numeric(10, 0), id)
                        .query(`
                            SELECT
                                d.id_referenciaanalisis,
                                d.id_normativa,
                                d.id_normativareferencia,
                                d.uf_individual,
                                n.nombre_normativa,
                                nr.nombre_normativareferencia
                            FROM App_Ma_FichaIngresoServicio_DET d
                            LEFT JOIN mae_normativa n ON d.id_normativa = n.id_normativa
                            LEFT JOIN mae_normativareferencia nr ON d.id_normativareferencia = nr.id_normativareferencia
                            WHERE d.id_fichaingresoservicio = @fid
                        `);

                    const enrichMap = enrichmentRes.recordset.reduce((acc, row) => {
                        acc[row.id_referenciaanalisis] = row;
                        return acc;
                    }, {});

                    ficha.detalles = ficha.detalles.map(d => {
                        const extra = enrichMap[d.id_referenciaanalisis] || {};
                        return {
                            ...d,
                            uf_individual: d.uf_individual || extra.uf_individual || 0,
                            id_normativa: d.id_normativa ?? extra.id_normativa,
                            id_normativareferencia: d.id_normativareferencia ?? extra.id_normativareferencia,
                            nombre_normativa: d.nombre_normativa || extra.nombre_normativa,
                            nombre_normativareferencia: d.nombre_normativareferencia || extra.nombre_normativareferencia
                        };
                    });
                }
            } catch (errDet) {
                logger.warn('SP MAM_FichaComercial_ConsultaComercial_DET_unaficha failed, trying fallback', errDet);
                ficha.detalles = [];
            }

            // FALLBACK / REPAIR: If SP returns empty but we know data exists (or to be safe)
            // Query App_Ma_FichaIngresoServicio_DET directly to get Analysis data
            if (ficha.detalles.length === 0) {
                try {
                    const fallbackDet = await pool.request().input('id', sql.Numeric(10, 0), id).query(`
                       SELECT 
                            d.*,
                            t.nombre_tecnica,
                            n.nombre_normativa,
                            nr.nombre_normativareferencia,
                            ra.id_referenciaanalisis,
                            l.nombre_laboratorioensayo,
                            l2.nombre_laboratorioensayo as nombre_laboratorioensayo_2,
                            te.nombre_tipoentrega
                        FROM App_Ma_FichaIngresoServicio_DET d
                        LEFT JOIN mae_tecnica t ON d.id_tecnica = t.id_tecnica
                        LEFT JOIN mae_normativa n ON d.id_normativa = n.id_normativa
                        LEFT JOIN mae_normativareferencia nr ON d.id_normativareferencia = nr.id_normativareferencia
                        LEFT JOIN mae_referenciaanalisis ra ON d.id_referenciaanalisis = ra.id_referenciaanalisis
                        LEFT JOIN mae_laboratorioensayo l ON d.id_laboratorioensayo = l.id_laboratorioensayo
                        LEFT JOIN mae_laboratorioensayo l2 ON d.id_laboratorioensayo_2 = l2.id_laboratorioensayo
                        LEFT JOIN mae_tipoentrega te ON d.id_tipoentrega = te.id_tipoentrega
                        WHERE d.id_fichaingresoservicio = @id AND d.activo = 1
                    `);
                    if (fallbackDet.recordset && fallbackDet.recordset.length > 0) {
                        ficha.detalles = fallbackDet.recordset;
                        logger.info(`Ficha ID ${id} Detalles retrieved via FALLBACK. Count: ${ficha.detalles.length}`);
                    }
                } catch (errFallback) {
                    logger.error('Fallback details query failed', errFallback);
                }
            }

            logger.info(`Ficha ID ${id} Detalles retrieved.Count: ${ficha.detalles.length} `);

            // 4. PARITY CHECK: Fetch raw params directly from tables to ensure Edit Mode works
            // Legacy SPs might exclude columns needed for React Edit
            try {
                const parityCheck = await pool.request().input('id', sql.Numeric(10, 0), id).query(`
                    SELECT TOP 1
                        e.instrumento_ambiental,
                        e.id_empresaservicio,
                        e.ma_punto_muestreo,
                        e.ma_coordenadas,
                        e.tipo_fichaingresoservicio,
                        e.id_lugaranalisis,
                        e.id_tipoagua,
                        e.ubicacion,
                        e.nombre_tabla_largo,
                        e.id_contacto,
                        e.id_objetivomuestreo_ma,
                        e.id_cargo,
                        e.id_tipomuestreo,
                        e.id_tipomuestra_ma,
                        e.id_tipomuestra,
                        e.id_subarea,
                        e.id_actividadmuestreo,
                        e.id_tipodescarga,
                        e.id_modalidad,
                        e.id_formacanal,
                        e.id_dispositivohidraulico,
                        a.frecuencia,
                        a.total_servicios,
                        a.frecuencia_factor,
                        a.id_frecuencia,
                        la.nombre_lugaranalisis,
                        em1.nombre_empresa AS nombre_empresa,
                        em1.email_empresa,
                        es2.nombre_empresaservicios,
                        c.nombre_centro,
                        c.codigo_centro,
                        c.ubicacion AS direccion_centro,
                        com.nombre_comuna,
                        reg.nombre_region,
                        co.nombre_contacto,
                        co.email_contacto,
                        obj.nombre_objetivomuestreo_ma,
                        car.nombre_cargo,
                        tm.nombre_tipomuestreo,
                        tma.nombre_tipomuestra_ma,
                        tm2.nombre_tipomuestra AS nombre_tipomuestra,
                        sa.nombre_subarea AS nombre_subarea,
                        act.nombre_actividadmuestreo,
                        td.nombre_tipodescarga,
                        mod.nombre_modalidad,
                        fc.nombre_formacanal,
                        dh.nombre_dispositivohidraulico,
                        t.nombre_tipoagua,
                        um1.nombre_umedida AS nombre_um_formacanal,
                        um2.nombre_umedida AS nombre_um_dispositivohidraulico,
                        e.id_um_formacanal,
                        e.id_um_dispositivohidraulico,
                        es2.email_empresaservicios,
                        es2.contacto_empresaservicios
                    FROM App_Ma_FichaIngresoServicio_ENC e
                    LEFT JOIN App_Ma_Agenda_MUESTREOS a ON e.id_fichaingresoservicio = a.id_fichaingresoservicio
                    LEFT JOIN mae_lugaranalisis la ON e.id_lugaranalisis = la.id_lugaranalisis
                    LEFT JOIN mae_empresa em1 ON e.id_empresa = em1.id_empresa
                    LEFT JOIN mae_empresaservicios es2 ON e.id_empresaservicio = es2.id_empresaservicio
                    LEFT JOIN mae_centro c ON e.id_centro = c.id_centro
                    LEFT JOIN mae_comuna com ON c.id_comuna = com.id_comuna
                    LEFT JOIN mae_region reg ON c.id_region = reg.id_region
                    LEFT JOIN mae_contacto co ON e.id_contacto = co.id_contacto
                    LEFT JOIN mae_objetivomuestreo_ma obj ON e.id_objetivomuestreo_ma = obj.id_objetivomuestreo_ma
                    LEFT JOIN mae_cargo car ON e.id_cargo = car.id_cargo
                    LEFT JOIN mae_tipomuestreo tm ON e.id_tipomuestreo = tm.id_tipomuestreo
                    LEFT JOIN mae_tipomuestra_ma tma ON e.id_tipomuestra_ma = tma.id_tipomuestra_ma
                    LEFT JOIN mae_tipomuestra tm2 ON e.id_tipomuestra = tm2.id_tipomuestra
                    LEFT JOIN mae_subarea sa ON e.id_subarea = sa.id_subarea
                    LEFT JOIN mae_actividadmuestreo act ON e.id_actividadmuestreo = act.id_actividadmuestreo
                    LEFT JOIN mae_tipodescarga td ON e.id_tipodescarga = td.id_tipodescarga
                    LEFT JOIN mae_modalidad mod ON e.id_modalidad = mod.id_modalidad
                    LEFT JOIN mae_formacanal fc ON e.id_formacanal = fc.id_formacanal
                    LEFT JOIN mae_dispositivohidraulico dh ON e.id_dispositivohidraulico = dh.id_dispositivohidraulico
                    LEFT JOIN mae_umedida um1 ON e.id_um_formacanal = um1.id_umedida
                    LEFT JOIN mae_umedida um2 ON e.id_um_dispositivohidraulico = um2.id_umedida
                    LEFT JOIN mae_tipoagua t ON e.id_tipoagua = t.id_tipoagua
                    WHERE e.id_fichaingresoservicio = @id
                `);

                if (parityCheck.recordset.length > 0) {
                    const raw = parityCheck.recordset[0];

                    // Merge raw data into ficha (Encabezado)
                    ficha.instrumento_ambiental = ficha.instrumento_ambiental ?? raw.instrumento_ambiental;
                    // Note: DB column is id_empresaservicio (singular), but frontend/params might expect plural key if legacy SP returned it.
                    ficha.id_empresaservicios = ficha.id_empresaservicios ?? raw.id_empresaservicio;
                    ficha.id_empresaservicio = ficha.id_empresaservicio ?? raw.id_empresaservicio;

                    ficha.ma_punto_muestreo = ficha.ma_punto_muestreo ?? raw.ma_punto_muestreo;
                    ficha.ma_coordenadas = ficha.ma_coordenadas ?? raw.ma_coordenadas;
                    ficha.tipo_fichaingresoservicio = ficha.tipo_fichaingresoservicio ?? raw.tipo_fichaingresoservicio;
                    ficha.id_lugaranalisis = ficha.id_lugaranalisis ?? raw.id_lugaranalisis;

                    ficha.id_tipoagua = ficha.id_tipoagua ?? raw.id_tipoagua;
                    ficha.ubicacion = ficha.ubicacion ?? raw.ubicacion;
                    ficha.nombre_tabla_largo = ficha.nombre_tabla_largo ?? raw.nombre_tabla_largo;

                    ficha.id_contacto = ficha.id_contacto ?? raw.id_contacto;
                    ficha.id_objetivomuestreo_ma = ficha.id_objetivomuestreo_ma ?? raw.id_objetivomuestreo_ma;
                    ficha.id_cargo = ficha.id_cargo ?? raw.id_cargo;
                    ficha.id_tipomuestreo = ficha.id_tipomuestreo ?? raw.id_tipomuestreo;
                    ficha.id_tipomuestra_ma = ficha.id_tipomuestra_ma ?? raw.id_tipomuestra_ma;
                    ficha.id_tipomuestra = ficha.id_tipomuestra ?? raw.id_tipomuestra;
                    ficha.id_subarea = ficha.id_subarea ?? raw.id_subarea;
                    ficha.id_actividadmuestreo = ficha.id_actividadmuestreo ?? raw.id_actividadmuestreo;
                    ficha.id_tipodescarga = ficha.id_tipodescarga ?? raw.id_tipodescarga;
                    ficha.id_modalidad = ficha.id_modalidad ?? raw.id_modalidad;
                    ficha.id_formacanal = ficha.id_formacanal ?? raw.id_formacanal;
                    ficha.id_dispositivohidraulico = ficha.id_dispositivohidraulico ?? raw.id_dispositivohidraulico;

                    ficha.codigo_centro = ficha.codigo_centro ?? raw.codigo_centro;
                    // Dirección del maestro de centros (mae_centro.ubicacion): la consulta de arriba la pedía, pero sin esta línea nunca llegaba a la
                    // pantalla y la ficha decía «Sin dirección registrada» aunque el centro la tuviera.
                    ficha.direccion_centro = ficha.direccion_centro ?? raw.direccion_centro;

                    // Helper to choose truthy and non-placeholder value
                    const val = (fVal, rVal) => {
                        if (fVal === null || fVal === undefined || fVal === '' || fVal === '-' || fVal === 'Sin Nombre') return rVal;
                        return fVal;
                    };

                    // Hydrate names
                    ficha.nombre_lugaranalisis = val(ficha.nombre_lugaranalisis, raw.nombre_lugaranalisis);
                    ficha.nombre_empresa = val(ficha.nombre_empresa, raw.nombre_empresa);
                    ficha.nombre_empresaservicios = val(ficha.nombre_empresaservicios, raw.nombre_empresaservicios);
                    ficha.email_empresa = null; // Removing from UI
                    ficha.nombre_contacto = (ficha.id_contacto === 0 || !ficha.id_contacto) ? raw.contacto_empresaservicios : val(ficha.nombre_contacto, raw.nombre_contacto);
                    ficha.email_contacto = (ficha.id_contacto === 0 || !ficha.id_contacto) ? (raw.email_empresaservicios || raw.email_contacto) : val(ficha.email_contacto, raw.email_contacto);
                    ficha.nombre_centro = val(ficha.nombre_centro, raw.nombre_centro);
                    ficha.nombre_comuna = val(ficha.nombre_comuna, raw.nombre_comuna);
                    ficha.nombre_region = val(ficha.nombre_region, raw.nombre_region);
                    ficha.nombre_objetivomuestreo_ma = val(ficha.nombre_objetivomuestreo_ma, raw.nombre_objetivomuestreo_ma);
                    ficha.nombre_cargo = val(ficha.nombre_cargo, raw.nombre_cargo);
                    ficha.nombre_tipomuestreo = val(ficha.nombre_tipomuestreo, raw.nombre_tipomuestreo);
                    ficha.nombre_tipomuestra_ma = val(ficha.nombre_tipomuestra_ma, raw.nombre_tipomuestra_ma);
                    ficha.nombre_tipomuestra = val(ficha.nombre_tipomuestra, raw.nombre_tipomuestra);
                    ficha.nombre_subarea = val(ficha.nombre_subarea, raw.nombre_subarea);
                    ficha.nombre_actividadmuestreo = val(ficha.nombre_actividadmuestreo, raw.nombre_actividadmuestreo);
                    ficha.nombre_tipodescarga = val(ficha.nombre_tipodescarga, raw.nombre_tipodescarga);
                    ficha.nombre_modalidad = val(ficha.nombre_modalidad, raw.nombre_modalidad);
                    ficha.nombre_formacanal = val(ficha.nombre_formacanal, raw.nombre_formacanal);
                    ficha.nombre_dispositivohidraulico = val(ficha.nombre_dispositivohidraulico, raw.nombre_dispositivohidraulico);
                    ficha.nombre_um_formacanal = val(ficha.nombre_um_formacanal, raw.nombre_um_formacanal);
                    ficha.nombre_um_dispositivohidraulico = val(ficha.nombre_um_dispositivohidraulico, raw.nombre_um_dispositivohidraulico);
                    ficha.id_um_formacanal = ficha.id_um_formacanal ?? raw.id_um_formacanal;
                    ficha.id_um_dispositivohidraulico = ficha.id_um_dispositivohidraulico ?? raw.id_um_dispositivohidraulico;

                    // Merge raw data into ficha.agenda
                    ficha.agenda = ficha.agenda || {};
                    ficha.agenda.frecuencia = ficha.agenda.frecuencia ?? raw.frecuencia;
                    ficha.agenda.total_servicios = ficha.agenda.total_servicios ?? raw.total_servicios;
                    ficha.agenda.frecuencia_factor = ficha.agenda.frecuencia_factor ?? raw.frecuencia_factor;
                    ficha.agenda.id_frecuencia = ficha.agenda.id_frecuencia ?? raw.id_frecuencia;
                }
            } catch (parityError) {
                logger.warn('Parity check failed:', parityError);
            }

            // FINAL FIX: Calculate estado_ficha using the SAME logic as the list SP
            // This ensures consistency between table list and detail view
            if (ficha.id_validaciontecnica !== undefined && ficha.id_validaciontecnica !== null) {
                let calculatedStatus;

                switch (Number(ficha.id_validaciontecnica)) {
                    case 3:
                        calculatedStatus = 'Pendiente Área Técnica';
                        break;
                    case 2:
                        calculatedStatus = 'Rechazada Área Técnica';
                        break;
                    case 1:
                        // Cuando Técnica aprueba, pasa automáticamente a Coordinación
                        calculatedStatus = 'Pendiente Área Coordinación';
                        break;
                    case 4:
                        calculatedStatus = 'Rechazada Área Coordinación';
                        break;
                    case 5:
                        // Cuando se asignan fechas y muestreadores
                        calculatedStatus = 'En Proceso';
                        break;
                    case 6:
                        calculatedStatus = 'Pendiente Programación';
                        break;
                    case 7:
                        calculatedStatus = 'Cancelado';
                        break;
                    case 0:
                        // ID 0 no tiene información, no mostrar
                        calculatedStatus = null;
                        break;
                    default:
                        // Fallback to existing estado_ficha or nombre_validaciontecnica
                        calculatedStatus = ficha.estado_ficha || ficha.nombre_validaciontecnica || 'VIGENTE';
                }

                if (calculatedStatus) {
                    ficha.estado_ficha = calculatedStatus;
                    ficha.nombre_estadomuestreo = calculatedStatus;
                    logger.info(`getFichaById: Calculated estado_ficha='${calculatedStatus}' from id_validaciontecnica=${ficha.id_validaciontecnica}`);
                }
            }

            return ficha;

        } catch (error) {
            logger.error('Error in getFichaById using SPs:', error);
            throw error;
        }
    }

    // --- History Helper ---
    // Helper function to get user name from database
    async getUserName(transaction, userId) {
        if (!userId) return 'Usuario';
        try {
            const userRequest = new sql.Request(transaction);
            userRequest.input('userId', sql.Numeric(10, 0), userId);
            const userResult = await userRequest.query('SELECT usuario FROM mae_usuario WHERE id_usuario = @userId');
            if (userResult.recordset.length > 0) {
                return userResult.recordset[0].usuario || 'Usuario';
            }
        } catch (error) {
            logger.warn('Error fetching user name:', error);
        }
        return 'Usuario';
    }

    // Observación de la ficha (en una visita, la de todos sus puntos). No cambia nada técnico, así que no devuelve la ficha a validación.
    async actualizarObservacionComercial(id, observacion, user) {
        const texto = String(observacion ?? '').trim();
        if (texto.length > 250) throw this._errorDatos('La observación no puede tener más de 250 caracteres.');
        const nuevo = texto || 'No Aplica';
        const pool = await getConnection();
        const grupo = await this.getGrupoDeFicha(id);
        const ids = grupo ? grupo.puntos.map((p) => Number(p.id_fichaingresoservicio)) : [Number(id)];
        const userId = user ? (user.id_usuario || user.id || 0) : 0;
        const transaction = new sql.Transaction(pool);
        await transaction.begin();
        try {
            const actualizadas = [];
            for (const idFicha of ids) {
                const actual = (await new sql.Request(transaction).input('id', sql.Numeric(10, 0), idFicha).query(
                    'SELECT observaciones_comercial obs, id_validaciontecnica v, estado_ficha FROM App_Ma_FichaIngresoServicio_ENC WHERE id_fichaingresoservicio = @id'
                )).recordset[0];
                if (!actual) throw this._errorDatos(`La ficha ${idFicha} no existe.`);
                if (![0, 1, 2, 3, 4, 5, 6].includes(Number(actual.v))) throw this._errorDatos(`La ficha ${idFicha} ya no se puede editar (está en otra etapa).`);
                if (String(actual.obs || '').trim() === nuevo) continue;
                await new sql.Request(transaction).input('id', sql.Numeric(10, 0), idFicha).input('obs', sql.VarChar(250), nuevo)
                    .query('UPDATE App_Ma_FichaIngresoServicio_ENC SET observaciones_comercial = @obs WHERE id_fichaingresoservicio = @id');
                const estado = String(actual.estado_ficha || '').trim();
                await this.logHistorial(transaction, {
                    idFicha, idUsuario: userId, accion: 'EDICION_OBSERVACION', estadoAnterior: estado, estadoNuevo: estado,
                    observacion: `Observación de la ficha: ${nuevo}`,
                });
                actualizadas.push(idFicha);
            }
            await transaction.commit();
            return { success: true, actualizadas };
        } catch (error) {
            try { await transaction.rollback(); } catch (_) { /* ya revertida */ }
            throw error;
        }
    }

    // Observación para el muestreador, por punto: `cambios` = [{ id, texto }] de fichas de la misma visita. No devuelve la ficha a validación.
    async actualizarObservacionMuestreador(id, cambios, user) {
        if (!Array.isArray(cambios) || cambios.length === 0) throw this._errorDatos('No hay observaciones que guardar.');
        const pool = await getConnection();
        const grupo = await this.getGrupoDeFicha(id);
        const permitidas = new Set(grupo ? grupo.puntos.map((p) => Number(p.id_fichaingresoservicio)) : [Number(id)]);
        const limpios = cambios.map((c) => ({ id: Number(c.id), texto: String(c.texto ?? '').trim() }));
        for (const c of limpios) {
            if (!permitidas.has(c.id)) throw this._errorDatos(`La ficha ${c.id} no pertenece a esta visita.`);
            if (c.texto.length > 500) throw this._errorDatos('La observación para el muestreador no puede tener más de 500 caracteres.');
        }
        const userId = user ? (user.id_usuario || user.id || 0) : 0;
        const transaction = new sql.Transaction(pool);
        await transaction.begin();
        try {
            const actualizadas = [];
            for (const c of limpios) {
                const actual = (await new sql.Request(transaction).input('id', sql.Numeric(10, 0), c.id).query(
                    'SELECT observacion_muestreador obs, id_validaciontecnica v, estado_ficha FROM App_Ma_FichaIngresoServicio_ENC WHERE id_fichaingresoservicio = @id'
                )).recordset[0];
                if (!actual) throw this._errorDatos(`La ficha ${c.id} no existe.`);
                if (![0, 1, 2, 3, 4, 5, 6].includes(Number(actual.v))) throw this._errorDatos(`La ficha ${c.id} ya no se puede editar (está en otra etapa).`);
                if (String(actual.obs || '').trim() === c.texto) continue;
                await new sql.Request(transaction).input('id', sql.Numeric(10, 0), c.id).input('obs', sql.VarChar(500), c.texto || null)
                    .query('UPDATE App_Ma_FichaIngresoServicio_ENC SET observacion_muestreador = @obs WHERE id_fichaingresoservicio = @id');
                const estado = String(actual.estado_ficha || '').trim();
                await this.logHistorial(transaction, {
                    idFicha: c.id, idUsuario: userId, accion: 'OBSERVACION_MUESTREADOR', estadoAnterior: estado, estadoNuevo: estado,
                    observacion: c.texto ? `Observación para el muestreador: ${c.texto}` : 'Se quitó la observación para el muestreador.',
                });
                actualizadas.push(c.id);
            }
            await transaction.commit();
            return { success: true, actualizadas };
        } catch (error) {
            try { await transaction.rollback(); } catch (_) { /* ya revertida */ }
            throw error;
        }
    }

    // Suma una observación para el muestreador en cualquier momento (sin validar la ficha): queda en todos los puntos de la visita,
    // con el área de quien la escribe. No cambia el estado de la ficha.
    async agregarIndicacionMuestreador(id, { texto, etapa }, user) {
        const limpio = String(texto ?? '').trim();
        if (!limpio) throw this._errorDatos('Escriba la observación para el muestreador.');
        if (!['tecnica', 'coordinacion'].includes(etapa)) throw this._errorDatos('Área no válida.');
        const pool = await getConnection();
        const grupo = await this.getGrupoDeFicha(id);
        const ids = grupo ? grupo.puntos.map((p) => Number(p.id_fichaingresoservicio)) : [Number(id)];
        const filas = (await pool.request().query(
            `SELECT id_fichaingresoservicio id, id_validaciontecnica v, estado_ficha FROM App_Ma_FichaIngresoServicio_ENC WHERE id_fichaingresoservicio IN (${ids.join(',')})`
        )).recordset.filter((f) => [0, 1, 2, 3, 4, 5, 6].includes(Number(f.v)));
        if (filas.length === 0) throw this._errorDatos('La ficha ya no admite observaciones para el muestreador (está cancelada o finalizada).');
        await this._exigirLargoIndicacion(pool, filas.map((f) => f.id), limpio, etapa);
        const userId = user ? (user.id_usuario || user.id || 0) : 0;
        const transaction = new sql.Transaction(pool);
        await transaction.begin();
        try {
            for (const f of filas) {
                await this._sumarIndicacionMuestreador(transaction, { id: Number(f.id), texto: limpio, etapa, userId, estado: String(f.estado_ficha || '').trim() });
            }
            await transaction.commit();
            return { success: true, puntos: filas.length };
        } catch (error) {
            try { await transaction.rollback(); } catch (_) { /* ya revertida */ }
            throw error;
        }
    }

    // Antes de validar una visita: la indicación tiene que caber en TODOS los puntos, para no aprobar unos y otros no.
    async _exigirLargoIndicacion(pool, ids, texto, etapa) {
        if (!String(texto ?? '').trim()) return;
        const filas = (await pool.request().query(
            `SELECT id_fichaingresoservicio id, observacion_muestreador obs FROM App_Ma_FichaIngresoServicio_ENC WHERE id_fichaingresoservicio IN (${ids.map(Number).join(',')})`
        )).recordset;
        for (const f of filas) this._textoConIndicacion(f.id, f.obs, texto, etapa);
    }

    _textoConIndicacion(id, actual, texto, etapa) {
        const completo = sumarIndicacion(actual, texto, etapa);
        if (completo && completo.length > LARGO_INDICACION) {
            throw this._errorDatos(`La observación para el muestreador de la ficha ${id} quedaría con ${completo.length} caracteres y el máximo es ${LARGO_INDICACION}. Acorte el texto.`);
        }
        return completo;
    }

    // Las observaciones de Técnica y Coordinación tienen un tope en la base: con una más larga SQL Server aborta la transacción.
    _exigirLargoObservacion(observaciones) {
        const largo = String(observaciones ?? '').length;
        if (largo > LARGO_OBSERVACION) throw this._errorDatos(`La observación tiene ${largo} caracteres y el máximo es ${LARGO_OBSERVACION}. Acorte el texto.`);
    }

    // Suma la indicación de Técnica o Coordinación a la ficha, dentro de la misma transacción de su validación
    async _sumarIndicacionMuestreador(transaction, { id, texto, etapa, userId, estado }) {
        if (!String(texto ?? '').trim()) return;
        const actual = (await new sql.Request(transaction).input('id', sql.Numeric(10, 0), id)
            .query('SELECT observacion_muestreador obs FROM App_Ma_FichaIngresoServicio_ENC WHERE id_fichaingresoservicio = @id')).recordset[0];
        const completo = this._textoConIndicacion(id, actual?.obs, texto, etapa);
        if (completo === null) return;
        await new sql.Request(transaction).input('id', sql.Numeric(10, 0), id).input('obs', sql.VarChar(LARGO_INDICACION), completo)
            .query('UPDATE App_Ma_FichaIngresoServicio_ENC SET observacion_muestreador = @obs WHERE id_fichaingresoservicio = @id');
        await this.logHistorial(transaction, {
            idFicha: id, idUsuario: userId, accion: 'OBSERVACION_MUESTREADOR', estadoAnterior: estado, estadoNuevo: estado,
            observacion: `Observación para el muestreador agregada por ${etapa === 'coordinacion' ? 'Coordinación' : 'el Área Técnica'}: ${String(texto).trim()}`,
        });
    }

    async logHistorial(transaction, { idFicha, idUsuario, accion, estadoAnterior, estadoNuevo, observacion }) {
        try {
            const request = new sql.Request(transaction);
            request.input('id_ficha', sql.Numeric(10, 0), idFicha);
            request.input('id_usuario', sql.Numeric(10, 0), idUsuario);
            request.input('accion', sql.VarChar(50), accion);
            request.input('estado_ant', sql.VarChar(50), estadoAnterior || '');
            request.input('estado_new', sql.VarChar(50), estadoNuevo || '');
            request.input('obs', sql.VarChar(sql.MAX), observacion || '');

            // F-01g: timestamp en hora local de Chile (Continental UTC-4 / UTC-3 con DST).
            // El DEFAULT de la columna fecha en BD usa GETUTCDATE(), causando offset.
            // Pasamos el datetime convertido a Santiago para que se guarde la hora local correcta.
            const chileNowStr = new Date().toLocaleString('en-US', { timeZone: 'America/Santiago' });
            const chileNow = new Date(chileNowStr);
            request.input('fecha', sql.DateTime, chileNow);

            await request.query(`
                INSERT INTO mae_ficha_historial(id_fichaingresoservicio, id_usuario, accion, estado_anterior, estado_nuevo, observacion, fecha)
                VALUES(@id_ficha, @id_usuario, @accion, @estado_ant, @estado_new, @obs, @fecha)
            `);
        } catch (error) {
            logger.error('Error logging history:', error);
            // Don't block main flow if history fails, but good to know
        }
    }

    async getHistorial(id) {
        try {
            const pool = await getConnection();
            const result = await pool.request()
                .input('id', sql.Numeric(10, 0), id)
                .query(`
            SELECT
            h.id_historial,
                h.fecha,
                h.accion,
                h.observacion,
                u.nombre_usuario,
                u.usuario as nombre_real,
                h.estado_anterior,
                h.estado_nuevo
                    FROM mae_ficha_historial h
                    LEFT JOIN mae_usuario u ON h.id_usuario = u.id_usuario
                    WHERE h.id_fichaingresoservicio = @id
                    ORDER BY h.fecha DESC
                `);
            const nota = (await pool.request().input('id', sql.Numeric(10, 0), id)
                .query('SELECT observacion_muestreador obs FROM App_Ma_FichaIngresoServicio_ENC WHERE id_fichaingresoservicio = @id')).recordset[0]?.obs;
            return completarHistorial(result.recordset, nota);
        } catch (error) {
            logger.error('Error getting history:', error);
            return [];
        }
    }


    // Una visita (grupo de varios puntos) no se puede aprobar sin la firma del observador: es obligatoria, una por visita. Cuenta como
    // registrada si algún punto de la visita tiene el nombre del observador (en instalación o en retiro). Una ficha que va sola no se revisa aquí.
    async _exigirFirmaObservadorDeVisita(id) {
        const grupo = await this.getGrupoDeFicha(id);
        if (!grupo || !grupo.puntos || grupo.puntos.length < 2) return;
        const ids = grupo.puntos.map((p) => Number(p.id_fichaingresoservicio));
        const pool = await getConnection();
        // El observador se registra durante la ejecución en terreno: antes de que algún punto se haya ejecutado no existe y no se puede exigir
        // (las aprobaciones técnica y de coordinación de una visita nueva ocurren antes de ejecutarla).
        const r = await pool.request().query(
            `SELECT
                SUM(CASE WHEN id_estadomuestreo = 3 OR instalacion_completado = 'S' OR retiro_completado = 'S' THEN 1 ELSE 0 END) AS ejecutados,
                SUM(CASE WHEN LTRIM(RTRIM(ISNULL(nombre_observadorterreno, ''))) <> '' OR LTRIM(RTRIM(ISNULL(nombre_observadorterreno_retiro, ''))) <> '' THEN 1 ELSE 0 END) AS con_observador
             FROM App_Ma_Agenda_MUESTREOS
             WHERE id_fichaingresoservicio IN (${ids.join(',')})`);
        const { ejecutados, con_observador } = r.recordset[0];
        if (!ejecutados) return; // visita aún sin ejecutar
        if (!con_observador) throw this._errorDatos('Falta registrar la firma del observador: la visita no se puede aprobar hasta que el muestreador la registre.');
    }

    async approveFicha(id, { observaciones, indicacionMuestreador, sinNotificar = false }, user) {
        this._exigirLargoObservacion(observaciones);
        await this._exigirFirmaObservadorDeVisita(id);
        const pool = await getConnection();
        const transaction = new sql.Transaction(pool);
        try {
            await transaction.begin();
            const request = new sql.Request(transaction);
            request.input('id', sql.Numeric(10, 0), id);
            request.input('obs', sql.VarChar(LARGO_OBSERVACION), observaciones || '');
            request.input('userId', sql.Numeric(10, 0), user.id);

            // Get current state (optional, for history) - Skipping for speed, assume known flow

            // 1 = Aprobada (Val Technique) — only if currently in Pendiente Técnica (3) or Rechazada Coord (4)
            await request.query("UPDATE App_Ma_FichaIngresoServicio_ENC SET id_validaciontecnica = 1, estado_ficha = 'Pendiente Área Coordinación', observaciones_jefaturatecnica = @obs WHERE id_fichaingresoservicio = @id AND id_validaciontecnica IN (3, 4)");

            // LOG HISTORY
            await this.logHistorial(transaction, {
                idFicha: id,
                idUsuario: user.id,
                accion: 'APROBACION_TECNICA',
                estadoAnterior: 'Pendiente Técnica',
                estadoNuevo: 'Pendiente Coordinación',
                observacion: observaciones || ''
            });
            await this._sumarIndicacionMuestreador(transaction, { id, texto: indicacionMuestreador, etapa: 'tecnica', userId: user.id, estado: 'Pendiente Coordinación' });

            await transaction.commit();

            // NOTIFICATION: Aprobada Técnica
            const notifDate = new Date();
            const notifFecha = notifDate.toLocaleDateString('es-CL', { day: '2-digit', month: 'long', year: 'numeric' });
            const notifHora = notifDate.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hour12: false });

            let notifUser = user ? (user.usuario || user.nombre_usuario || user.name) : null;

            // Fetch owner for notif (use pool — transaction is already committed)
            let ownerId = 0;
            try {
                const ownerReq = new sql.Request(pool);
                ownerReq.input('ownerFichaId', sql.Int, id);
                const ownerRes = await ownerReq.query('SELECT id_usuario FROM App_Ma_FichaIngresoServicio_ENC WHERE id_fichaingresoservicio = @ownerFichaId');
                if (ownerRes.recordset.length > 0) ownerId = ownerRes.recordset[0].id_usuario;
            } catch (e) { logger.warn('Could not fetch owner for notif', e); }

            notifUser = notifUser || 'Jefatura Técnica';

            if (!sinNotificar) this.getFichaContextForNotification(id, notifUser, 'Ficha Aprobada por Área Técnica', pool).then(baseContext => {
                unsService.trigger('FICHA_APROBADA_TECNICA', {
                    ...baseContext,
                    id_usuario_accion: user ? (user.id || user.id_usuario || 0) : 0,
                    id_usuario_propietario: ownerId,
                    OBSERVACION: observaciones || 'Validación técnica conforme.'
                }).catch(e => logger.warn('UNS trigger failed:', e));
            }).catch(e => logger.error('Error in getFichaContextForNotification', e));

            // AUDITORIA INMUTABLE
            auditService.log({
                usuario_id: user.id,
                area_key: 'it',
                modulo_nombre: 'Fichas de Ingreso',
                evento_tipo: 'APROBACION_TECNICA',
                entidad_nombre: 'App_Ma_FichaIngresoServicio_ENC',
                entidad_id: id,
                descripcion_humana: `El usuario ${notifUser} aprobó la ficha #${id} (Área Técnica)`,
                datos_nuevos: { observaciones },
                severidad: 1
            });

            return { success: true, message: 'Ficha aprobada técnica' };
        } catch (error) {
            await transaction.rollback().catch(() => {});
            throw error;
        }
    }

    // Si la ficha es un punto de una visita (varios puntos), aprobar o rechazar SIEMPRE se hace con toda la visita: nunca un punto solo.
    async esParteDeVisita(id) {
        const g = await this.getGrupoDeFicha(id);
        return !!g && g.total > 1;
    }

    // Aprueba de una vez TODOS los puntos de la visita a la que pertenece la ficha `id` (los que están pendientes en esa etapa), con las
    // mismas observaciones. Se envía un solo aviso (el de la ficha desde la que se aprueba). etapa: 'tecnica' | 'coordinacion'.
    // Una ficha que no es parte de un grupo se aprueba sola.
    async aprobarVisita(id, { observaciones, indicacionMuestreador, etapa }, user) {
        this._exigirLargoObservacion(observaciones);
        await this._exigirFirmaObservadorDeVisita(id);
        const pool = await getConnection();
        const grupo = await this.getGrupoDeFicha(id);
        const ids = grupo ? grupo.puntos.map((p) => Number(p.id_fichaingresoservicio)) : [Number(id)];
        const estados = (await pool.request().query(
            `SELECT id_fichaingresoservicio, id_validaciontecnica FROM App_Ma_FichaIngresoServicio_ENC WHERE id_fichaingresoservicio IN (${ids.join(',')})`
        )).recordset;
        const valida = etapa === 'coordinacion' ? [1] : [3, 4];
        const pendientes = estados.filter((e) => valida.includes(Number(e.id_validaciontecnica))).map((e) => Number(e.id_fichaingresoservicio));
        // la ficha desde la que se aprueba va primero: es la que avisa
        pendientes.sort((a, b) => (a === Number(id) ? -1 : b === Number(id) ? 1 : a - b));
        if (pendientes.length === 0) throw this._errorDatos('Ningún punto de la visita está pendiente en esta etapa.');
        await this._exigirLargoIndicacion(pool, pendientes, indicacionMuestreador, etapa);
        const aprobados = [];
        const fallidos = [];
        const aprobarUno = (idPunto, i) => (etapa === 'coordinacion'
            ? this.approveCoordinacion(idPunto, { observaciones, indicacionMuestreador, sinNotificar: i > 0 }, user)
            : this.approveFicha(idPunto, { observaciones, indicacionMuestreador, sinNotificar: i > 0 }, user));
        logger.info(`[aprobarVisita] etapa ${etapa}: ficha ${id}, grupo con ${ids.length} puntos, pendientes en esta etapa: ${pendientes.join(', ')}`);
        for (let i = 0; i < pendientes.length; i++) {
            try {
                try {
                    await aprobarUno(pendientes[i], i);
                } catch (e1) {
                    // Un fallo puntual (bloqueo o interbloqueo en la base) no debe dejar a un punto sin aprobar: se reintenta una vez
                    if (e1.statusCode) throw e1;
                    logger.warn(`[aprobarVisita] ficha ${pendientes[i]} falló (${e1.message}); se reintenta una vez`);
                    await new Promise((r) => setTimeout(r, 500));
                    await aprobarUno(pendientes[i], i);
                }
                aprobados.push(pendientes[i]);
            } catch (e) {
                logger.error(`[aprobarVisita] no se pudo aprobar la ficha ${pendientes[i]} (etapa ${etapa}): ${e.message}`, { stack: e.stack });
                fallidos.push({ id: pendientes[i], error: e.message });
            }
        }
        logger.info(`[aprobarVisita] etapa ${etapa}: aprobados ${aprobados.join(', ') || '-'}; fallidos ${fallidos.map((f) => f.id).join(', ') || '-'}`);
        return { aprobados, fallidos, total: ids.length };
    }

    // Devuelve a Comercial de una vez TODOS los puntos de la visita de la ficha `id` que están pendientes en esa etapa (técnica o coordinación), con el
    // mismo motivo. Es el rechazo de la visita completa: antes solo se podía rechazar un punto y los demás quedaban esperando. Un solo aviso (el
    // de la ficha desde la que se rechaza). Una ficha que no es parte de un grupo se rechaza sola.
    async rechazarVisita(id, { observaciones, indicacionMuestreador, etapa }, user) {
        if (!String(observaciones || '').trim()) throw this._errorDatos('Para devolver la visita debe indicar el motivo.');
        this._exigirLargoObservacion(observaciones);
        const pool = await getConnection();
        const grupo = await this.getGrupoDeFicha(id);
        const ids = grupo ? grupo.puntos.map((p) => Number(p.id_fichaingresoservicio)) : [Number(id)];
        const estados = (await pool.request().query(
            `SELECT id_fichaingresoservicio, id_validaciontecnica FROM App_Ma_FichaIngresoServicio_ENC WHERE id_fichaingresoservicio IN (${ids.join(',')})`
        )).recordset;
        const valida = etapa === 'coordinacion' ? [1, 6] : [0, 3, 4];
        const pendientes = estados.filter((e) => valida.includes(Number(e.id_validaciontecnica))).map((e) => Number(e.id_fichaingresoservicio));
        pendientes.sort((a, b) => (a === Number(id) ? -1 : b === Number(id) ? 1 : a - b));
        if (pendientes.length === 0) throw this._errorDatos('Ningún punto de la visita está pendiente en esta etapa.');
        await this._exigirLargoIndicacion(pool, pendientes, indicacionMuestreador, etapa);
        const rechazados = [];
        const fallidos = [];
        const rechazarUno = (idPunto, i) => (etapa === 'coordinacion'
            ? this.reviewCoordinacion(idPunto, { observaciones, indicacionMuestreador, sinNotificar: i > 0 }, user)
            : this.rejectFicha(idPunto, { observaciones, indicacionMuestreador, sinNotificar: i > 0 }, user));
        logger.info(`[rechazarVisita] etapa ${etapa}: ficha ${id}, grupo con ${ids.length} puntos, pendientes en esta etapa: ${pendientes.join(', ')}`);
        for (let i = 0; i < pendientes.length; i++) {
            try {
                try {
                    await rechazarUno(pendientes[i], i);
                } catch (e1) {
                    if (e1.statusCode) throw e1;
                    logger.warn(`[rechazarVisita] ficha ${pendientes[i]} falló (${e1.message}); se reintenta una vez`);
                    await new Promise((r) => setTimeout(r, 500));
                    await rechazarUno(pendientes[i], i);
                }
                rechazados.push(pendientes[i]);
            } catch (e) {
                logger.error(`[rechazarVisita] no se pudo devolver la ficha ${pendientes[i]} (etapa ${etapa}): ${e.message}`, { stack: e.stack });
                fallidos.push({ id: pendientes[i], error: e.message });
            }
        }
        logger.info(`[rechazarVisita] etapa ${etapa}: devueltos ${rechazados.join(', ') || '-'}; fallidos ${fallidos.map((f) => f.id).join(', ') || '-'}`);
        return { rechazados, fallidos, total: ids.length };
    }

    // Cancela una visita COMPLETA (por ejemplo, una visita duplicada o creada por error): cada ficha queda CANCELADA con el mismo motivo y la visita
    // se deshace. No se borra nada. Mismas reglas que cancelar una ficha suelta (no se cancela un punto ya ejecutado, iniciado en terreno, con
    // documentos enviados o con caso de laboratorio) y todo o nada: si un punto no se puede cancelar, no se cancela ninguno.
    async cancelarVisita(id, { idMotivo, observacion }, user) {
        if (!Number(idMotivo)) throw this._errorDatos('Debe indicar el motivo de la cancelación.');
        if (!String(observacion || '').trim()) throw this._errorDatos('Debe escribir una observación para cancelar la visita.');
        const grupo = await this.getGrupoDeFicha(id);
        if (!grupo) throw this._errorDatos('La ficha no forma parte de una visita: cancélela como ficha.');
        const ids = grupo.puntos.map((p) => Number(p.id_fichaingresoservicio));
        const pool = await getConnection();
        const userId = user ? (user.id_usuario || user.id || 0) : 0;
        const quien = user?.nombre_usuario || user?.usuario || user?.nombre || 'Usuario';
        // El contexto se lee antes: al cancelar, los puntos salen del grupo y ya no se sabría que era una visita.
        const contexto = await this.getFichaContextForNotification(ids[0], quien, 'Cancelación', pool);
        const transaction = new sql.Transaction(pool);
        const despues = []; // auditorías que se escriben solo si la transacción se confirma
        await transaction.begin();
        try {
            // Sale del grupo primero: cancelarFicha no cancela fichas que siguen dentro de una visita.
            await new sql.Request(transaction).input('g', sql.Int, grupo.id_grupo).query('DELETE FROM App_Ma_GrupoMuestreo_Ficha WHERE id_grupo = @g');
            await new sql.Request(transaction).input('g', sql.Int, grupo.id_grupo).query('DELETE FROM App_Ma_GrupoMuestreo WHERE id_grupo = @g');
            for (const idFicha of ids) {
                await this.cancelarFicha({ id: idFicha, idMotivo, observacion, user }, { transaction, despues });
                await this.logHistorial(transaction, {
                    idFicha, idUsuario: userId, accion: 'GRUPO_MUESTREO', estadoAnterior: '', estadoNuevo: '',
                    observacion: `Visita cancelada completa (grupo de muestreo #${grupo.id_grupo}, ${ids.length} puntos).`,
                });
            }
            await transaction.commit();
            despues.forEach((fn) => { try { fn(); } catch (e) { logger.warn(`[cancelarVisita] auditoría: ${e.message}`); } });
            this._avisarCancelacion({ idFicha: ids[0], contexto, alcance: 'visita', puntos: grupo.puntos.map((p) => String(p.punto || '').trim()).filter(Boolean), idMotivo, observacion, user });
            return { success: true, canceladas: ids, id_grupo: grupo.id_grupo };
        } catch (error) {
            try { await transaction.rollback(); } catch (_) { /* ya revertida */ }
            throw error;
        }
    }

    // Quita puntos de una visita: cada ficha quitada se CANCELA con un motivo (no se borra nada) y deja de ser parte de la visita. Mismas reglas
    // que cancelar una ficha: no se puede si el punto ya se ejecutó, el muestreador empezó, se enviaron sus documentos o tiene caso de laboratorio.
    // Todo en una transacción: si un punto no se puede quitar, no se quita ninguno. Debe quedar al menos un punto; si queda uno solo, la visita
    // se deshace y ese punto pasa a ser una ficha suelta. Los puntos que quedan vuelven a validación técnica.
    async quitarPuntosDeVisita(id, { ids, idMotivo, observacion }, user) {
        const aQuitar = [...new Set((ids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
        if (aQuitar.length === 0) throw this._errorDatos('No hay puntos que quitar.');
        if (!Number(idMotivo)) throw this._errorDatos('Debe indicar el motivo.');
        if (!String(observacion || '').trim()) throw this._errorDatos('Debe escribir una observación para quitar puntos.');
        const grupo = await this.getGrupoDeFicha(id);
        if (!grupo) throw this._errorDatos('La ficha no forma parte de una visita.');
        const todos = grupo.puntos.map((p) => Number(p.id_fichaingresoservicio));
        const ajenos = aQuitar.filter((x) => !todos.includes(x));
        if (ajenos.length > 0) throw this._errorDatos(`Las fichas ${ajenos.join(', ')} no pertenecen a esta visita.`);
        const quedan = todos.filter((x) => !aQuitar.includes(x));
        if (quedan.length === 0) throw this._errorDatos('La visita debe conservar al menos un punto.');

        const pool = await getConnection();
        const userId = user ? (user.id_usuario || user.id || 0) : 0;
        const quien = user?.nombre_usuario || user?.usuario || user?.nombre || 'Usuario';
        // El contexto se lee antes: al cancelar, los puntos salen del grupo y ya no se sabría que era una visita.
        const contexto = await this.getFichaContextForNotification(aQuitar[0], quien, 'Cancelación', pool);
        const transaction = new sql.Transaction(pool);
        const despues = []; // auditorías que se escriben solo si la transacción se confirma
        await transaction.begin();
        try {
            for (const idFicha of aQuitar) {
                // Sale de la visita primero: cancelarFicha no cancela fichas que siguen dentro de un grupo.
                await new sql.Request(transaction).input('f', sql.Numeric(10, 0), idFicha)
                    .query('DELETE FROM App_Ma_GrupoMuestreo_Ficha WHERE id_fichaingresoservicio = @f');
                await this.cancelarFicha({ id: idFicha, idMotivo, observacion, user }, { transaction, despues });
                await this.logHistorial(transaction, {
                    idFicha, idUsuario: userId, accion: 'GRUPO_MUESTREO', estadoAnterior: '', estadoNuevo: '',
                    observacion: `Ficha quitada de la visita (grupo de muestreo #${grupo.id_grupo}) y cancelada.`,
                });
            }
            let grupoDisuelto = false;
            if (quedan.length === 1) {
                // Una visita de un solo punto no existe: el punto que queda pasa a ser una ficha suelta.
                await new sql.Request(transaction).input('g', sql.Int, grupo.id_grupo).query('DELETE FROM App_Ma_GrupoMuestreo_Ficha WHERE id_grupo = @g');
                await new sql.Request(transaction).input('g', sql.Int, grupo.id_grupo).query('DELETE FROM App_Ma_GrupoMuestreo WHERE id_grupo = @g');
                grupoDisuelto = true;
            }
            const reenviados = await this._reenviarVisitaATecnica(transaction, quedan, user, 'Se quitaron puntos de la visita: vuelve a validación técnica');
            await transaction.commit();
            despues.forEach((fn) => { try { fn(); } catch (e) { logger.warn(`[quitarPuntosDeVisita] auditoría: ${e.message}`); } });
            await this._regenerarDocumentosDe(quedan);
            this._avisarCancelacion({ idFicha: aQuitar[0], contexto, alcance: 'puntos', puntos: grupo.puntos.filter((p) => aQuitar.includes(Number(p.id_fichaingresoservicio))).map((p) => String(p.punto || '').trim()).filter(Boolean), idMotivo, observacion, user });
            return { success: true, quitados: aQuitar, quedan, grupoDisuelto, reenviados, id_grupo: grupo.id_grupo };
        } catch (error) {
            try { await transaction.rollback(); } catch (_) { /* ya revertida */ }
            throw error;
        }
    }

    // Agrega puntos nuevos a una visita que ya existe (cada uno es una ficha más del mismo grupo). Los datos comunes (cliente, centro, objetivo,
    // frecuencia…) salen de `antecedentes`, igual que al crear la visita; cada punto trae su ubicación, sus análisis y su parte del costo operativo
    // (`costoOperativo.uf`, ya repartido entre todos los puntos por quien llama). Todo en una transacción: si un punto falla no se crea ninguno.
    // Los puntos de la visita vuelven a validación técnica. No se avisa por cada ficha nueva.
    async agregarPuntosAVisita(id, { antecedentes, puntos, observaciones = '' }, user) {
        if (!antecedentes || typeof antecedentes !== 'object') throw this._errorDatos('Faltan los antecedentes de la visita.');
        if (!Array.isArray(puntos) || puntos.length === 0) throw this._errorDatos('No hay puntos nuevos que agregar.');
        const pool = await getConnection();
        let grupo = await this.getGrupoDeFicha(id);
        // Una ficha suelta pasa a ser una visita al agregarle puntos: ella queda como el primero. El grupo se crea dentro de la transacción.
        let suelta = null;
        if (!grupo) {
            suelta = (await pool.request().input('id', sql.Numeric(10, 0), Number(id)).query(
                'SELECT id_fichaingresoservicio id, id_empresa, id_centro, ma_punto_muestreo punto FROM App_Ma_FichaIngresoServicio_ENC WHERE id_fichaingresoservicio = @id'
            )).recordset[0];
            if (!suelta) throw this._errorDatos('La ficha no existe.', 404);
            await this._exigirSinEjecucion(pool, [Number(suelta.id)], 'agregar puntos');
            grupo = { id_grupo: null, puntos: [{ id_fichaingresoservicio: Number(suelta.id), punto: suelta.punto }] };
        }
        const existentes = grupo.puntos.map((p) => Number(p.id_fichaingresoservicio));
        const nombresExistentes = new Set(grupo.puntos.map((p) => String(p.punto || '').trim().toLowerCase()));
        const nuevos = puntos.map((p) => ({ ...p, puntoMuestreo: String(p.puntoMuestreo || '').trim() }));
        const vistos = new Set();
        for (const p of nuevos) {
            if (!p.puntoMuestreo) throw this._errorDatos('Todos los puntos nuevos necesitan un nombre.');
            const k = p.puntoMuestreo.toLowerCase();
            if (nombresExistentes.has(k) || vistos.has(k)) throw this._errorDatos(`El punto "${p.puntoMuestreo}" está repetido.`);
            vistos.add(k);
            if (!Array.isArray(p.analisis) || p.analisis.length === 0) throw this._errorDatos(`El punto "${p.puntoMuestreo}" no tiene análisis.`);
        }
        const estados = (await pool.request().query(
            `SELECT id_fichaingresoservicio id, id_validaciontecnica v FROM App_Ma_FichaIngresoServicio_ENC WHERE id_fichaingresoservicio IN (${existentes.join(',')})`
        )).recordset;
        const bloqueadas = estados.filter((e) => ![0, 1, 2, 3, 4, 5, 6].includes(Number(e.v))).map((e) => e.id);
        if (bloqueadas.length > 0) throw this._errorDatos(`No se pueden agregar puntos: las fichas ${bloqueadas.join(', ')} ya están en otra etapa.`);
        await this._exigirSinEjecucion(pool, estados.filter((e) => [5, 6].includes(Number(e.v))).map((e) => e.id), 'agregar puntos');

        const userId = user ? (user.id_usuario || user.id || 0) : 0;
        const observacionDeLaVisita = String((await pool.request().query(
            `SELECT observaciones_comercial obs FROM App_Ma_FichaIngresoServicio_ENC WHERE id_fichaingresoservicio = ${existentes[0]}`
        )).recordset[0]?.obs || '').trim();
        const indicaciones = (await pool.request().query(
            `SELECT DISTINCT LTRIM(RTRIM(ISNULL(observacion_muestreador, ''))) obs FROM App_Ma_FichaIngresoServicio_ENC WHERE id_fichaingresoservicio IN (${existentes.join(',')})`
        )).recordset;
        const indicacionComun = indicaciones.length === 1 ? indicaciones[0].obs : '';
        const transaction = new sql.Transaction(pool);
        await transaction.begin();
        try {
            const creados = [];
            const despues = [];
            for (const p of nuevos) {
                const r = await this.createFicha({
                    antecedentes: {
                        ...antecedentes,
                        puntoMuestreo: p.puntoMuestreo,
                        zona: p.zona ?? '',
                        utmNorte: p.utmNorte ?? '',
                        utmEste: p.utmEste ?? '',
                        refGoogle: p.refGoogle ?? '',
                        ubicacion_lat: null,
                        ubicacion_lon: null,
                    },
                    analisis: p.analisis,
                    costoOperativo: p.costoOperativo || { activo: true, uf: 0 },
                    observaciones: observacionDeLaVisita || 'No Aplica',
                    observacionMuestreador: indicacionComun,
                    user: user || { id: userId },
                }, { transaction, sinNotificar: true });
                creados.push(r.id);
                despues.push(r.despuesDeConfirmar);
            }
            if (suelta) {
                grupo.id_grupo = (await new sql.Request(transaction)
                    .input('empresa', sql.Numeric(10, 0), suelta.id_empresa)
                    .input('centro', sql.Numeric(10, 0), suelta.id_centro)
                    .input('usuario', sql.Numeric(10, 0), userId || null)
                    .query('INSERT INTO App_Ma_GrupoMuestreo (id_empresa, id_centro, creado_por) OUTPUT INSERTED.id_grupo VALUES (@empresa, @centro, @usuario)')).recordset[0].id_grupo;
                await new sql.Request(transaction).input('g', sql.Int, grupo.id_grupo).input('f', sql.Numeric(10, 0), suelta.id)
                    .query('INSERT INTO App_Ma_GrupoMuestreo_Ficha (id_grupo, id_fichaingresoservicio, orden) VALUES (@g, @f, 1)');
                await this.logHistorial(transaction, {
                    idFicha: Number(suelta.id), idUsuario: userId, accion: 'GRUPO_MUESTREO', estadoAnterior: '', estadoNuevo: '',
                    observacion: `La ficha pasó a ser el primer punto de una visita (grupo de muestreo #${grupo.id_grupo}).`,
                });
            }
            const mx = (await new sql.Request(transaction).input('g', sql.Int, grupo.id_grupo)
                .query('SELECT ISNULL(MAX(orden), 0) AS mx FROM App_Ma_GrupoMuestreo_Ficha WHERE id_grupo = @g')).recordset[0].mx;
            for (const [i, idFicha] of creados.entries()) {
                await new sql.Request(transaction)
                    .input('g', sql.Int, grupo.id_grupo)
                    .input('f', sql.Numeric(10, 0), idFicha)
                    .input('o', sql.Int, Number(mx) + i + 1)
                    .query('INSERT INTO App_Ma_GrupoMuestreo_Ficha (id_grupo, id_fichaingresoservicio, orden) VALUES (@g, @f, @o)');
                await this.logHistorial(transaction, {
                    idFicha, idUsuario: userId, accion: 'GRUPO_MUESTREO', estadoAnterior: '', estadoNuevo: '',
                    observacion: `Ficha agregada como punto ${existentes.length + i + 1} de la visita (grupo de muestreo #${grupo.id_grupo}).`,
                });
            }
            const reenviados = await this._reenviarVisitaATecnica(transaction, existentes, user, 'Se agregaron puntos a la visita: vuelve a validación técnica');
            await transaction.commit();
            for (const fn of despues) { try { await fn(); } catch (e) { logger.warn('Post-creación de punto agregado:', e); } }
            return { success: true, creados, id_grupo: grupo.id_grupo, reenviados };
        } catch (error) {
            logger.error('Error agregando puntos a la visita:', error);
            try { await transaction.rollback(); } catch (_) { /* ya revertida */ }
            throw this._errorGrupo ? this._errorGrupo(error) : error;
        }
    }

    // Toda edición de una visita la devuelve a validación técnica (igual que editar una ficha suelta): los puntos que estaban rechazados o esperando
    // coordinación vuelven a «Pendiente Técnica». Los que ya están ahí no cambian. Devuelve los ids que se movieron.
    async _reenviarVisitaATecnica(transaction, ids, user, motivo) {
        const lista = ids.map(Number).filter((n) => Number.isFinite(n));
        if (lista.length === 0) return [];
        const afectados = (await new sql.Request(transaction).query(
            `SELECT id_fichaingresoservicio id, estado_ficha FROM App_Ma_FichaIngresoServicio_ENC WHERE id_fichaingresoservicio IN (${lista.join(',')}) AND id_validaciontecnica IN (1, 2, 4, 5, 6)`
        )).recordset;
        for (const a of afectados) {
            await new sql.Request(transaction).input('id', sql.Numeric(10, 0), a.id)
                .query("UPDATE App_Ma_FichaIngresoServicio_ENC SET id_validaciontecnica = 3, estado_ficha = 'PENDIENTE TÉCNICA' WHERE id_fichaingresoservicio = @id");
            await this.logHistorial(transaction, { idFicha: a.id, idUsuario: user?.id || 0, accion: 'REENVIO_A_TECNICA', estadoAnterior: String(a.estado_ficha || ''), estadoNuevo: 'Pendiente Técnica', observacion: motivo });
        }
        return afectados.map((a) => Number(a.id));
    }

    // Edita una visita desde «Editar visita»: `antecedentes` (lo común a todos los puntos; cada punto conserva su nombre, zona, coordenadas y mapa) y/o
    // `analisisPorFicha` ([{ id, analisis, costoOperativo }], los análisis y el precio de cada punto). Todo se guarda en una sola transacción: o se guardan todos los puntos o ninguno.
    async actualizarVisita(id, { antecedentes = null, analisisPorFicha = null, observaciones = '' }, user) {
        const hayAnalisis = Array.isArray(analisisPorFicha) && analisisPorFicha.length > 0;
        if (!antecedentes && !hayAnalisis) throw this._errorDatos('No hay nada que guardar.');
        const pool = await getConnection();
        const grupo = await this.getGrupoDeFicha(id);
        const ids = grupo ? grupo.puntos.map((p) => Number(p.id_fichaingresoservicio)) : [Number(id)];
        const filas = (await pool.request().query(
            `SELECT id_fichaingresoservicio id, ma_punto_muestreo, ma_coordenadas, referencia_googlemaps, ubicacion_lat, ubicacion_lon, id_validaciontecnica v
             FROM App_Ma_FichaIngresoServicio_ENC WHERE id_fichaingresoservicio IN (${ids.join(',')})`
        )).recordset;
        const bloqueadas = filas.filter((f) => ![0, 1, 2, 3, 4, 5, 6].includes(Number(f.v))).map((f) => f.id);
        if (bloqueadas.length > 0) throw this._errorDatos(`No se puede editar la visita: las fichas ${bloqueadas.join(', ')} ya están en otra etapa.`);
        // Con servicios ya ejecutados los antecedentes (centro, programa, etc.) no cambian, pero los análisis sí: valen para los muestreos que faltan.
        // Si llegan antecedentes junto con análisis no se rechaza: se guardan los análisis y los antecedentes se ignoran (se avisa en la respuesta).
        // Con antecedentes solos, sin análisis, se rechaza como siempre.
        let antecedentesIgnorados = false;
        if (antecedentes) {
            try { await this._exigirSinEjecucion(pool, filas.filter((f) => [5, 6].includes(Number(f.v))).map((f) => f.id), 'editar la visita'); }
            catch (e) {
                if (e.statusCode === 409 && hayAnalisis) { antecedentes = null; antecedentesIgnorados = true; } else throw e;
            }
        }
        if (hayAnalisis) {
            for (const a of analisisPorFicha) {
                if (!ids.includes(Number(a.id))) throw this._errorDatos(`La ficha ${a.id} no pertenece a esta visita.`);
                if (!Array.isArray(a.analisis) || a.analisis.length === 0) throw this._errorDatos(`La ficha ${a.id} quedaría sin análisis.`);
            }
        }
        // Todo o nada: los antecedentes y el análisis de TODOS los puntos, y el reenvío a validación técnica, se guardan en UNA transacción. Si algo falla
        // no se guarda nada (la visita queda como estaba). Un bloqueo transitorio de la base (deadlock) se reintenta una vez entero.
        const ejecutar = async () => {
            const tx = new sql.Transaction(pool);
            await tx.begin();
            const despues = [];
            const resumenMuestreos = { actualizados: 0, conservados: 0 };
            try {
                const actualizados = [];
                if (antecedentes) {
                    for (const f of filas) {
                        const m = String(f.ma_coordenadas || '').match(/^(.*?) UTM ([\d.,]*)E ([\d.,]*)S/);
                        const propios = {
                            puntoMuestreo: f.ma_punto_muestreo || '',
                            zona: m ? m[1] : String(f.ma_coordenadas || ''),
                            utmNorte: m ? m[2] : '',
                            utmEste: m ? m[3] : '',
                            refGoogle: f.referencia_googlemaps || '',
                            ubicacion_lat: f.ubicacion_lat ?? null,
                            ubicacion_lon: f.ubicacion_lon ?? null,
                        };
                        await this.updateFicha(Number(f.id), { antecedentes: { ...antecedentes, ...propios }, analisis: [], soloAntecedentes: true, observaciones }, user, { transaction: tx, despues });
                        actualizados.push(Number(f.id));
                    }
                }
                if (hayAnalisis) {
                    for (const a of analisisPorFicha) {
                        await this.updateFicha(Number(a.id), { antecedentes: {}, analisis: a.analisis, costoOperativo: a.costoOperativo, soloAnalisis: true, observaciones }, user, { transaction: tx, despues, resumenMuestreos });
                        actualizados.push(Number(a.id));
                    }
                }
                const unicos = [...new Set(actualizados)];
                const reenviados = await this._reenviarVisitaATecnica(tx, unicos, user, 'Visita editada: vuelve a validación técnica');
                await tx.commit();
                for (const fn of despues) { try { fn(); } catch (e) { logger.warn('[actualizarVisita] post-confirmación:', e); } }
                return { actualizados: unicos, fallidos: [], reenviados, total: ids.length, muestreosAjustados: resumenMuestreos.actualizados, muestreosSinCambio: resumenMuestreos.conservados, antecedentesIgnorados };
            } catch (e) {
                try { await tx.rollback(); } catch (_) { /* ya revertida */ }
                throw e;
            }
        };
        const transitorio = (e) => [1205, 1222].includes(Number(e?.number ?? e?.originalError?.number));
        try {
            try {
                return await ejecutar();
            } catch (e1) {
                if (e1.statusCode || !transitorio(e1)) throw e1;
                logger.warn(`[actualizarVisita] bloqueo transitorio (${e1.message}); se reintenta una vez`);
                await new Promise((r) => setTimeout(r, 500));
                return await ejecutar();
            }
        } catch (e) {
            if (e.statusCode) throw e;
            logger.error(`[actualizarVisita] no se guardó la visita (no se aplicó ningún cambio): ${e.message}`, { stack: e.stack });
            const err = new Error('No se pudo guardar la visita y no se aplicó ningún cambio. Intente nuevamente; si se repite, avise a Informática.');
            err.statusCode = 500;
            throw err;
        }
    }

    // Edita SOLO los datos propios de cada punto de una visita (nombre, zona, coordenadas y enlace al mapa). No toca análisis, precios ni los demás
    // antecedentes: así se puede corregir un punto sin reescribir la ficha entera. Cada punto debe pertenecer a la misma visita que `id` y estar en
    // un estado que permita editar. Deja una línea en el historial de cada ficha que cambió.
    async actualizarPuntosVisita(id, puntos, user) {
        if (!Array.isArray(puntos) || puntos.length === 0) throw this._errorDatos('No hay puntos que actualizar.');
        const pool = await getConnection();
        const grupo = await this.getGrupoDeFicha(id);
        const permitidos = new Set(grupo ? grupo.puntos.map((p) => Number(p.id_fichaingresoservicio)) : [Number(id)]);
        const limpio = (v, max) => String(v ?? '').trim().slice(0, max);
        const cambios = puntos.map((p) => ({
            id: Number(p.id),
            punto: limpio(p.punto, 200),
            zona: limpio(p.zona, 50),
            utmNorte: limpio(p.utmNorte, 20),
            utmEste: limpio(p.utmEste, 20),
            refGoogle: limpio(p.refGoogle, 500),
        }));
        for (const c of cambios) {
            if (!permitidos.has(c.id)) throw this._errorDatos(`La ficha ${c.id} no pertenece a esta visita.`);
            if (!c.punto) throw this._errorDatos(`La ficha ${c.id} no puede quedar sin nombre de punto.`);
        }
        // Los enlaces de Google Maps se resuelven antes de abrir la transacción: es una consulta a internet y no debe mantener filas bloqueadas.
        const coordsDeEnlace = new Map();
        for (const c of cambios) {
            if (!c.refGoogle) continue;
            try { const co = await resolverGoogleMapsLink(c.refGoogle); if (co) coordsDeEnlace.set(c.id, co); } catch (_) { /* sin ubicación desde el enlace */ }
        }
        const transaction = new sql.Transaction(pool);
        await transaction.begin();
        try {
            const modificados = [];
            for (const c of cambios) {
                const actual = (await new sql.Request(transaction).input('id', sql.Numeric(10, 0), c.id).query(
                    'SELECT ma_punto_muestreo, ma_coordenadas, referencia_googlemaps, id_validaciontecnica FROM App_Ma_FichaIngresoServicio_ENC WHERE id_fichaingresoservicio = @id'
                )).recordset[0];
                if (!actual) throw this._errorDatos(`La ficha ${c.id} no existe.`);
                if (![0, 1, 2, 3, 4, 5, 6].includes(Number(actual.id_validaciontecnica))) throw this._errorDatos(`La ficha ${c.id} ya no se puede editar (está en otra etapa).`);
                if ([5, 6].includes(Number(actual.id_validaciontecnica))) await this._exigirSinEjecucion(transaction, [c.id], 'editar el punto');
                // Mismo formato que al crear la ficha: «zona UTM {norte}E {este}S»; sin coordenadas solo la zona; «No aplica» tal cual.
                let coordenadas = null;
                if (c.zona && c.zona.toLowerCase() !== 'no aplica') coordenadas = (c.utmNorte || c.utmEste) ? `${c.zona} UTM ${c.utmNorte}E ${c.utmEste}S` : c.zona;
                else if (c.zona) coordenadas = 'No aplica';
                const puntoActual = String(actual.ma_punto_muestreo || '').trim();
                const coordActual = String(actual.ma_coordenadas || '');
                // «No Aplica» y «No aplica» son lo mismo: no cuenta como cambio
                if (coordenadas && coordActual.toLowerCase() === String(coordenadas).toLowerCase()) coordenadas = coordActual;
                const refActual = String(actual.referencia_googlemaps || '').trim();
                if (puntoActual === c.punto && coordActual === String(coordenadas || '') && refActual === c.refGoogle) continue;
                // Ubicación del punto: del enlace de Google Maps si lo hay; si no, de las UTM (y entonces se deja el enlace generado).
                let lat = null;
                let lon = null;
                let refFinal = c.refGoogle;
                if (refFinal) {
                    const co = coordsDeEnlace.get(c.id);
                    if (co) { lat = co.lat; lon = co.lon; }
                }
                if (lat === null) {
                    const u = ubicacionDesdeUtm({ zona: c.zona, utmNorte: c.utmNorte, utmEste: c.utmEste });
                    if (u) { lat = Number(u.lat.toFixed(7)); lon = Number(u.lon.toFixed(7)); if (!refFinal) refFinal = u.enlace; }
                }
                await new sql.Request(transaction)
                    .input('id', sql.Numeric(10, 0), c.id)
                    .input('punto', sql.VarChar(200), c.punto)
                    .input('coord', sql.VarChar(50), coordenadas)
                    .input('ref', sql.VarChar(500), refFinal || null)
                    .input('lat', sql.Decimal(10, 7), lat)
                    .input('lon', sql.Decimal(10, 7), lon)
                    .query('UPDATE App_Ma_FichaIngresoServicio_ENC SET ma_punto_muestreo = @punto, ma_coordenadas = @coord, referencia_googlemaps = @ref, ubicacion_lat = @lat, ubicacion_lon = @lon WHERE id_fichaingresoservicio = @id');
                const que = [];
                if (puntoActual !== c.punto) que.push(`punto «${puntoActual}» → «${c.punto}»`);
                if (coordActual !== String(coordenadas || '')) que.push(`ubicación «${coordActual || '-'}» → «${coordenadas || '-'}»`);
                if (refActual !== c.refGoogle) que.push('enlace al mapa');
                await this.logHistorial(transaction, { idFicha: c.id, idUsuario: user?.id || 0, accion: 'EDICION_PUNTO', estadoAnterior: '', estadoNuevo: '', observacion: `Edición del punto de la visita: ${que.join('; ')}` });
                modificados.push(c.id);
            }
            // El reenvío a validación técnica va en la misma transacción: o se guarda todo, o nada.
            let reenviados = [];
            if (modificados.length > 0) reenviados = await this._reenviarVisitaATecnica(transaction, [...permitidos], user, 'Puntos de la visita editados: vuelve a validación técnica');
            await transaction.commit();
            return { modificados, reenviados, total: cambios.length };
        } catch (error) {
            try { await transaction.rollback(); } catch (_) { /* ya revertida */ }
            throw error;
        }
    }

    async rejectFicha(id, { observaciones, indicacionMuestreador, sinNotificar = false }, user) {
        this._exigirLargoObservacion(observaciones);
        const pool = await getConnection();
        const transaction = new sql.Transaction(pool);
        try {
            await transaction.begin();
            const request = new sql.Request(transaction);
            request.input('id', sql.Numeric(10, 0), id);
            request.input('obs', sql.VarChar(LARGO_OBSERVACION), observaciones || '');
            // 2 = Rechazada
            await request.query("UPDATE App_Ma_FichaIngresoServicio_ENC SET id_validaciontecnica = 2, estado_ficha = 'Rechazada Técnica', observaciones_jefaturatecnica = @obs WHERE id_fichaingresoservicio = @id");

            // LOG HISTORY
            await this.logHistorial(transaction, {
                idFicha: id,
                idUsuario: user.id,
                accion: 'RECHAZO_TECNICA',
                estadoAnterior: 'Pendiente Técnica',
                estadoNuevo: 'Rechazada Técnica',
                observacion: observaciones || ''
            });
            await this._sumarIndicacionMuestreador(transaction, { id, texto: indicacionMuestreador, etapa: 'tecnica', userId: user.id, estado: 'Rechazada Técnica' });

            await transaction.commit();

            // NOTIFICATION: Rechazada Técnica
            const notifDate = new Date();
            const notifFecha = notifDate.toLocaleDateString('es-CL', { day: '2-digit', month: 'long', year: 'numeric' });
            const notifHora = notifDate.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hour12: false });

            let notifUser = user ? (user.usuario || user.nombre_usuario || user.name) : null;

            // Fetch owner for notif (use pool — transaction is already committed)
            let ownerId = 0;
            try {
                const ownerReq = new sql.Request(pool);
                ownerReq.input('ownerFichaId', sql.Int, id);
                const ownerRes = await ownerReq.query('SELECT id_usuario FROM App_Ma_FichaIngresoServicio_ENC WHERE id_fichaingresoservicio = @ownerFichaId');
                if (ownerRes.recordset.length > 0) ownerId = ownerRes.recordset[0].id_usuario;
            } catch (e) { logger.warn('Could not fetch owner for notif', e); }

            notifUser = notifUser || 'Jefatura Técnica';

            if (!sinNotificar) this.getFichaContextForNotification(id, notifUser, 'Ficha Rechazada por Área Técnica', pool).then(baseContext => {
                unsService.trigger('FICHA_RECHAZADA_TECNICA', {
                    ...baseContext,
                    id_usuario_accion: user ? (user.id || user.id_usuario || 0) : 0,
                    id_usuario_propietario: ownerId,
                    OBSERVACION: observaciones || 'Sin motivo especificado'
                }).catch(e => logger.warn('UNS trigger failed:', e));
            }).catch(e => logger.error('Error in getFichaContextForNotification', e));

            // AUDITORIA INMUTABLE
            auditService.log({
                usuario_id: user.id,
                area_key: 'it',
                modulo_nombre: 'Fichas de Ingreso',
                evento_tipo: 'RECHAZO_TECNICA',
                entidad_nombre: 'App_Ma_FichaIngresoServicio_ENC',
                entidad_id: id,
                descripcion_humana: `El usuario ${notifUser} rechazó la ficha #${id} (Área Técnica)`,
                datos_nuevos: { observaciones },
                severidad: 2
            });

            return { success: true, message: 'Ficha rechazada' };
        } catch (error) {
            await transaction.rollback().catch(() => {});
            throw error;
        }
    }


    async approveCoordinacion(id, { observaciones, indicacionMuestreador, sinNotificar = false }, user) {
        this._exigirLargoObservacion(observaciones);
        await this._exigirFirmaObservadorDeVisita(id);
        const pool = await getConnection();
        const transaction = new sql.Transaction(pool); // Require transaction for history consistency

        try {
            await transaction.begin();

            // VALIDATION: Strict Check
            // Need to run this check BEFORE transaction or inside. Inside is safer for data integrity
            const requestCheck = new sql.Request(transaction);
            requestCheck.input('checkFichaId', sql.Int, id);
            const check = await requestCheck.query('SELECT id_validaciontecnica FROM App_Ma_FichaIngresoServicio_ENC WHERE id_fichaingresoservicio = @checkFichaId');

            if (!check.recordset[0] || check.recordset[0].id_validaciontecnica !== 1) {
                throw new Error("No se puede gestionar Coordinación: Ficha no aprobada por Técnica.");
            }

            const request = new sql.Request(transaction);
            request.input('id', sql.Numeric(10, 0), id);
            request.input('obs', sql.VarChar(LARGO_OBSERVACION), observaciones);
            // We set id_validaciontecnica = 6 (Pendiente Programación)
            // Una ficha que ya tenía fecha y muestreador (volvió a validación por una edición) regresa a «En Proceso»; si no, queda pendiente de programar.
            const yaProgramada = Number((await new sql.Request(transaction).input('pid', sql.Numeric(10, 0), id).query(
                "SELECT COUNT(*) n FROM App_Ma_Agenda_MUESTREOS WHERE id_fichaingresoservicio = @pid AND ISNULL(estado_caso, '') NOT LIKE '%CANCELAD%' AND id_muestreador IS NOT NULL AND YEAR(fecha_muestreo) > 1900")).recordset[0].n) > 0;
            const estadoFin = yaProgramada ? 'En Proceso' : 'PENDIENTE PROGRAMACIÓN';
            request.input('estId', sql.Int, yaProgramada ? 5 : 6);
            request.input('estTxt', sql.VarChar(50), estadoFin);
            await request.query('UPDATE App_Ma_FichaIngresoServicio_ENC SET id_validaciontecnica = @estId, estado_ficha = @estTxt, observaciones_coordinador = @obs WHERE id_fichaingresoservicio = @id');

            // LOG HISTORY
            await this.logHistorial(transaction, {
                idFicha: id,
                idUsuario: user.id,
                accion: 'APROBACION_COORDINACION',
                estadoAnterior: 'Pendiente Coordinación', // Or previous state name
                estadoNuevo: estadoFin,
                observacion: observaciones || ''
            });
            await this._sumarIndicacionMuestreador(transaction, { id, texto: indicacionMuestreador, etapa: 'coordinacion', userId: user.id, estado: estadoFin });

            await transaction.commit();

            // NOTIFICACION: Aprobada Coordinación
            const notifDate = new Date();
            const notifFecha = notifDate.toLocaleDateString('es-CL', { day: '2-digit', month: 'long', year: 'numeric' });
            const notifHora = notifDate.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hour12: false });

            let notifUser = user ? (user.usuario || user.nombre_usuario || user.name) : null;

            // Fetch owner for notif (use pool — transaction is already committed)
            let ownerId = 0;
            try {
                const ownerReq = new sql.Request(pool);
                ownerReq.input('ownerFichaId', sql.Int, id);
                const ownerRes = await ownerReq.query('SELECT id_usuario FROM App_Ma_FichaIngresoServicio_ENC WHERE id_fichaingresoservicio = @ownerFichaId');
                if (ownerRes.recordset.length > 0) ownerId = ownerRes.recordset[0].id_usuario;
            } catch (e) { logger.warn('Could not fetch owner for notif', e); }

            notifUser = notifUser || 'Coordinación';

            if (!sinNotificar) this.getFichaContextForNotification(id, notifUser, 'Ficha Aprobada por Coordinación', pool).then(baseContext => {
                unsService.trigger('FICHA_APROBADA_COORDINACION', {
                    ...baseContext,
                    id_usuario_accion: user ? (user.id || user.id_usuario || 0) : 0,
                    id_usuario_propietario: ownerId,
                    OBSERVACION: observaciones || 'Validación coordinación conforme.'
                }).catch(e => logger.warn('UNS trigger failed:', e));
            }).catch(e => logger.error('Error in getFichaContextForNotification', e));

            // AUDITORIA INMUTABLE
            auditService.log({
                usuario_id: user.id,
                area_key: 'coordinacion',
                modulo_nombre: 'Fichas de Ingreso',
                evento_tipo: 'APROBACION_COORDINACION',
                entidad_nombre: 'App_Ma_FichaIngresoServicio_ENC',
                entidad_id: id,
                descripcion_humana: `El usuario ${notifUser} aprobó la ficha #${id} (Área Coordinación)`,
                datos_nuevos: { observaciones },
                severidad: 1
            });

            return { success: true };
        } catch (error) {
            await transaction.rollback().catch(() => {});
            throw error;
        }
    }

    async reviewCoordinacion(id, { observaciones, indicacionMuestreador, sinNotificar = false }, user) {
        this._exigirLargoObservacion(observaciones);
        const pool = await getConnection();
        const transaction = new sql.Transaction(pool);

        try {
            await transaction.begin();
            const estadoActual = (await new sql.Request(transaction).input('cid', sql.Numeric(10, 0), id).query('SELECT id_validaciontecnica v FROM App_Ma_FichaIngresoServicio_ENC WHERE id_fichaingresoservicio = @cid')).recordset[0];
            if (!estadoActual || ![1, 6].includes(Number(estadoActual.v))) throw this._errorDatos('Solo se puede devolver a Comercial una ficha pendiente de coordinación o de programación.', 409);
            if (Number(estadoActual.v) === 6) await this._exigirSinEjecucion(transaction, [id], 'devolver la ficha a Comercial');
            const request = new sql.Request(transaction);
            request.input('id', sql.Numeric(10, 0), id);
            request.input('obs', sql.VarChar(LARGO_OBSERVACION), observaciones);
            // Reset validacion tecnica? -> 3 (Pendiente Técnica) per requirements? Or 4 (Revisar)? 
            // Previous code said 3. Let's keep 3 (Pendiente Técnica) or introduce 4 (Rechazada Coordinacion / Revisar)
            // Using 4 as per workflow status logic comments
            await request.query("UPDATE App_Ma_FichaIngresoServicio_ENC SET id_validaciontecnica = 4, estado_ficha = 'Rechazada Coordinación', observaciones_coordinador = @obs WHERE id_fichaingresoservicio = @id");

            // LOG HISTORY
            // LOG HISTORY
            await this.logHistorial(transaction, {
                idFicha: id,
                idUsuario: user.id,
                accion: 'RECHAZO_COORDINACION',
                estadoAnterior: Number(estadoActual.v) === 6 ? 'Pendiente Programación' : 'Pendiente Coordinación',
                estadoNuevo: 'Revisar (Coord)',
                observacion: observaciones || ''
            });
            await this._sumarIndicacionMuestreador(transaction, { id, texto: indicacionMuestreador, etapa: 'coordinacion', userId: user.id, estado: 'Revisar (Coord)' });

            await transaction.commit();

            // NOTIFICACION: Rechazada Coordinación (Enviada a Revisión)
            const notifDate = new Date();
            const notifFecha = notifDate.toLocaleDateString('es-CL', { day: '2-digit', month: 'long', year: 'numeric' });
            const notifHora = notifDate.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hour12: false });

            let notifUser = user ? (user.usuario || user.nombre_usuario || user.name) : null;

            // Fetch owner for notif (use pool — transaction is already committed)
            let ownerId = 0;
            try {
                const ownerReq = new sql.Request(pool);
                ownerReq.input('ownerFichaId', sql.Int, id);
                const ownerRes = await ownerReq.query('SELECT id_usuario FROM App_Ma_FichaIngresoServicio_ENC WHERE id_fichaingresoservicio = @ownerFichaId');
                if (ownerRes.recordset.length > 0) ownerId = ownerRes.recordset[0].id_usuario;
            } catch (e) { logger.warn('Could not fetch owner for notif', e); }

            notifUser = notifUser || 'Coordinación';

            if (!sinNotificar) this.getFichaContextForNotification(id, notifUser, 'Ficha Devuelta a Revisión por Coordinación', pool).then(baseContext => {
                unsService.trigger('FICHA_RECHAZADA_COORDINACION', {
                    ...baseContext,
                    id_usuario_accion: user ? (user.id || user.id_usuario || 0) : 0,
                    id_usuario_propietario: ownerId,
                    OBSERVACION: observaciones || 'Ficha devuelta a revisión técnica.'
                }).catch(e => logger.warn('UNS trigger failed:', e));
            }).catch(e => logger.error('Error in getFichaContextForNotification', e));

            // AUDITORIA INMUTABLE
            auditService.log({
                usuario_id: user.id,
                area_key: 'coordinacion',
                modulo_nombre: 'Fichas de Ingreso',
                evento_tipo: 'RECHAZO_COORDINACION',
                entidad_nombre: 'App_Ma_FichaIngresoServicio_ENC',
                entidad_id: id,
                descripcion_humana: `El usuario ${notifUser} devolvió la ficha #${id} a revisión técnica (Área Coordinación)`,
                datos_nuevos: { observaciones },
                severidad: 2
            });

            return { success: true };
        } catch (error) {
            await transaction.rollback().catch(() => {});
            throw error;
        }
    }

    async updateAgenda(id, { idMuestreador, fecha, observaciones }, user) {
        const pool = await getConnection();
        const transaction = new sql.Transaction(pool);
        try {
            await transaction.begin();
            const request = new sql.Request(transaction);
            request.input('id', sql.Numeric(10, 0), id);
            request.input('muestreador', sql.Numeric(10, 0), idMuestreador);
            request.input('fecha', sql.Date, new Date(fecha));
            request.input('coordinador', sql.Numeric(10, 0), user.id || 0);

            await request.query(`
                UPDATE App_Ma_Agenda_MUESTREOS
                SET id_muestreador = @muestreador, fecha_muestreo = @fecha, id_estadomuestreo = 2, id_coordinador = @coordinador
                WHERE id_fichaingresoservicio = @id
            `);

            // LOG HISTORY (Assignment)
            await this.logHistorial(transaction, {
                idFicha: id,
                idUsuario: user.id || 0,
                accion: 'ASIGNACION_MUESTREO',
                estadoAnterior: 'Pendiente Programación',
                estadoNuevo: 'En Proceso',
                observacion: `Ficha ${id} asignación de muestreo por el Área Coordinación. Responsable: ${user.nombre_usuario || user.usuario || 'Usuario'}. ${observaciones ? 'Obs: ' + observaciones : ''}`
            });

            // UPDATE FICHA STATUS TO 5 (En Proceso)
            const reqStatus = new sql.Request(transaction);
            reqStatus.input('id', sql.Numeric(10, 0), id);
            await reqStatus.query("UPDATE App_Ma_FichaIngresoServicio_ENC SET id_validaciontecnica = 5, estado_ficha = 'EN PROCESO' WHERE id_fichaingresoservicio = @id AND id_validaciontecnica = 6");

            await transaction.commit();

            // AUDITORIA INMUTABLE
            auditService.log({
                usuario_id: user.id || 0,
                area_key: 'coordinacion',
                modulo_nombre: 'Programación Muestreo',
                evento_tipo: 'ASIGNACION_MUESTREO',
                entidad_nombre: 'App_Ma_Agenda_MUESTREOS',
                entidad_id: id,
                descripcion_humana: `El usuario ${user.nombre_usuario || user.usuario || 'Usuario'} asignó programacion a la ficha #${id}`,
                datos_nuevos: { idMuestreador, fecha, observaciones },
                severidad: 1
            });

            return { success: true };
        } catch (error) {
            await transaction.rollback();
            throw error;
        }
    }

    async getForAssignment() {
        const pool = await getConnection();
        try {
            // Updated to use the correct Stored Procedure from FoxPro (Modified via script)
            const result = await pool.request().execute('MAM_FichaComercial_ConsultaCoordinador');
            
            // Augment results with coordinates and google maps links from ENC table
            if (result.recordset && result.recordset.length > 0) {
                const ids = result.recordset
                    .map(r => parseInt(r.id_fichaingresoservicio || r.fichaingresoservicio))
                    .filter(n => Number.isInteger(n) && n > 0);
                const encQuery = ids.length
                    ? `SELECT f.id_fichaingresoservicio, f.referencia_googlemaps, f.ma_coordenadas, f.id_objetivomuestreo_ma,
                              f.id_validaciontecnica, f.estado_ficha, l.nombre_lugaranalisis as base_operaciones,
                              f.ma_punto_muestreo, f.tipo_fichaingresoservicio, f.ma_duracion_muestreo, f.id_centro
                       FROM App_Ma_FichaIngresoServicio_ENC f
                       LEFT JOIN mae_lugaranalisis l ON f.id_lugaranalisis = l.id_lugaranalisis
                       WHERE f.id_fichaingresoservicio IN (${ids.join(',')})`
                    : null;
                try {
                    if (!encQuery) throw new Error('no ids');
                    const encResult = await pool.request().query(encQuery);
                    const encMap = new Map(encResult.recordset.map(row => [row.id_fichaingresoservicio, row]));

                    result.recordset = result.recordset.map(row => {
                        const id = row.id_fichaingresoservicio || Number(row.fichaingresoservicio);
                        const encData = encMap.get(id);
                        return {
                            ...row,
                            id_objetivomuestreo_ma: encData?.id_objetivomuestreo_ma || null,
                            ref_google: encData?.referencia_googlemaps || null,
                            ma_coordenadas: encData?.ma_coordenadas || null,
                            id_validaciontecnica: encData?.id_validaciontecnica ?? null,
                            estado_ficha: encData?.estado_ficha || null,
                            base_operaciones: encData?.base_operaciones || null,
                            // Punto de muestreo: es lo ÚNICO que distingue a varias fichas del mismo
                            // centro (p.ej. "Borde Aze 1" vs "Control 1"), así que la lista agrupada
                            // lo necesita para ser legible.
                            ma_punto_muestreo: encData?.ma_punto_muestreo || null,
                            tipo_fichaingresoservicio: encData?.tipo_fichaingresoservicio || null,
                            ma_duracion_muestreo: encData?.ma_duracion_muestreo ?? null,
                            id_centro: encData?.id_centro ?? null
                        };
                    });

                    // A-01 / R-11: excluir fichas no listas para asignación/ruta.
                    // Estados: 1 (Pend. Coord.), 2 (Rech. Téc.), 3 (Aprob. inicial), 4 (Rech. Coord.), 7 (Cancelado)
                    // → excluir. 5 (EN PROCESO) y 6 (PEND. PROGRAMACIÓN) → conservar.
                    result.recordset = result.recordset.filter(row => {
                        const v = row.id_validaciontecnica;
                        return v === 5 || v === 6 || v === null;
                    });
                } catch (encError) {
                    logger.warn('Failed to fetch augment coordinates for assignment list:', encError);
                }

                // Augment with agenda (correlativo) summary per ficha
                try {
                    const fichaIds = result.recordset
                        .map(r => Number(r.id_fichaingresoservicio || r.fichaingresoservicio))
                        .filter(n => Number.isInteger(n) && n > 0);
                    if (fichaIds.length > 0) {
                        // Query agenda with fecha_muestreo — the real indicator of "occupied"
                        const agendaResult = await pool.request().query(`
                            SELECT 
                                a.id_fichaingresoservicio,
                                a.frecuencia_correlativo,
                                a.fecha_muestreo
                            FROM App_Ma_Agenda_MUESTREOS a
                            WHERE a.id_fichaingresoservicio IN (${fichaIds.join(',')})
                              AND (a.estado_caso IS NULL OR a.estado_caso != 'CANCELADO')
                            ORDER BY a.id_fichaingresoservicio, a.id_agendamam
                        `);

                        // Get correlativos already in pending routes
                        const rutaDetResult = await pool.request().query(`
                            SELECT d.id_fichaingresoservicio, d.frecuencia_correlativo
                            FROM mae_rutas_planificadas_detalle d
                            JOIN mae_rutas_planificadas r ON d.id_ruta_planificada = r.id_ruta_planificada
                            WHERE r.estado NOT IN ('COMPLETADA', 'CANCELADA', 'ANULADA')
                        `);
                        const enRutaSet = new Set(
                            rutaDetResult.recordset.map(r => `${Number(r.id_fichaingresoservicio)}|${(r.frecuencia_correlativo || '').trim()}`)
                        );

                        // Group agenda rows by ficha
                        const agendaMap = new Map();
                        agendaResult.recordset.forEach(row => {
                            const fid = Number(row.id_fichaingresoservicio);
                            if (!agendaMap.has(fid)) agendaMap.set(fid, []);
                            agendaMap.get(fid).push(row);
                        });

                        // Flags de "trabajo ya cargado" por correlativo: equipos activos y/o resultados.
                        // Se usan para advertir antes de reagendar un servicio que ya tiene datos.
                        const equiposSet = new Set();
                        const resultadosSet = new Set();
                        try {
                            const [eqRes, resRes] = await Promise.all([
                                pool.request().query(`
                                    SELECT id_fichaingresoservicio, RTRIM(frecuencia_correlativo) AS corr
                                    FROM App_Ma_Equipos_MUESTREOS
                                    WHERE id_fichaingresoservicio IN (${fichaIds.join(',')})
                                      AND ISNULL(estado, 'ACTIVO') = 'ACTIVO'
                                    GROUP BY id_fichaingresoservicio, RTRIM(frecuencia_correlativo)
                                `),
                                pool.request().query(`
                                    SELECT id_fichaingresoservicio, RTRIM(frecuencia_correlativo) AS corr
                                    FROM App_Ma_Resultados
                                    WHERE id_fichaingresoservicio IN (${fichaIds.join(',')})
                                    GROUP BY id_fichaingresoservicio, RTRIM(frecuencia_correlativo)
                                `)
                            ]);
                            eqRes.recordset.forEach(r => equiposSet.add(`${Number(r.id_fichaingresoservicio)}|${(r.corr || '').trim()}`));
                            resRes.recordset.forEach(r => resultadosSet.add(`${Number(r.id_fichaingresoservicio)}|${(r.corr || '').trim()}`));
                        } catch (flagsErr) {
                            logger.warn('No se pudieron cargar flags equipos/resultados:', flagsErr.message);
                        }

                        // Debug log
                        if (agendaResult.recordset.length > 0) {
                            const sample = agendaResult.recordset.slice(0, 5);
                            logger.info(`[RoutePlanner] Sample agenda: ${sample.map(r => `fid=${r.id_fichaingresoservicio} corr=${r.frecuencia_correlativo} fecha=${r.fecha_muestreo}`).join(' | ')}`);
                            logger.info(`[RoutePlanner] Total agenda rows: ${agendaResult.recordset.length}, unique fichas: ${agendaMap.size}, SP fichas: ${result.recordset.length}`);
                        }

                        result.recordset = result.recordset.map(row => {
                            const id = Number(row.id_fichaingresoservicio || row.fichaingresoservicio);
                            const agendaRows = agendaMap.get(id) || [];
                            const totalServicios = agendaRows.length;

                            const correlativos = agendaRows.map((ar, idx) => {
                                const corrParts = (ar.frecuencia_correlativo || '').split('-');
                                // El número de servicio REAL está embebido en el correlativo (ficha-servicio-estado-idAgenda).
                                // No usar idx+1: con datos ordenados, idx+1 puede no coincidir con el servicio real
                                // y provoca que el usuario seleccione un servicio y se guarde otro.
                                const parsedSvc = corrParts.length >= 2 ? parseInt(corrParts[1], 10) : NaN;
                                const numSvc = Number.isFinite(parsedSvc) ? parsedSvc : idx + 1;
                                const corrKey = `${id}|${(ar.frecuencia_correlativo || '').trim()}`;
                                const enRuta = enRutaSet.has(corrKey);

                                // Simple logic: has date = occupied, in route = en_ruta, else = available
                                let status = 'DISPONIBLE';
                                const dateObj = ar.fecha_muestreo ? new Date(ar.fecha_muestreo) : null;
                                const isValidDate = dateObj && dateObj.getFullYear() > 1900;

                                if (isValidDate) {
                                    status = 'AGENDADO';
                                } else if (enRuta) {
                                    status = 'EN_RUTA';
                                }

                                return {
                                    frecuencia_correlativo: ar.frecuencia_correlativo,
                                    numero_servicio: numSvc,
                                    status,
                                    en_ruta: enRuta,
                                    tiene_equipos: equiposSet.has(corrKey),
                                    tiene_resultados: resultadosSet.has(corrKey)
                                };
                            });

                            const disponibles = correlativos.filter(c => c.status === 'DISPONIBLE').length;
                            const agendados = correlativos.filter(c => c.status === 'AGENDADO').length;
                            const enRutaCount = correlativos.filter(c => c.status === 'EN_RUTA').length;

                            return {
                                ...row,
                                total_servicios: totalServicios,
                                servicios_disponibles: disponibles,
                                servicios_agendados: agendados,
                                servicios_en_ruta: enRutaCount,
                                correlativos
                            };
                        });
                    }
                } catch (agendaError) {
                    logger.warn('Failed to augment agenda summary:', agendaError);
                }

                // A-01: para fichas EN PROCESO (estado 5), solo conservar las que aún tienen servicios disponibles.
                // Las que ya tienen todos los servicios agendados/en_ruta no deben aparecer en la lista de asignación.
                result.recordset = result.recordset.filter(row => {
                    if (row.id_validaciontecnica !== 5) return true;
                    const disponibles = Number(row.servicios_disponibles || 0);
                    return disponibles > 0;
                });
            }

            await this._mergeGrupos(pool, result.recordset);
            return result.recordset;
        } catch (error) {
            logger.error('SP MAM_FichaComercial_ConsultaCoordinador failed', error);
            throw error;
        }
    }

    async getAllFichas() {
        const pool = await getConnection();
        try {
            const result = await pool.request().execute('MAM_FichaComercial_ConsultaComercial');
            // La SP es de un tercero (WITH ENCRYPTION, no editable) y no trae Base
            // Operaciones (mae_lugaranalisis) — se resuelve aparte y se mezcla por id.
            await this._mergeBaseOperaciones(pool, result.recordset);
            await this._mergeGrupos(pool, result.recordset);
            await this._mergeAvance(pool, result.recordset);
            return result.recordset;
        } catch (error) {
            logger.error('SP MAM_FichaComercial_ConsultaComercial failed in getAllFichas', error);
            throw error;
        }
    }

    // Fecha real de un servicio de la agenda como texto AAAA-MM-DD (ignora las fechas «vacías» de 1900). Para los ejecutados: la de término del
    // trabajo (fecha_completado casi nunca se guarda, por eso se usa de respaldo la de término del muestreo y por último la programada).
    _sqlFechaReal = `CASE WHEN a.fecha_completado > '19010101' THEN CONVERT(varchar(10), a.fecha_completado, 23)
                          WHEN a.ma_muestreo_fechat > '19010101' THEN CONVERT(varchar(10), a.ma_muestreo_fechat, 23)
                          WHEN a.fecha_muestreo > '19010101' THEN CONVERT(varchar(10), a.fecha_muestreo, 23) END`;
    _sqlFechaProgramada = `CASE WHEN a.fecha_muestreo > '19010101' THEN CONVERT(varchar(10), a.fecha_muestreo, 23) END`;

    // Agrega a cada ficha del listado su avance de ejecución: cuántos de sus servicios están ejecutados, suspendidos o cancelados, la fecha del
    // último ejecutado y la del próximo agendado. «Ejecutado» (id_estadomuestreo 3) es lo único que cuenta como realizado. Los cancelados (6, 7)
    // no cuentan dentro del total. Si no se puede leer la agenda, el listado queda como antes.
    async _mergeAvance(pool, recordset) {
        if (!recordset || recordset.length === 0) return;
        try {
            const res = await pool.request().query(`
                SELECT a.id_fichaingresoservicio AS id,
                       SUM(CASE WHEN a.id_estadomuestreo NOT IN (6, 7) THEN 1 ELSE 0 END) AS total,
                       SUM(CASE WHEN a.id_estadomuestreo = 3 THEN 1 ELSE 0 END) AS ejecutados,
                       SUM(CASE WHEN a.id_estadomuestreo IN (4, 5) THEN 1 ELSE 0 END) AS suspendidos,
                       SUM(CASE WHEN a.id_estadomuestreo IN (6, 7) THEN 1 ELSE 0 END) AS cancelados,
                       MAX(CASE WHEN a.id_estadomuestreo = 3 THEN ${this._sqlFechaReal} END) AS ultimo,
                       MIN(CASE WHEN a.id_estadomuestreo IN (0, 1) THEN ${this._sqlFechaProgramada} END) AS proximo
                FROM App_Ma_Agenda_MUESTREOS a
                WHERE ${sqlNoQuitado()}
                GROUP BY a.id_fichaingresoservicio`);
            const mapa = new Map(res.recordset.map((r) => [Number(r.id), r]));
            const idDe = (r) => parseInt(r.id_fichaingresoservicio || r.fichaingresoservicio || r.id);
            recordset.forEach((row) => {
                const a = mapa.get(idDe(row));
                row.avance_total = a ? a.total : null;
                row.avance_ejecutados = a ? a.ejecutados : null;
                row.avance_suspendidos = a ? a.suspendidos : null;
                row.avance_cancelados = a ? a.cancelados : null;
                row.avance_ultimo = a ? a.ultimo : null;
                row.avance_proximo = a ? a.proximo : null;
            });
        } catch (e) {
            logger.warn(`[avance] no se pudo leer el avance de las fichas: ${e.message}`);
        }
    }

    // Programación y ejecución de una ficha: un renglón por servicio (el 1.º, 2.º… de la frecuencia) con su estado, la fecha programada, la fecha
    // en que se hizo, quién lo hizo y el caso del laboratorio, más un resumen. En una visita, cada punto tiene su propia agenda pero los servicios
    // se ejecutan juntos, así que se muestra la de la ficha consultada.
    async getProgramacionFicha(idFicha) {
        const pool = await getConnection();
        const res = await pool.request().input('f', sql.Numeric(10, 0), idFicha).query(`
            SELECT a.id_agendamam, a.frecuencia_correlativo, a.id_estadomuestreo, e.nombre_estadomuestreo AS estado, a.total_servicios,
                   ${this._sqlFechaProgramada} AS fecha_programada,
                   CASE WHEN a.id_estadomuestreo = 3 THEN ${this._sqlFechaReal} END AS fecha_ejecucion,
                   NULLIF(LTRIM(RTRIM(COALESCE(m2.nombre_muestreador, m1.nombre_muestreador))), '') AS muestreador,
                   NULLIF(LTRIM(RTRIM(a.caso_adlab)), '') AS caso_adlab, a.realizado_por_gem, ${SQL_VERSION_OI} AS oi_version,
                   ${sqlAnulacionPendiente('a.frecuencia_correlativo')} AS solicitud_anulacion
            FROM App_Ma_Agenda_MUESTREOS a
            LEFT JOIN mae_estadomuestreo e ON e.id_estadomuestreo = a.id_estadomuestreo
            LEFT JOIN mae_muestreador m1 ON m1.id_muestreador = a.id_muestreador
            LEFT JOIN mae_muestreador m2 ON m2.id_muestreador = a.id_muestreador2
            WHERE a.id_fichaingresoservicio = @f AND ${sqlNoQuitado()}`);
        const servicios = res.recordset.map((r) => ({
            id_agendamam: r.id_agendamam,
            numero: this._numeroDeServicio(r.frecuencia_correlativo),
            correlativo: r.frecuencia_correlativo,
            id_estado: r.id_estadomuestreo,
            estado: r.estado || 'Sin estado',
            fecha_programada: r.fecha_programada,
            fecha_ejecucion: r.fecha_ejecucion,
            muestreador: r.muestreador,
            caso_adlab: r.caso_adlab,
            oi_version: r.oi_version,
            solicitud_anulacion: r.solicitud_anulacion,
            realizado_por_gem: r.realizado_por_gem === true || r.realizado_por_gem === 1 || r.realizado_por_gem === 'S',
        })).sort((x, y) => (x.numero ?? 9999) - (y.numero ?? 9999));
        const vivos = servicios.filter((s) => ![6, 7].includes(s.id_estado));
        const ejecutados = servicios.filter((s) => s.id_estado === 3);
        const fechas = (lista, campo) => lista.map((s) => s[campo]).filter(Boolean).sort();
        const resumen = {
            total: vivos.length,
            ejecutados: ejecutados.length,
            suspendidos: servicios.filter((s) => [4, 5].includes(s.id_estado)).length,
            cancelados: servicios.filter((s) => [6, 7].includes(s.id_estado)).length,
            ultimo: fechas(ejecutados, 'fecha_ejecucion').pop() || null,
            proximo: fechas(servicios.filter((s) => [0, 1].includes(s.id_estado)), 'fecha_programada')[0] || null,
        };
        return { servicios, resumen };
    }

    // ── Grupos de muestreo: una visita con varios puntos. Cada punto sigue siendo una ficha completa y el vínculo vive en
    // App_Ma_GrupoMuestreo / App_Ma_GrupoMuestreo_Ficha (migrations/2026-10-27-grupo-muestreo.sql).
    _errorGrupo(error) {
        if (error && (error.number === 208 || /Invalid object name/i.test(error.message || ''))) {
            const e = new Error('Los grupos de muestreo aún no están habilitados en la base de datos: falta aplicar la migración 2026-10-27-grupo-muestreo.sql.');
            e.statusCode = 409;
            return e;
        }
        return error;
    }

    _errorDatos(mensaje, statusCode = 400) {
        const e = new Error(mensaje);
        e.statusCode = statusCode;
        return e;
    }

    // Agrega id_grupo, grupo_total, grupo_orden y grupo_punto (nombre del punto) a cada fila de una ficha que pertenece a un grupo.
    // Si las tablas del grupo no existen aún, la lista queda como antes.
    async _mergeGrupos(pool, recordset) {
        if (!recordset || recordset.length === 0) return;
        const idDe = (r) => parseInt(r.id_fichaingresoservicio || r.fichaingresoservicio || r.id);
        const ids = recordset.map(idDe).filter((n) => Number.isInteger(n) && n > 0);
        if (ids.length === 0) return;
        try {
            const res = await pool.request().query(`
                SELECT gf.id_fichaingresoservicio AS id, gf.id_grupo, gf.orden,
                       (SELECT COUNT(*) FROM App_Ma_GrupoMuestreo_Ficha x WHERE x.id_grupo = gf.id_grupo) AS total,
                       LTRIM(RTRIM(e.ma_punto_muestreo)) AS punto
                FROM App_Ma_GrupoMuestreo_Ficha gf
                LEFT JOIN App_Ma_FichaIngresoServicio_ENC e ON e.id_fichaingresoservicio = gf.id_fichaingresoservicio
                WHERE gf.id_fichaingresoservicio IN (${ids.join(',')})`);
            const mapa = new Map(res.recordset.map((r) => [Number(r.id), r]));
            recordset.forEach((row) => {
                const g = mapa.get(idDe(row));
                row.id_grupo = g ? g.id_grupo : null;
                row.grupo_total = g ? g.total : null;
                row.grupo_orden = g ? g.orden : null;
                row.grupo_punto = g ? g.punto : null;
            });
        } catch (e) {
            logger.warn(`[grupos] no se pudo leer el grupo de las fichas: ${e.message}`);
        }
    }

    // Map(id_ficha -> { id_grupo, total, puntos: [nombres] }) para las fichas que pertenecen a un grupo.
    async _infoGrupos(pool, fichaIds) {
        const info = new Map();
        const ids = (fichaIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
        if (ids.length === 0) return info;
        try {
            const res = await pool.request().query(`
                SELECT gf.id_grupo, gf.id_fichaingresoservicio AS id, gf.orden, e.ma_punto_muestreo AS punto
                FROM App_Ma_GrupoMuestreo_Ficha gf
                JOIN App_Ma_FichaIngresoServicio_ENC e ON e.id_fichaingresoservicio = gf.id_fichaingresoservicio
                WHERE gf.id_grupo IN (SELECT id_grupo FROM App_Ma_GrupoMuestreo_Ficha WHERE id_fichaingresoservicio IN (${ids.join(',')}))
                ORDER BY gf.id_grupo, gf.orden, gf.id_fichaingresoservicio`);
            const porGrupo = new Map();
            res.recordset.forEach((r) => {
                if (!porGrupo.has(r.id_grupo)) porGrupo.set(r.id_grupo, []);
                porGrupo.get(r.id_grupo).push(r);
            });
            porGrupo.forEach((filas, idGrupo) => {
                const puntos = filas.map((f) => String(f.punto || `Ficha ${f.id}`).trim());
                filas.forEach((f) => info.set(Number(f.id), { id_grupo: idGrupo, total: filas.length, puntos, ids: filas.map((x) => Number(x.id)), puntoDe: Object.fromEntries(filas.map((x, k) => [Number(x.id), puntos[k]])) }));
            });
        } catch (e) {
            logger.warn(`[grupos] no se pudo leer la información de grupos: ${e.message}`);
        }
        return info;
    }

    // "AAAA-MM-DD HH:mm" de la hora en que se hizo un punto (para ordenar los puntos de una visita por cuál se hizo primero); null si aún no tiene.
    _claveHora(fecha, hora) {
        const h = String(hora || '').trim();
        if (!h || !fecha) return null;
        const d = new Date(fecha);
        if (isNaN(d.getTime()) || d.getUTCFullYear() <= 1900) return null;
        return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')} ${h.slice(0, 5)}`;
    }

    // Número de servicio de un muestreo: el 2.º segmento de frecuencia_correlativo ("1051-2-Pendiente-5743" → 2).
    _numeroDeServicio(correlativo) {
        const n = String(correlativo || '').split('-')[1];
        return /^\d+$/.test(n || '') ? Number(n) : null;
    }

    // El muestreo `idAgendamam` y sus equivalentes en los demás puntos de su visita: mismo grupo y mismo N° de servicio, sin contar
    // los ya cancelados. Una ficha que no está en un grupo no tiene hermanos. `hermanos` trae el nombre de cada punto.
    async _agendasHermanas(pool, idAgendamam) {
        const propio = (await pool.request().input('a', sql.Numeric, idAgendamam)
            .query('SELECT id_agendamam, id_fichaingresoservicio, frecuencia_correlativo, ma_muestreo_fechai, ma_muestreo_horai FROM App_Ma_Agenda_MUESTREOS WHERE id_agendamam = @a')).recordset[0];
        if (!propio) return { propio: null, hermanos: [] };
        const miNumero = this._numeroDeServicio(propio.frecuencia_correlativo);
        if (miNumero === null) return { propio, hermanos: [] };
        const delGrupo = (await pool.request().input('f', sql.Numeric, propio.id_fichaingresoservicio).query(`
            SELECT a.id_agendamam, a.id_fichaingresoservicio, a.frecuencia_correlativo, a.estado_caso, a.retiro_completado,
                   a.id_estadomuestreo, a.realizado_por_gem, a.ma_muestreo_fechai, a.ma_muestreo_horai,
                   a.nombre_observadorterreno, a.nombre_observadorterreno_retiro, LTRIM(RTRIM(e.ma_punto_muestreo)) AS punto
            FROM App_Ma_Agenda_MUESTREOS a
            JOIN App_Ma_FichaIngresoServicio_ENC e ON e.id_fichaingresoservicio = a.id_fichaingresoservicio
            WHERE a.id_fichaingresoservicio <> @f
              AND a.id_fichaingresoservicio IN (
                  SELECT id_fichaingresoservicio FROM App_Ma_GrupoMuestreo_Ficha
                  WHERE id_grupo = (SELECT id_grupo FROM App_Ma_GrupoMuestreo_Ficha WHERE id_fichaingresoservicio = @f))
            ORDER BY a.id_fichaingresoservicio`)).recordset;
        const hermanos = delGrupo.filter((a) => this._numeroDeServicio(a.frecuencia_correlativo) === miNumero
            && String(a.estado_caso || '').toUpperCase() !== 'CANCELADO');
        return { propio, hermanos };
    }

    // Puntos de la visita que comparten el muestreo `idAgendamam`. modo 'cancelables' (por defecto): los que aún se pueden cancelar,
    // para ofrecer cancelarlos juntos. modo 'ejecutados': los que ya se ejecutaron, para saltar entre ellos en el detalle.
    async getPuntosDeVisitaDeAgenda(idAgendamam, modo = 'cancelables') {
        const pool = await getConnection();
        const { propio, hermanos } = await this._agendasHermanas(pool, idAgendamam);
        if (!propio) throw this._errorDatos('El muestreo no existe', 404);
        const ejecutado = (h) => h.id_estadomuestreo === 3 || !!h.realizado_por_gem;
        return hermanos
            .filter((h) => (modo === 'ejecutados' ? ejecutado(h) : !ejecutado(h)))
            .map((h) => ({ id_agenda: Number(h.id_agendamam), id_ficha: Number(h.id_fichaingresoservicio), punto: h.punto || null, correlativo: h.frecuencia_correlativo, hora: this._claveHora(h.ma_muestreo_fechai, h.ma_muestreo_horai), observador: !!(String(h.nombre_observadorterreno || '').trim() || String(h.nombre_observadorterreno_retiro || '').trim()) }));
    }

    // Fichas que podrían ser la misma que se está por crear: mismo cliente, centro y objetivo, con alguno de los mismos puntos de muestreo,
    // creadas en los últimos `dias` y no canceladas. Solo para avisar al usuario antes de grabar; no bloquea nada.
    async buscarPosiblesDuplicadas({ idCliente, idCentro, idObjetivo, puntos, dias = 30 }) {
        const nombres = [...new Set((puntos || []).map((p) => String(p || '').trim().toLowerCase()).filter(Boolean))].slice(0, 100);
        if (!Number(idCliente) || !Number(idCentro) || !Number(idObjetivo) || nombres.length === 0) return [];
        const pool = await getConnection();
        const rq = pool.request();
        rq.input('cliente', sql.Numeric(10, 0), Number(idCliente));
        rq.input('centro', sql.Numeric(10, 0), Number(idCentro));
        rq.input('objetivo', sql.Numeric(10, 0), Number(idObjetivo));
        rq.input('dias', sql.Int, Math.min(Math.max(Number(dias) || 30, 1), 365));
        const marcadores = nombres.map((n, i) => { rq.input(`p${i}`, sql.VarChar(250), n); return `@p${i}`; });
        const r = await rq.query(`
            SELECT TOP 20 f.id_fichaingresoservicio AS id, f.fichaingresoservicio AS ficha, f.ma_punto_muestreo AS punto,
                   f.fecha_fichacomercial AS fecha, f.estado_ficha AS estado
            FROM App_Ma_FichaIngresoServicio_ENC f
            WHERE f.id_empresa = @cliente AND f.id_centro = @centro AND f.id_objetivomuestreo_ma = @objetivo
              AND ISNULL(f.id_validaciontecnica, 0) <> 7
              AND f.fecha_fichacomercial >= DATEADD(day, -@dias, CAST(GETDATE() AS date))
              AND LOWER(LTRIM(RTRIM(f.ma_punto_muestreo))) IN (${marcadores.join(',')})
            ORDER BY f.id_fichaingresoservicio DESC`);
        return r.recordset;
    }

    // Avisa que se cancelaron desde la oficina fichas completas (una ficha, una visita o puntos quitados de una visita). Usa el mismo evento
    // que la cancelación desde el calendario, así que los destinatarios son los mismos. Nunca hace fallar la cancelación, que ya está grabada.
    async _avisarCancelacion({ idFicha, contexto, alcance, puntos = [], idMotivo, observacion, user }) {
        try {
            const pool = await getConnection();
            const userId = user ? (user.id_usuario || user.id || 0) : 0;
            const quien = user?.nombre_usuario || user?.usuario || user?.nombre || 'Usuario';
            const base = contexto || await this.getFichaContextForNotification(idFicha, quien, 'Cancelación', pool);
            const motivo = (await pool.request().input('m', sql.Int, Number(idMotivo))
                .query('SELECT nombre_motivo FROM mae_motivocancelacion WHERE id_motivocancelacion = @m')).recordset[0]?.nombre_motivo;
            const nombres = puntos.length > 0 ? puntos : [base.PUNTO_PROPIO].filter(Boolean);
            await unsService.trigger('FICHA_MUESTREO_CANCELADO', {
                ...base,
                USUARIO: quien,
                usuario_cancela: quien,
                correlativo: String(idFicha),
                id_usuario_accion: userId,
                ALCANCE_CANCELACION: alcance,
                CANTIDAD_CANCELADOS: nombres.length || 1,
                PUNTOS_CANCELADOS: nombres.join(', '),
                OBSERVACION: [motivo, String(observacion || '').trim()].filter(Boolean).join('. '),
            });
        } catch (e) {
            logger.warn(`[aviso cancelación] ficha ${idFicha}: ${e.message}`);
        }
    }

    // Cancela una ficha completa con motivo (p. ej. una ficha creada dos veces). No borra nada: la ficha pasa a «CANCELADO» (7), sus
    // servicios sin ejecutar quedan cancelados con el mismo motivo y todo queda en el historial. Desde ahí desaparece de las bandejas
    // de Técnica, Coordinación y Asignación. No se permite si algún servicio ya se ejecutó o empezó, si ya tiene caso de laboratorio
    // o si es punto de una visita (en ese caso se cancela el punto desde el calendario o se deshace la visita antes).
    async cancelarFicha({ id, idMotivo, observacion, user }, { transaction: trExterna, despues } = {}) {
        const idFicha = Number(id);
        if (!Number.isInteger(idFicha) || idFicha <= 0) throw this._errorDatos('Ficha inválida.');
        if (!Number(idMotivo)) throw this._errorDatos('Debe indicar el motivo de la cancelación.');
        if (!String(observacion || '').trim()) throw this._errorDatos('Debe escribir una observación para cancelar la ficha.');
        const pool = await getConnection();
        const transaction = trExterna || new sql.Transaction(pool);
        try {
            if (!trExterna) await transaction.begin();
            const ficha = (await new sql.Request(transaction).input('id', sql.Numeric(10, 0), idFicha).query(
                'SELECT id_validaciontecnica, estado_ficha, fichaingresoservicio FROM App_Ma_FichaIngresoServicio_ENC WHERE id_fichaingresoservicio = @id')).recordset[0];
            if (!ficha) throw this._errorDatos('La ficha no existe.', 404);
            if (Number(ficha.id_validaciontecnica) === 7) throw this._errorDatos('La ficha ya está cancelada.', 409);
            if (Number(ficha.id_validaciontecnica) === 8) throw this._errorDatos('La ficha ya cerró su ciclo y no se puede cancelar.', 409);

            const motivo = (await new sql.Request(transaction).input('m', sql.Int, Number(idMotivo)).query(
                "SELECT nombre_motivo FROM mae_motivocancelacion WHERE id_motivocancelacion = @m AND habilitado = 'S'")).recordset[0];
            if (!motivo) throw this._errorDatos('El motivo indicado no es válido.');

            const enGrupo = (await new sql.Request(transaction).input('id', sql.Numeric(10, 0), idFicha).query(
                'SELECT TOP 1 id_grupo FROM App_Ma_GrupoMuestreo_Ficha WHERE id_fichaingresoservicio = @id')).recordset[0];
            if (enGrupo) throw this._errorDatos('Esta ficha es un punto de una visita. Cancela el punto desde el calendario o deshaz la visita primero.', 409);

            const agendas = await this._exigirSinEjecucion(transaction, [idFicha], 'cancelar la ficha');

            const porCancelar = (await new sql.Request(transaction).input('id', sql.Numeric(10, 0), idFicha).query(
                "SELECT id_agendamam FROM App_Ma_Agenda_MUESTREOS WHERE id_fichaingresoservicio = @id AND ISNULL(estado_caso, '') NOT LIKE '%CANCELAD%'")).recordset;
            await registrarCancelacion(transaction, { idsAgenda: porCancelar.map((a) => a.id_agendamam), user, idMotivo, observacion });

            const rqAg = new sql.Request(transaction);
            rqAg.input('id', sql.Numeric(10, 0), idFicha);
            rqAg.input('m', sql.Int, Number(idMotivo));
            rqAg.input('obs', sql.VarChar(500), String(observacion).trim().slice(0, 500));
            await rqAg.query(`
                UPDATE App_Ma_Agenda_MUESTREOS
                SET estado_caso = 'CANCELADO', id_estadomuestreo = 6, id_motivocancelacion = @m, motivo_cancelacion = @obs
                WHERE id_fichaingresoservicio = @id AND ISNULL(estado_caso, '') NOT LIKE '%CANCELAD%'`);
            await new sql.Request(transaction).input('id', sql.Numeric(10, 0), idFicha).query(
                "UPDATE App_Ma_FichaIngresoServicio_ENC SET id_validaciontecnica = 7, estado_ficha = 'CANCELADO' WHERE id_fichaingresoservicio = @id");

            const userId = user ? (user.id_usuario || user.id || 0) : 0;
            await this.logHistorial(transaction, {
                idFicha, idUsuario: userId, accion: 'CANCELACION_FICHA', estadoAnterior: String(ficha.estado_ficha || '').slice(0, 50), estadoNuevo: 'CANCELADO',
                observacion: `Ficha cancelada. Motivo: ${motivo.nombre_motivo}. ${String(observacion).trim()}`,
            });
            if (!trExterna) await transaction.commit();

            const auditar = () => auditService.log({
                usuario_id: userId, area_key: 'medio_ambiente', modulo_nombre: 'Fichas de Ingreso', evento_tipo: 'CANCELACION_FICHA',
                entidad_nombre: 'App_Ma_FichaIngresoServicio_ENC', entidad_id: idFicha,
                descripcion_humana: `El usuario ${user?.nombre_usuario || user?.usuario || 'Usuario'} canceló la ficha #${idFicha}. Motivo: ${motivo.nombre_motivo}`,
                datos_nuevos: { idMotivo, observacion }, severidad: 2,
            });
            // Con transacción externa (visita) la auditoría espera al commit de quien llama; sin ella, se escribe ya.
            if (trExterna) { if (Array.isArray(despues)) despues.push(auditar); } else auditar();
            if (!trExterna) this._avisarCancelacion({ idFicha, alcance: 'ficha', idMotivo, observacion, user });
            return { success: true, id: idFicha, agendasCanceladas: agendas.length };
        } catch (error) {
            if (!trExterna) { try { await transaction.rollback(); } catch (_) { /* ya cerrada */ } }
            throw error;
        }
    }

    // Ajusta a los análisis actuales de la ficha la copia de cada muestreo que NO ha empezado (los ya asignados; los «por asignar» la toman al asignarse).
    // Un muestreo ejecutado, empezado en terreno, con documentos enviados o con caso de laboratorio no se toca: queda con sus análisis y resultados.
    // Devuelve cuántos se ajustaron y cuántos se conservaron tal cual. `conexion` puede ser el pool o una transacción.
    async _resincronizarMuestreosPendientes(conexion, idFicha) {
        const agendas = (await new sql.Request(conexion).input('idFicha', sql.Numeric(10, 0), idFicha).query(sqlMuestreosDeLaFicha())).recordset;
        let actualizados = 0, conservados = 0;
        for (const a of agendas) {
            if (String(a.estado_caso || '').toUpperCase().includes('CANCELAD')) continue;
            if (!muestreoSinEmpezar(a)) { conservados++; continue; }
            if (!tieneCopiaDeAnalisis(a)) continue;
            const correlativo = String(a.frecuencia_correlativo).trim();
            await new sql.Request(conexion).input('idFicha', sql.Numeric(10, 0), idFicha).input('correlativo', sql.VarChar(50), correlativo).query(sqlBorrarCopiaSinResultado());
            await new sql.Request(conexion).input('idFicha', sql.Numeric(10, 0), idFicha).input('correlativo', sql.VarChar(50), correlativo)
                .input('idMuestreador', sql.Numeric(10, 0), a.id_muestreador ?? null).query(sqlInsertarVigentes());
            actualizados++;
        }
        return { actualizados, conservados };
    }

    // Revisa que ningún servicio de las fichas se haya ejecutado, que el muestreador no haya empezado en terreno, que no se hayan enviado sus documentos y que
    // no tengan caso de laboratorio. Es la regla común para cancelar o editar una ficha que ya avanzó de etapa. Lanza 409 con el detalle; devuelve las agendas
    // revisadas. `conexion` puede ser el pool o una transacción.
    async _exigirSinEjecucion(conexion, ids, verbo) {
        const lista = (ids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
        if (lista.length === 0) return [];
        const agendas = (await new sql.Request(conexion).query(`
            SELECT id_fichaingresoservicio, id_agendamam, frecuencia_correlativo, estado_caso, id_estadomuestreo, realizado_por_gem, instalacion_completado,
                   retiro_completado, foma_enviado, cadena_enviada, caso_adlab
            FROM App_Ma_Agenda_MUESTREOS WHERE id_fichaingresoservicio IN (${lista.join(',')})`)).recordset;
        const marcado = (v) => v === true || v === 1 || ['S', 'SI', 'SÍ', '1', 'TRUE'].includes(String(v ?? '').trim().toUpperCase());
        const problemas = [];
        for (const a of agendas) {
            const nombre = (lista.length > 1 ? `Ficha ${a.id_fichaingresoservicio} · ` : '') + String(a.frecuencia_correlativo || '').trim();
            if (String(a.estado_caso || '').toUpperCase().includes('CANCELAD')) continue;
            if (a.id_estadomuestreo === 3 || marcado(a.realizado_por_gem)) problemas.push(`${nombre}: ya fue ejecutado.`);
            else if (marcado(a.instalacion_completado) || marcado(a.retiro_completado)) problemas.push(`${nombre}: el muestreador ya empezó el trabajo en terreno.`);
            else if (marcado(a.foma_enviado) || marcado(a.cadena_enviada)) problemas.push(`${nombre}: ya se enviaron sus documentos.`);
            else if (String(a.caso_adlab || '').trim()) problemas.push(`${nombre}: ya tiene un caso de laboratorio.`);
        }
        if (problemas.length > 0) throw this._errorDatos(`No se puede ${verbo}: ${problemas.join(' ')}`, 409);
        return agendas;
    }

    // Quita la asignación (responsable y fecha) de uno o varios muestreos y los deja otra vez «por asignar» (pendientes de
    // coordinar), como si nunca se hubieran agendado. Es lo contrario de batchUpdateAgenda y NO es una cancelación: no deja
    // motivo ni marca CANCELADO, el servicio se puede volver a agendar. Solo se permite si el muestreo aún no empezó: no ejecutado,
    // no cancelado, sin instalación/retiro completados, sin documentos enviados y sin caso de laboratorio. Todo o nada.
    // `transaction` externa opcional (pruebas con rollback).
    async desasignarAgendas({ idsAgenda, user, observacion }, { transaction: trExterna } = {}) {
        const ids = [...new Set((idsAgenda || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
        if (ids.length === 0) throw this._errorDatos('Indique al menos un muestreo.');
        const pool = await getConnection();
        const transaction = trExterna || new sql.Transaction(pool);
        try {
            if (!trExterna) await transaction.begin();
            const filas = (await new sql.Request(transaction).query(`
                SELECT a.id_agendamam, a.id_fichaingresoservicio, a.frecuencia_correlativo, a.fecha_muestreo, a.estado_caso, a.id_estadomuestreo,
                       a.id_muestreador, a.realizado_por_gem, a.instalacion_completado, a.retiro_completado, a.foma_enviado, a.cadena_enviada,
                       a.caso_adlab, a.id_caso, f.ma_punto_muestreo AS punto
                FROM App_Ma_Agenda_MUESTREOS a
                INNER JOIN App_Ma_FichaIngresoServicio_ENC f ON f.id_fichaingresoservicio = a.id_fichaingresoservicio
                WHERE a.id_agendamam IN (${ids.join(',')})`)).recordset;
            if (filas.length !== ids.length) throw this._errorDatos('Alguno de los muestreos no existe.', 404);

            // Las marcas de la agenda son texto 'S'/'N' (o bit): 'N' NO es verdadero.
            const marcado = (v) => v === true || v === 1 || ['S', 'SI', 'SÍ', '1', 'TRUE'].includes(String(v ?? '').trim().toUpperCase());
            const problemas = [];
            for (const a of filas) {
                const nombre = `${a.punto || 'Ficha ' + a.id_fichaingresoservicio} (${String(a.frecuencia_correlativo || '').trim()})`;
                const estadoCaso = String(a.estado_caso || '').toUpperCase();
                const conFecha = a.fecha_muestreo && new Date(a.fecha_muestreo).getUTCFullYear() > 1900;
                if (estadoCaso.includes('CANCELAD') || estadoCaso.includes('ANULAD')) problemas.push(`${nombre}: está cancelado.`);
                else if (a.id_estadomuestreo === 3 || marcado(a.realizado_por_gem)) problemas.push(`${nombre}: ya fue ejecutado.`);
                else if (marcado(a.instalacion_completado) || marcado(a.retiro_completado)) problemas.push(`${nombre}: el muestreador ya empezó el trabajo en terreno.`);
                else if (marcado(a.foma_enviado) || marcado(a.cadena_enviada)) problemas.push(`${nombre}: ya se enviaron sus documentos.`);
                else if (String(a.caso_adlab || '').trim()) problemas.push(`${nombre}: ya tiene un caso de laboratorio.`);
                else if (!conFecha && !Number(a.id_muestreador)) problemas.push(`${nombre}: ya está pendiente de asignar.`);
            }
            if (problemas.length > 0) throw this._errorDatos(`No se puede quitar la asignación: ${problemas.join(' ')}`, 409);

            const userId = user ? (user.id_usuario || user.id || 0) : 0;
            const fichasTocadas = new Set();
            for (const a of filas) {
                const idFicha = Number(a.id_fichaingresoservicio);
                const corr = String(a.frecuencia_correlativo || '').trim();
                fichasTocadas.add(idFicha);

                // 1. La agenda vuelve al estado con que se crea (sin fecha, sin responsable, sin estado de muestreo).
                const rqAgenda = new sql.Request(transaction);
                rqAgenda.input('id', sql.Numeric(10, 0), a.id_agendamam);
                rqAgenda.input('def', sql.Date, new Date('1900-01-01'));
                await rqAgenda.query(`
                    UPDATE App_Ma_Agenda_MUESTREOS
                    SET fecha_muestreo = NULL, ma_muestreo_fechat = @def, fecha_retiro = NULL,
                        dia = 0, mes = 0, ano = 0,
                        id_muestreador = 0, id_muestreador2 = NULL, id_estadomuestreo = 0, id_coordinador = 0
                    WHERE id_agendamam = @id`);

                // 2. Los análisis que se prepararon al asignar (filas sin resultado) se borran: al volver a asignar se recrean.
                //    Si alguno ya trae un resultado, no se toca.
                const rqRes = new sql.Request(transaction);
                rqRes.input('f', sql.Numeric(10, 0), idFicha);
                rqRes.input('c', sql.VarChar(50), corr);
                await rqRes.query(`
                    DELETE FROM App_Ma_Resultados
                    WHERE id_fichaingresoservicio = @f AND RTRIM(frecuencia_correlativo) = @c
                      AND REPLACE(REPLACE(ISNULL(resultado_fecha, ''), '/', ''), ' ', '') = ''`);

                // 3. Los equipos reservados para ese muestreo se desactivan (igual que cuando cambia el responsable).
                const rqEq = new sql.Request(transaction);
                rqEq.input('f', sql.Numeric(10, 0), idFicha);
                rqEq.input('c', sql.VarChar(50), corr);
                await rqEq.query(`
                    UPDATE App_Ma_Equipos_MUESTREOS SET estado = 'DESACTIVADO'
                    WHERE id_fichaingresoservicio = @f AND RTRIM(frecuencia_correlativo) = @c AND estado = 'ACTIVO'`);

                await this.logHistorial(transaction, {
                    idFicha, idUsuario: userId, accion: 'DESASIGNACION_MUESTREO', estadoAnterior: 'En Proceso', estadoNuevo: 'Pendiente Programación',
                    observacion: `Se quitó la asignación del servicio ${corr}: vuelve a quedar pendiente de coordinar.${observacion ? ' Obs: ' + observacion : ''}`,
                });
            }

            // 4. Una ficha sin ningún servicio agendado vuelve a «Pendiente programación» (solo si estaba «En proceso»).
            for (const idFicha of fichasTocadas) {
                const rq = new sql.Request(transaction);
                rq.input('f', sql.Numeric(10, 0), idFicha);
                await rq.query(`
                    UPDATE App_Ma_FichaIngresoServicio_ENC
                    SET id_validaciontecnica = 6, estado_ficha = 'PENDIENTE PROGRAMACIÓN'
                    WHERE id_fichaingresoservicio = @f AND id_validaciontecnica = 5
                      AND NOT EXISTS (
                        SELECT 1 FROM App_Ma_Agenda_MUESTREOS g
                        WHERE g.id_fichaingresoservicio = @f
                          AND g.fecha_muestreo IS NOT NULL AND YEAR(g.fecha_muestreo) > 1900
                          AND ISNULL(g.estado_caso, '') NOT IN ('CANCELADO', 'ANULADO'))`);
            }

            if (!trExterna) await transaction.commit();
            if (!trExterna) for (const a of filas) this.avisarVisitaCambiada(a.id_agendamam);
            return { success: true, desasignados: filas.map((a) => Number(a.id_agendamam)), fichas: [...fichasTocadas] };
        } catch (error) {
            if (!trExterna) { try { await transaction.rollback(); } catch (_) { /* ya cerrada */ } }
            throw error;
        }
    }

    // Crea una visita con varios puntos en UNA transacción: la ficha del primer punto (antecedentes tal cual) y una
    // por cada punto de data.puntosAdicionales. Cada punto adicional puede traer sus propios antecedentes completos
    // (p.antecedentes, que pisan a los del primer punto) y sus propios análisis (p.analisis); lo que no traiga se copia del
    // primero. Todos deben ser de la misma empresa y el mismo centro. El costo operativo es uno general por visita: se divide
    // en partes iguales entre los puntos (cada ficha lleva su parte, en centésimas de UF; el resto de la división se reparte
    // de a 0,01 desde la primera ficha).
    async createFichaGrupo(data) {
        const adicionales = Array.isArray(data.puntosAdicionales) ? data.puntosAdicionales : [];
        if (adicionales.length === 0) return this.createFicha(data);

        const nombres = [data.antecedentes?.puntoMuestreo, ...adicionales.map((p) => p.puntoMuestreo)].map((s) => String(s || '').trim());
        if (nombres.some((n) => !n)) throw this._errorDatos('Todos los puntos necesitan un nombre.');
        const vistos = new Set();
        for (const n of nombres) {
            const k = n.toLowerCase();
            if (vistos.has(k)) throw this._errorDatos(`El punto "${n}" está repetido.`);
            vistos.add(k);
        }
        const mismo = (a, b) => String(a ?? '') === String(b ?? '');
        for (const p of adicionales) {
            const a = p.antecedentes;
            if (a && ((a.selectedCliente !== undefined && !mismo(a.selectedCliente, data.antecedentes?.selectedCliente))
                || (a.selectedFuente !== undefined && !mismo(a.selectedFuente, data.antecedentes?.selectedFuente)))) {
                throw this._errorDatos(`El punto "${String(p.puntoMuestreo).trim()}" es de otra empresa o centro: todos los puntos de una visita deben ser de la misma empresa y el mismo centro.`);
            }
        }

        const pool = await getConnection();
        const transaction = new sql.Transaction(pool);
        try {
            await transaction.begin();
            const ant = data.antecedentes || {};
            const ids = [];
            const despues = [];

            const co = data.costoOperativo || { activo: false, uf: 0 };
            const totalPuntos = adicionales.length + 1;
            const centesimas = co.activo ? Math.round((Number(co.uf) || 0) * 100) : 0;
            const parteCo = (i) => ({
                activo: co.activo === true,
                uf: (Math.floor(centesimas / totalPuntos) + (i < centesimas % totalPuntos ? 1 : 0)) / 100,
            });

            const primera = await this.createFicha({ ...data, costoOperativo: parteCo(0) }, { transaction });
            ids.push(primera.id);
            despues.push(primera.despuesDeConfirmar);

            for (const [k, p] of adicionales.entries()) {
                const r = await this.createFicha({
                    ...data,
                    // En un remuestreo cada punto nuevo nace de su propia ficha original.
                    ...(data.isRemuestreo && p.originalFichaId ? { originalFichaId: p.originalFichaId } : {}),
                    antecedentes: {
                        ...ant,
                        ...(p.antecedentes || {}),
                        puntoMuestreo: String(p.puntoMuestreo).trim(),
                        zona: p.zona ?? '',
                        utmNorte: p.utmNorte ?? '',
                        utmEste: p.utmEste ?? '',
                        refGoogle: p.refGoogle ?? '',
                        ubicacion_lat: p.ubicacion_lat ?? null,
                        ubicacion_lon: p.ubicacion_lon ?? null,
                    },
                    analisis: Array.isArray(p.analisis) && p.analisis.length > 0 ? p.analisis : data.analisis,
                    observacionMuestreador: p.observacionMuestreador ?? '', // la de ESTE punto, no la del primero
                    costoOperativo: parteCo(k + 1), // su parte del costo operativo general
                }, { transaction, sinNotificar: true });
                ids.push(r.id);
                despues.push(r.despuesDeConfirmar);
            }

            const userId = data.user ? (data.user.id_usuario || data.user.id || 0) : 0;
            const rqGrupo = new sql.Request(transaction);
            rqGrupo.input('empresa', sql.Numeric(10, 0), ant.selectedCliente ? Number(ant.selectedCliente) : null);
            rqGrupo.input('centro', sql.Numeric(10, 0), ant.selectedFuente ? Number(ant.selectedFuente) : null);
            rqGrupo.input('usuario', sql.Numeric(10, 0), userId || null);
            const idGrupo = (await rqGrupo.query(`
                INSERT INTO App_Ma_GrupoMuestreo (id_empresa, id_centro, creado_por)
                OUTPUT INSERTED.id_grupo
                VALUES (@empresa, @centro, @usuario)`)).recordset[0].id_grupo;

            for (const [i, idFicha] of ids.entries()) {
                const rq = new sql.Request(transaction);
                rq.input('g', sql.Int, idGrupo);
                rq.input('f', sql.Numeric(10, 0), idFicha);
                rq.input('o', sql.Int, i + 1);
                await rq.query('INSERT INTO App_Ma_GrupoMuestreo_Ficha (id_grupo, id_fichaingresoservicio, orden) VALUES (@g, @f, @o)');
                await this.logHistorial(transaction, {
                    idFicha, idUsuario: userId,
                    accion: 'GRUPO_MUESTREO',
                    estadoAnterior: '', estadoNuevo: '',
                    observacion: `Ficha creada como punto ${i + 1} de ${ids.length} del grupo de muestreo #${idGrupo}.`,
                });
            }

            await transaction.commit();
            for (const fn of despues) { try { await fn(); } catch (e) { logger.warn('Post-creación de grupo:', e); } }
            return { success: true, id: ids[0], ids, id_grupo: idGrupo, message: `Visita creada con ${ids.length} puntos` };
        } catch (error) {
            logger.error('Error creating ficha grupo:', error);
            try { await transaction.rollback(); } catch (e) { /* ya revertida */ }
            throw this._errorGrupo(error);
        }
    }

    // Agrupa fichas que ya existen (misma empresa y mismo centro, ninguna en otro grupo).
    async agruparFichas({ ids, user, nota, conservarOrden = false }) {
        const unicos = [...new Set((ids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
        // Por defecto los puntos quedan por número de ficha; con conservarOrden se respeta el orden en que llegan (el que eligió el usuario).
        const lista = conservarOrden ? unicos : unicos.sort((a, b) => a - b);
        if (lista.length < 2) throw this._errorDatos('Seleccione al menos dos fichas para agrupar.');

        const pool = await getConnection();
        const transaction = new sql.Transaction(pool);
        try {
            await transaction.begin();
            const fichas = (await new sql.Request(transaction).query(`
                SELECT id_fichaingresoservicio AS id, id_empresa, id_centro
                FROM App_Ma_FichaIngresoServicio_ENC WHERE id_fichaingresoservicio IN (${lista.join(',')})`)).recordset;
            if (fichas.length !== lista.length) throw this._errorDatos('Alguna de las fichas no existe.');
            if (new Set(fichas.map((f) => String(f.id_centro))).size > 1 || new Set(fichas.map((f) => String(f.id_empresa))).size > 1) {
                throw this._errorDatos('Solo se pueden agrupar fichas de la misma empresa y el mismo centro.');
            }
            const ya = (await new sql.Request(transaction).query(`
                SELECT id_fichaingresoservicio AS id, id_grupo FROM App_Ma_GrupoMuestreo_Ficha WHERE id_fichaingresoservicio IN (${lista.join(',')})`)).recordset;
            const gruposYa = [...new Set(ya.map((x) => Number(x.id_grupo)))];
            if (gruposYa.length > 1) throw this._errorDatos('Las fichas elegidas pertenecen a visitas distintas: no se pueden unir.', 409);

            const userId = user ? (user.id_usuario || user.id || 0) : 0;

            // Punto extra: hay una visita ya armada y las demás fichas están sueltas → se suman a esa visita (una ficha más, con su
            // propio precio, parámetros y datos). Cada una queda al final del orden.
            if (gruposYa.length === 1) {
                const idGrupoExistente = gruposYa[0];
                const sueltas = lista.filter((id) => !ya.some((x) => Number(x.id) === id));
                if (sueltas.length === 0) throw this._errorDatos('Todas las fichas elegidas ya forman parte de esa visita.', 409);
                const total = (await new sql.Request(transaction).input('g', sql.Int, idGrupoExistente)
                    .query('SELECT COUNT(*) AS n, ISNULL(MAX(orden), 0) AS mx FROM App_Ma_GrupoMuestreo_Ficha WHERE id_grupo = @g')).recordset[0];
                for (const [i, idFicha] of sueltas.entries()) {
                    const rq = new sql.Request(transaction);
                    rq.input('g', sql.Int, idGrupoExistente);
                    rq.input('f', sql.Numeric(10, 0), idFicha);
                    rq.input('o', sql.Int, Number(total.mx) + i + 1);
                    await rq.query('INSERT INTO App_Ma_GrupoMuestreo_Ficha (id_grupo, id_fichaingresoservicio, orden) VALUES (@g, @f, @o)');
                    await this.logHistorial(transaction, {
                        idFicha, idUsuario: userId, accion: 'GRUPO_MUESTREO', estadoAnterior: '', estadoNuevo: '',
                        observacion: `Ficha agregada como punto ${Number(total.n) + i + 1} de la visita (grupo de muestreo #${idGrupoExistente}).`,
                    });
                }
                await transaction.commit();
                return { success: true, id_grupo: idGrupoExistente, fichas: lista, agregadas: sueltas };
            }
            const rqGrupo = new sql.Request(transaction);
            rqGrupo.input('empresa', sql.Numeric(10, 0), fichas[0].id_empresa);
            rqGrupo.input('centro', sql.Numeric(10, 0), fichas[0].id_centro);
            rqGrupo.input('usuario', sql.Numeric(10, 0), userId || null);
            rqGrupo.input('nota', sql.NVarChar(250), nota ? String(nota).slice(0, 250) : null);
            const idGrupo = (await rqGrupo.query(`
                INSERT INTO App_Ma_GrupoMuestreo (id_empresa, id_centro, creado_por, nota)
                OUTPUT INSERTED.id_grupo
                VALUES (@empresa, @centro, @usuario, @nota)`)).recordset[0].id_grupo;

            for (const [i, idFicha] of lista.entries()) {
                const rq = new sql.Request(transaction);
                rq.input('g', sql.Int, idGrupo);
                rq.input('f', sql.Numeric(10, 0), idFicha);
                rq.input('o', sql.Int, i + 1);
                await rq.query('INSERT INTO App_Ma_GrupoMuestreo_Ficha (id_grupo, id_fichaingresoservicio, orden) VALUES (@g, @f, @o)');
                await this.logHistorial(transaction, {
                    idFicha, idUsuario: userId, accion: 'GRUPO_MUESTREO', estadoAnterior: '', estadoNuevo: '',
                    observacion: `Ficha agrupada como punto ${i + 1} de ${lista.length} del grupo de muestreo #${idGrupo}.`,
                });
            }
            await transaction.commit();
            return { success: true, id_grupo: idGrupo, fichas: lista };
        } catch (error) {
            try { await transaction.rollback(); } catch (e) { /* ya revertida */ }
            throw this._errorGrupo(error);
        }
    }

    // Deshace el grupo (las fichas quedan sueltas, sin cambios).
    async desagruparGrupo(idGrupo, user) {
        const id = Number(idGrupo);
        if (!Number.isInteger(id) || id <= 0) throw this._errorDatos('Grupo no válido.');
        const pool = await getConnection();
        const transaction = new sql.Transaction(pool);
        try {
            await transaction.begin();
            const fichas = (await new sql.Request(transaction).input('g', sql.Int, id)
                .query('SELECT id_fichaingresoservicio AS id FROM App_Ma_GrupoMuestreo_Ficha WHERE id_grupo = @g')).recordset;
            if (fichas.length === 0) throw this._errorDatos('El grupo no existe.', 404);
            await new sql.Request(transaction).input('g', sql.Int, id).query('DELETE FROM App_Ma_GrupoMuestreo_Ficha WHERE id_grupo = @g');
            await new sql.Request(transaction).input('g', sql.Int, id).query('DELETE FROM App_Ma_GrupoMuestreo WHERE id_grupo = @g');
            const userId = user ? (user.id_usuario || user.id || 0) : 0;
            for (const f of fichas) {
                await this.logHistorial(transaction, {
                    idFicha: f.id, idUsuario: userId, accion: 'GRUPO_MUESTREO', estadoAnterior: '', estadoNuevo: '',
                    observacion: `Se deshizo el grupo de muestreo #${id}; la ficha queda sin grupo.`,
                });
            }
            await transaction.commit();
            await this._regenerarDocumentosDe(fichas.map((f) => f.id));
            return { success: true, fichas: fichas.map((f) => f.id) };
        } catch (error) {
            try { await transaction.rollback(); } catch (e) { /* ya revertida */ }
            throw this._errorGrupo(error);
        }
    }

    // Grupo al que pertenece una ficha, con todos sus puntos; null si no pertenece a ninguno (o si aún no hay tablas).
    // Acompañante de la visita a la que pertenece la ficha (tabla App_Ma_Visita_Acompanante; servicio 0 = todos los servicios del grupo).
    // Es opcional y solo para visitas con varios puntos: una ficha que va sola no tiene grupo, por lo que no tiene acompañante.
    async getAcompananteVisita(idFicha) {
        const grupo = await this.getGrupoDeFicha(idFicha);
        if (!grupo) return { id_grupo: null, id_muestreador: null, nombre: null };
        const pool = await getConnection();
        const r = await pool.request().input('g', sql.Int, grupo.id_grupo).query(`
            SELECT TOP 1 va.id_muestreador, m.nombre_muestreador
            FROM App_Ma_Visita_Acompanante va
            LEFT JOIN mae_muestreador m ON m.id_muestreador = va.id_muestreador
            WHERE va.id_grupo = @g ORDER BY va.creado_en DESC`);
        const fila = r.recordset[0];
        return { id_grupo: grupo.id_grupo, id_muestreador: fila ? Number(fila.id_muestreador) : null, nombre: fila ? String(fila.nombre_muestreador || '').trim() : null };
    }

    // Fija (o quita, con idMuestreador vacío) el acompañante de la visita. No puede ser el muestreador de instalación ni el de retiro.
    async setAcompananteVisita(idFicha, idMuestreador, user) {
        const grupo = await this.getGrupoDeFicha(idFicha);
        if (!grupo) throw this._errorDatos('El acompañante solo se asigna a visitas con varios puntos.');
        const id = idMuestreador ? Number(idMuestreador) : null;
        const pool = await getConnection();
        if (id) {
            const ids = grupo.puntos.map((p) => Number(p.id_fichaingresoservicio));
            const choque = (await pool.request().input('m', sql.Numeric(10, 0), id).query(`
                SELECT COUNT(*) AS n FROM App_Ma_Agenda_MUESTREOS
                WHERE id_fichaingresoservicio IN (${ids.join(',')}) AND (id_muestreador = @m OR id_muestreador2 = @m)`)).recordset[0].n;
            if (choque) throw this._errorDatos('El acompañante no puede ser también el muestreador responsable de la visita.');
        }
        const transaction = new sql.Transaction(pool);
        try {
            await transaction.begin();
            await new sql.Request(transaction).input('g', sql.Int, grupo.id_grupo).query('DELETE FROM App_Ma_Visita_Acompanante WHERE id_grupo = @g');
            if (id) {
                await new sql.Request(transaction)
                    .input('g', sql.Int, grupo.id_grupo).input('m', sql.Numeric(10, 0), id)
                    .input('u', sql.Numeric(10, 0), (user && (user.id_usuario || user.id)) || null)
                    .query('INSERT INTO App_Ma_Visita_Acompanante (id_grupo, servicio, id_muestreador, creado_por) VALUES (@g, 0, @m, @u)');
            }
            await transaction.commit();
        } catch (e) {
            try { await transaction.rollback(); } catch (e2) { /* ya revertida */ }
            throw e;
        }
        return this.getAcompananteVisita(idFicha);
    }

    async getGrupoDeFicha(idFicha) {
        const pool = await getConnection();
        try {
            const res = await pool.request().input('id', sql.Numeric(10, 0), Number(idFicha)).query(`
                SELECT gf.id_grupo, gf.id_fichaingresoservicio AS id, gf.orden,
                       e.ma_punto_muestreo AS punto, e.estado_ficha AS estado
                FROM App_Ma_GrupoMuestreo_Ficha gf
                JOIN App_Ma_FichaIngresoServicio_ENC e ON e.id_fichaingresoservicio = gf.id_fichaingresoservicio
                WHERE gf.id_grupo = (SELECT id_grupo FROM App_Ma_GrupoMuestreo_Ficha WHERE id_fichaingresoservicio = @id)
                ORDER BY gf.orden, gf.id_fichaingresoservicio`);
            if (res.recordset.length === 0) return null;
            return {
                id_grupo: res.recordset[0].id_grupo,
                total: res.recordset.length,
                puntos: res.recordset.map((r) => ({ id_fichaingresoservicio: Number(r.id), punto: String(r.punto || '').trim(), estado: r.estado, orden: r.orden })),
            };
        } catch (e) {
            logger.warn(`[grupos] no se pudo leer el grupo de la ficha ${idFicha}: ${e.message}`);
            return null;
        }
    }

    async _mergeBaseOperaciones(pool, recordset) {
        if (!recordset || recordset.length === 0) return;
        const ids = recordset.map((r) => r.id_fichaingresoservicio || r.id).filter(Boolean);
        if (ids.length === 0) return;
        const result = await pool.request().query(`
            SELECT f.id_fichaingresoservicio, l.nombre_lugaranalisis as base_operaciones
            FROM App_Ma_FichaIngresoServicio_ENC f
            LEFT JOIN mae_lugaranalisis l ON f.id_lugaranalisis = l.id_lugaranalisis
            WHERE f.id_fichaingresoservicio IN (${ids.join(',')})
        `);
        const porId = new Map(result.recordset.map((r) => [r.id_fichaingresoservicio, r.base_operaciones]));
        recordset.forEach((r) => {
            r.base_operaciones = porId.get(r.id_fichaingresoservicio || r.id) || null;
        });
    }

    async getForAssignmentDetail(id, estado) {
        const pool = await getConnection();
        const request = pool.request();
        request.input('xid_fichaingresoservicio', sql.Numeric(10, 0), id);
        request.input('xid_estadomuestreo', sql.Numeric(10, 0), estado);

        let baseRows = [];

        try {
            // 1. Try to get base data from Stored Procedure
            try {
                const result = await request.execute('MAM_FichaComercial_ConsultaCoordinadorDetalle');
                if (result.recordset && result.recordset.length > 0) {
                    baseRows = result.recordset;
                }
            } catch (spErr) {
                logger.warn(`SP MAM_FichaComercial_ConsultaCoordinadorDetalle failed for ficha ${id}, using fallback.`, spErr);
            }

            // 2. If SP failed or returned empty, use Fallback Query
            if (baseRows.length === 0) {
                const fallbackRequest = pool.request();
                fallbackRequest.input('xid_fichaingresoservicio', sql.Numeric(10, 0), id);
                const resFallback = await fallbackRequest.query(`
                    SELECT a.*, 
                           m.nombre_muestreador,
                           em.nombre_estadomuestreo,
                           f.nombre_frecuencia
                    FROM App_Ma_Agenda_MUESTREOS a
                    LEFT JOIN mae_muestreador m ON a.id_muestreador = m.id_muestreador
                    LEFT JOIN mae_estadomuestreo em ON a.id_estadomuestreo = em.id_estadomuestreo
                    LEFT JOIN mae_frecuencia f ON a.id_frecuencia = f.id_frecuencia
                    WHERE a.id_fichaingresoservicio = @xid_fichaingresoservicio
                    AND (a.estado_caso IS NULL OR a.estado_caso != 'CANCELADO')
                    ORDER BY a.id_agendamam
                `);
                baseRows = resFallback.recordset;
            }

            if (!baseRows || baseRows.length === 0) return [];

            // 3. ALWAYS ENRICH the base data with business fields and resampling metadata
            const enrichRequest = pool.request();
            enrichRequest.input('xid_fichaingresoservicio', sql.Numeric(10, 0), id);

            const enrichResult = await enrichRequest.query(`
                SELECT
                    a.id_agendamam,
                    a.fecha_muestreo,
                    a.ma_muestreo_fechat,
                    a.fecha_retiro,
                    a.id_muestreador2,
                    a.estado_caso,
                    a.id_estadomuestreo,
                    m.nombre_muestreador,
                    m2.nombre_muestreador as nombre_muestreador2,
                    e.id_fichaingresoservicio as num_ficha,
                    e.tipo_fichaingresoservicio,
                    e.ma_duracion_muestreo,
                    e.es_remuestreo,
                    e.id_ficha_original,
                    emp.nombre_empresa as empresa_servicio,
                    cen.nombre_centro as centro,
                    obj.nombre_objetivomuestreo_ma as nombre_objetivomuestreo,
                    sub.nombre_subarea,
                    u_coord.usuario as nombre_coordinador,
                    (SELECT TOP 1 m_orig.nombre_muestreador 
                     FROM App_Ma_Agenda_MUESTREOS a_orig 
                     JOIN mae_muestreador m_orig ON a_orig.id_muestreador = m_orig.id_muestreador 
                     WHERE a_orig.id_fichaingresoservicio = e.id_ficha_original
                     ORDER BY a_orig.id_agendamam ASC) as nombre_muestreador_original,
                    (SELECT TOP 1 a_orig.id_muestreador 
                     FROM App_Ma_Agenda_MUESTREOS a_orig 
                     WHERE a_orig.id_fichaingresoservicio = e.id_ficha_original
                     ORDER BY a_orig.id_agendamam ASC) as id_muestreador_original
                FROM App_Ma_Agenda_MUESTREOS a
                LEFT JOIN App_Ma_FichaIngresoServicio_ENC e ON a.id_fichaingresoservicio = e.id_fichaingresoservicio
                LEFT JOIN mae_muestreador m ON a.id_muestreador = m.id_muestreador
                LEFT JOIN mae_muestreador m2 ON a.id_muestreador2 = m2.id_muestreador
                LEFT JOIN mae_empresa emp ON e.id_empresa = emp.id_empresa
                LEFT JOIN mae_centro cen ON e.id_centro = cen.id_centro
                LEFT JOIN mae_objetivomuestreo_ma obj ON e.id_objetivomuestreo_ma = obj.id_objetivomuestreo_ma
                LEFT JOIN mae_subarea sub ON e.id_subarea = sub.id_subarea
                LEFT JOIN mae_usuario u_coord ON a.id_coordinador = u_coord.id_usuario
                WHERE a.id_fichaingresoservicio = @xid_fichaingresoservicio
            `);

            const enrichMap = {};
            enrichResult.recordset.forEach(row => {
                enrichMap[row.id_agendamam] = row;
            });

            // 4. Merge baseRows with enrichment data
            return baseRows.filter(row => !quitadoPorFrecuencia(enrichMap[row.id_agendamam])).map(row => {
                const em = enrichMap[row.id_agendamam] || {};
                return {
                    ...row,
                    frecuencia: em.frecuencia || row.frecuencia || 1,
                    total_servicios: em.total_servicios || row.total_servicios || 1,
                    frecuencia_factor: em.frecuencia_factor || row.frecuencia_factor || 1,
                    num_ficha: em.num_ficha || row.num_ficha,
                    tipo_fichaingresoservicio: em.tipo_fichaingresoservicio || row.tipo_fichaingresoservicio || null,
                    empresa_servicio: em.empresa_servicio || row.empresa_servicio,
                    centro: em.centro || row.centro,
                    nombre_objetivomuestreo: em.nombre_objetivomuestreo || row.nombre_objetivomuestreo,
                    nombre_coordinador: em.nombre_coordinador || row.nombre_coordinador,
                    nombre_subarea: em.nombre_subarea || row.nombre_subarea,
                    fecha_muestreo: em.fecha_muestreo || row.fecha_muestreo || null,
                    fecha_retiro: em.fecha_retiro || row.fecha_retiro || row.ma_muestreo_fechat || null,
                    id_muestreador2: em.id_muestreador2 || row.id_muestreador2 || null,
                    nombre_muestreador2: em.nombre_muestreador2 || row.nombre_muestreador2 || null,
                    ma_duracion_muestreo: em.ma_duracion_muestreo !== undefined ? em.ma_duracion_muestreo : row.ma_duracion_muestreo,
                    estado_caso: em.estado_caso || row.estado_caso || null,
                    id_estadomuestreo: em.id_estadomuestreo || row.id_estadomuestreo || null,
                    es_remuestreo: em.es_remuestreo !== undefined ? em.es_remuestreo : row.es_remuestreo,
                    id_ficha_original: em.id_ficha_original !== undefined ? em.id_ficha_original : row.id_ficha_original,
                    nombre_muestreador_original: em.nombre_muestreador_original || row.nombre_muestreador_original,
                    id_muestreador_original: em.id_muestreador_original || row.id_muestreador_original
                };
            });

        } catch (err) {
            logger.error(`getForAssignmentDetail totally failed for ficha ${id}:`, err);
            throw err;
        }
    }
    async batchUpdateAgenda(data) {
        const { assignments, user, observaciones, observacionNotificacion, reactivating = false } = data;

        if (!assignments || !Array.isArray(assignments) || assignments.length === 0) {
            throw new Error('No se proporcionaron asignaciones');
        }

        const pool = await getConnection();
        const transaction = new sql.Transaction(pool);

        try {
            await transaction.begin();
            let successCount = 0;
            const historicalData = new Map(); // Store old values per agendamam ID
            const processedCorrelativos = new Set(); // Evitar duplicar lógica de equipos por análisis

            for (const assignment of assignments) {
                const {
                    id,                         // id_agendamam
                    fecha,                      // fecha en formato YYYY-MM-DD
                    fechaRetiro,                // fecha de retiro en formato YYYY-MM-DD
                    idMuestreadorInstalacion,
                    idMuestreadorRetiro,
                    idFichaIngresoServicio,
                    frecuenciaCorrelativo,
                    actualizarVersiones,        // flag para refrescar equipos desde maestro
                    reactivating: assignmentReactivating = false  // per-assignment reactivating flag
                } = assignment;

                // Use per-assignment reactivating flag if present, otherwise use batch-level flag
                const shouldReactivate = assignmentReactivating || reactivating;

                logger.info(`[batchUpdateAgenda] Processing assignment ${id}: reactivating=${shouldReactivate}`);

                // 0. CAPTURAR ESTADO PREVIO (Para notificaciones de reprogramación)
                const histRequest = new sql.Request(transaction);
                histRequest.input('id_agenda', sql.Numeric(10, 0), id);
                const histResult = await histRequest.query(`
                    SELECT a.fecha_muestreo, a.ma_muestreo_fechat as fecha_retiro, 
                           a.id_muestreador as id_muestreador_instalacion,
                           a.id_muestreador2 as id_muestreador_retiro,
                           m1.nombre_muestreador as muestreador_instalacion,
                           m2.nombre_muestreador as muestreador_retiro
                    FROM App_Ma_Agenda_MUESTREOS a
                    LEFT JOIN mae_muestreador m1 ON a.id_muestreador = m1.id_muestreador
                    LEFT JOIN mae_muestreador m2 ON a.id_muestreador2 = m2.id_muestreador
                    WHERE a.id_agendamam = @id_agenda
                `);
                if (histResult.recordset.length > 0) {
                    historicalData.set(String(id), histResult.recordset[0]);
                }

                // Re-validación server-side (anti-carrera): el frontend del planificador marca
                // expectAvailable=true cuando seleccionó un servicio DISPONIBLE. Si entre la carga
                // y la confirmación otro proceso ya lo agendó (fecha válida), rechazamos para no pisarlo.
                // No aplica al reagendar explícito (AssignmentDetailView / reagendar=true no envían expectAvailable).
                if (assignment.expectAvailable) {
                    const prevRow = histResult.recordset[0] || null;
                    const prevFecha = prevRow?.fecha_muestreo ? new Date(prevRow.fecha_muestreo) : null;
                    const prevAgendado = prevFecha && prevFecha.getUTCFullYear() > 1900;
                    if (prevAgendado) {
                        throw new Error(`El servicio ${frecuenciaCorrelativo || id} ya fue agendado por otro proceso (fecha ${prevFecha.toISOString().split('T')[0]}). Refresque la lista e intente nuevamente.`);
                    }
                }

                // 1. ACTUALIZAR App_Ma_Agenda_MUESTREOS
                // A-05/A-06: fecha y muestreador son opcionales individualmente; si vienen null se conserva el valor previo.
                const dateObj = fecha ? new Date(fecha) : null;
                const day = dateObj ? dateObj.getUTCDate() : null;
                const month = dateObj ? dateObj.getUTCMonth() + 1 : null;
                const year = dateObj ? dateObj.getUTCFullYear() : null;

                // Auto-calcular fechaRetiro cuando hay fecha de instalación pero no de retiro
                let retiroDateObj = fechaRetiro ? new Date(fechaRetiro) : null;
                if (!retiroDateObj && dateObj) {
                    const hist = historicalData.get(String(id));
                    if (hist && hist.fecha_muestreo && hist.fecha_retiro) {
                        const oldInstall = new Date(hist.fecha_muestreo);
                        const oldRetiro  = new Date(hist.fecha_retiro);
                        const oldRetiroYear = oldRetiro.getUTCFullYear();
                        if (oldRetiroYear > 1900) {
                            const intervalDays = Math.round((oldRetiro - oldInstall) / (1000 * 60 * 60 * 24));
                            retiroDateObj = new Date(dateObj.getTime());
                            retiroDateObj.setUTCDate(retiroDateObj.getUTCDate() + intervalDays);
                            logger.info(`[REAGENDA] Auto-calculated fechaRetiro: install ${dateObj.toISOString()} + ${intervalDays}d = ${retiroDateObj.toISOString()}`);
                        }
                    }
                }


                const updateRequest = new sql.Request(transaction);
                updateRequest.input('fecha', sql.Date, dateObj);
                updateRequest.input('fechaRetiro', sql.Date, retiroDateObj);
                updateRequest.input('dia', sql.Int, day);
                updateRequest.input('mes', sql.Int, month);
                updateRequest.input('ano', sql.Int, year);
                updateRequest.input('idMuestreadorInstalacion', sql.Numeric(10, 0), idMuestreadorInstalacion ?? null);
                updateRequest.input('idMuestreadorRetiro', sql.Numeric(10, 0), idMuestreadorRetiro ?? null);
                updateRequest.input('idEstadoMuestreo', sql.Int, 1); // Estado: Asignado
                updateRequest.input('idCoordinador', sql.Numeric(10, 0), user.id || 0);
                updateRequest.input('id_agenda', sql.Numeric(10, 0), id);
                updateRequest.input('frecuenciaCorrelativo', sql.VarChar(50), frecuenciaCorrelativo || 'PorAsignar');
                updateRequest.input('reactivating', sql.Bit, shouldReactivate ? 1 : 0);

                // A-05/A-06: usar COALESCE para conservar valor previo cuando el parámetro es null.
                // When reactivating=1, allow updating CANCELADO records and clear estado_caso
                await updateRequest.query(`
                    UPDATE App_Ma_Agenda_MUESTREOS
                    SET fecha_muestreo = COALESCE(@fecha, fecha_muestreo),
                        ma_muestreo_fechat = COALESCE(@fechaRetiro, ma_muestreo_fechat),
                        fecha_retiro = COALESCE(@fechaRetiro, fecha_retiro),
                        dia = COALESCE(@dia, dia),
                        mes = COALESCE(@mes, mes),
                        ano = COALESCE(@ano, ano),
                        id_muestreador = COALESCE(@idMuestreadorInstalacion, id_muestreador),
                        id_muestreador2 = COALESCE(@idMuestreadorRetiro, id_muestreador2),
                        id_estadomuestreo = @idEstadoMuestreo,
                        id_coordinador = @idCoordinador,
                        frecuencia_correlativo = @frecuenciaCorrelativo,
                        estado_caso = CASE WHEN @reactivating = 1 THEN NULL ELSE estado_caso END
                    WHERE id_agendamam = @id_agenda
                      AND (
                        (@reactivating = 1 AND estado_caso = 'CANCELADO')
                        OR (estado_caso IS NULL OR estado_caso NOT IN ('CANCELADO', 'REALIZADO'))
                      )
                `);

                if (shouldReactivate) {
                    await new sql.Request(transaction).input('a', sql.Numeric(18, 0), id).input('u', sql.NVarChar(150), user?.usuario || user?.nombre_usuario || 'ADL')
                        .query('UPDATE App_Ma_Cancelacion SET deshecha_en = SYSUTCDATETIME(), deshecha_por = @u WHERE id_agendamam = @a AND deshecha_en IS NULL');
                }



                // 2. CREAR REGISTROS EN App_Ma_Resultados
                // Obtener análisis de la ficha
                const analisisRequest = new sql.Request(transaction);
                analisisRequest.input('idFicha', sql.Numeric(10, 0), idFichaIngresoServicio);

                const analisisResult = await analisisRequest.query(sqlAnalisisVigentes());

                // Insertar cada análisis en resultados
                for (const analisis of analisisResult.recordset) {
                    const resultadoRequest = new sql.Request(transaction);

                    resultadoRequest.input('idFicha', sql.Numeric(10, 0), idFichaIngresoServicio);
                    resultadoRequest.input('correlativo', sql.VarChar(50), frecuenciaCorrelativo);
                    resultadoRequest.input('idMuestreador', sql.Numeric(10, 0), idMuestreadorInstalacion);
                    resultadoRequest.input('idTecnica', sql.Numeric(10, 0), analisis.id_tecnica);
                    resultadoRequest.input('idNormativa', sql.Numeric(10, 0), analisis.id_normativa);
                    resultadoRequest.input('idNormativaRef', sql.Numeric(10, 0), analisis.id_normativareferencia);
                    resultadoRequest.input('idReferenciaAnalisis', sql.Numeric(10, 0), analisis.id_referenciaanalisis);
                    resultadoRequest.input('limiteMaxD', sql.Numeric(10, 2), analisis.limitemax_d);
                    resultadoRequest.input('limiteMaxH', sql.Numeric(10, 2), analisis.limitemax_h);
                    resultadoRequest.input('llevaError', sql.VarChar(1), analisis.llevaerror || null);
                    resultadoRequest.input('errorMin', sql.Numeric(10, 2), analisis.error_min);
                    resultadoRequest.input('errorMax', sql.Numeric(10, 2), analisis.error_max);
                    resultadoRequest.input('tipoAnalisis', sql.VarChar(20), analisis.tipo_analisis || null);
                    resultadoRequest.input('ufIndividual', sql.Numeric(10, 2), analisis.uf_individual);
                    resultadoRequest.input('estado', sql.VarChar(50), analisis.estado || null);
                    resultadoRequest.input('cumplimiento', sql.VarChar(10), analisis.cumplimiento || null);
                    resultadoRequest.input('cumplimientoApp', sql.VarChar(20), analisis.cumplimiento_app || null);
                    resultadoRequest.input('item', sql.Int, analisis.item);
                    resultadoRequest.input('idLaboratorioEnsayo', sql.Numeric(10, 0), analisis.id_laboratorioensayo);
                    resultadoRequest.input('idTipoEntrega', sql.Numeric(10, 0), analisis.id_tipoentrega);
                    resultadoRequest.input('idTransporte', sql.Numeric(10, 0), analisis.id_transporte);
                    resultadoRequest.input('transporteOrden', sql.VarChar(50), analisis.transporte_orden || null);
                    resultadoRequest.input('resultadoFecha', sql.Date, analisis.resultado_fecha);
                    resultadoRequest.input('resultadoHora', sql.VarChar(10), analisis.resultado_hora || null);
                    resultadoRequest.input('llevaTraduccion', sql.VarChar(1), analisis.llevatraduccion || null);
                    resultadoRequest.input('traduccion0', sql.VarChar(20), analisis.traduccion_0 || null);
                    resultadoRequest.input('traduccion1', sql.VarChar(20), analisis.traduccion_1 || null);

                    // Check if record exists
                    const checkResult = await resultadoRequest.query(`
                        SELECT COUNT(*) as count
                        FROM App_Ma_Resultados
                        WHERE id_fichaingresoservicio = @idFicha
                          AND frecuencia_correlativo = @correlativo
                          AND item = @item
                `);

                    const exists = checkResult.recordset[0].count > 0;

                    if (exists) {
                        // UPDATE existing record
                        await resultadoRequest.query(`
                            UPDATE App_Ma_Resultados
                            SET id_muestreador = @idMuestreador,
                id_tecnica = @idTecnica,
                id_normativa = @idNormativa,
                id_normativareferencia = @idNormativaRef,
                id_referenciaanalisis = @idReferenciaAnalisis,
                limitemax_d = @limiteMaxD,
                limitemax_h = @limiteMaxH,
                llevaerror = @llevaError,
                error_min = @errorMin,
                error_max = @errorMax,
                tipo_analisis = @tipoAnalisis,
                uf_individual = @ufIndividual,
                estado = @estado,
                cumplimiento = @cumplimiento,
                cumplimiento_app = @cumplimientoApp,
                id_laboratorioensayo = @idLaboratorioEnsayo,
                id_tipoentrega = @idTipoEntrega,
                id_transporte = @idTransporte,
                transporte_orden = @transporteOrden,
                resultado_fecha = @resultadoFecha,
                resultado_hora = @resultadoHora,
                llevatraduccion = @llevaTraduccion,
                traduccion_0 = @traduccion0,
                traduccion_1 = @traduccion1
                            WHERE id_fichaingresoservicio = @idFicha
                              AND frecuencia_correlativo = @correlativo
                              AND item = @item
                `);
                    } else {
                        // INSERT new record
                        await resultadoRequest.query(`
                            INSERT INTO App_Ma_Resultados(
                    id_fichaingresoservicio, frecuencia_correlativo, id_muestreador,
                    id_tecnica, id_normativa, id_normativareferencia, id_referenciaanalisis,
                    limitemax_d, limitemax_h, llevaerror, error_min, error_max,
                    tipo_analisis, uf_individual, estado, cumplimiento, cumplimiento_app,
                    item, id_laboratorioensayo, id_tipoentrega, id_transporte,
                    transporte_orden, resultado_fecha, resultado_hora, llevatraduccion,
                    traduccion_0, traduccion_1
                ) VALUES(
                    @idFicha, @correlativo, @idMuestreador,
                    @idTecnica, @idNormativa, @idNormativaRef, @idReferenciaAnalisis,
                    @limiteMaxD, @limiteMaxH, @llevaError, @errorMin, @errorMax,
                    @tipoAnalisis, @ufIndividual, @estado, @cumplimiento, @cumplimientoApp,
                    @item, @idLaboratorioEnsayo, @idTipoEntrega, @idTransporte,
                    @transporteOrden, @resultadoFecha, @resultadoHora, @llevaTraduccion,
                    @traduccion0, @traduccion1
                )
                    `);
                    }
                }

                // Si el muestreo tenía una copia anterior de la ficha, se quitan los análisis que ya no corresponden (sin resultado y sin empezar)
                if (frecuenciaCorrelativo) {
                    await new sql.Request(transaction)
                        .input('idFicha', sql.Numeric(10, 0), idFichaIngresoServicio)
                        .input('correlativo', sql.VarChar(50), frecuenciaCorrelativo)
                        .input('idAgenda', sql.Numeric(10, 0), id)
                        .query(sqlQuitarSobrantes());
                }

                // 3. MANEJO DE EQUIPOS EN App_Ma_Equipos_MUESTREOS (Lógica "Stayers Guard" V5.1)
                const cleanCorr = (frecuenciaCorrelativo || '').trim();
                const newInst = Number(idMuestreadorInstalacion || 0);
                const newRet = Number(idMuestreadorRetiro || 0);
                const newSamplers = new Set([newInst, newRet].filter(s => s > 0));

                if (processedCorrelativos.has(cleanCorr)) {
                    logger.debug(`[EQUIPOS] Salto correlativo ya procesado: ${cleanCorr}`);
                } else {
                    processedCorrelativos.add(cleanCorr);
                    logger.info(`[EQUIPOS] Procesando ${cleanCorr}. Muestreadores Agenda: [${Array.from(newSamplers).join(', ')}]`);

                    // A. SANEAR DUPLICADOS (Defensa contra registros antiguos o corruptos)
                    const cleanReq = new sql.Request(transaction);
                    cleanReq.input('fid', sql.Numeric(10, 0), idFichaIngresoServicio);
                    cleanReq.input('corr', sql.VarChar(50), cleanCorr);
                    await cleanReq.query(`
                        WITH CTE AS (
                            SELECT id_equipo, id_muestreador,
                                ROW_NUMBER() OVER (PARTITION BY id_fichaingresoservicio, frecuencia_correlativo, id_equipo, id_muestreador ORDER BY version DESC) as rn
                            FROM App_Ma_Equipos_MUESTREOS
                            WHERE id_fichaingresoservicio = @fid AND RTRIM(frecuencia_correlativo) = @corr 
                              AND ISNULL(estado, 'ACTIVO') = 'ACTIVO'
                        )
                        UPDATE e SET estado = 'DESACTIVADO'
                        FROM App_Ma_Equipos_MUESTREOS e
                        INNER JOIN CTE ON e.id_equipo = CTE.id_equipo AND e.id_muestreador = CTE.id_muestreador
                        WHERE e.id_fichaingresoservicio = @fid AND RTRIM(e.frecuencia_correlativo) = @corr 
                          AND CTE.rn > 1 AND e.estado = 'ACTIVO'
                    `);

                    // B. Consultar estado actual tras limpieza
                    const currentActiveRes = await transaction.request()
                        .input('fid', sql.Numeric(10, 0), idFichaIngresoServicio)
                        .input('corr', sql.VarChar(50), cleanCorr)
                        .query(`SELECT DISTINCT id_muestreador FROM App_Ma_Equipos_MUESTREOS 
                                WHERE id_fichaingresoservicio = @fid AND RTRIM(frecuencia_correlativo) = @corr AND ISNULL(estado, 'ACTIVO') = 'ACTIVO'`);
                    const samplersInTable = new Set(currentActiveRes.recordset.map(r => Number(r.id_muestreador)));
                    logger.info(`[EQUIPOS] Muestreadores en Tabla para ${cleanCorr}: [${Array.from(samplersInTable).join(', ')}]`);

                    const { equipmentSelections, equipmentComparisonData } = assignment;
                    if (equipmentSelections && equipmentComparisonData && Object.keys(equipmentSelections).length > 0) {
                        // REMUESTREO MANUAL: El usuario configura versiones específicas para el INSTALADOR
                        logger.info(`[EQUIPOS] Configuración manual para ${cleanCorr}. Refrescando solo al instalador ${newInst}`);
                        
                        const deactManual = new sql.Request(transaction);
                        deactManual.input('fid', sql.Numeric(10,0), idFichaIngresoServicio);
                        deactManual.input('corr', sql.VarChar(50), cleanCorr);
                        deactManual.input('sid', sql.Numeric(10,0), newInst);
                        
                        // Solo desactivamos los equipos del que estamos re-configurando manualmente (generalmente el instalador)
                        await deactManual.query("UPDATE App_Ma_Equipos_MUESTREOS SET estado='DESACTIVADO' WHERE id_fichaingresoservicio=@fid AND RTRIM(frecuencia_correlativo)=@corr AND id_muestreador=@sid AND estado='ACTIVO'");

                        for (const item of equipmentComparisonData) {
                            const choice = equipmentSelections[item.id_equipo];
                            if (!choice) continue;
                            const ver = choice === 'original' ? item.version_original : item.version_nueva;
                            
                            const insReqManual = new sql.Request(transaction);
                            insReqManual.input('fid', sql.Numeric(10, 0), idFichaIngresoServicio);
                            insReqManual.input('corr', sql.VarChar(50), cleanCorr);
                            insReqManual.input('eid', sql.Numeric(10, 0), item.id_equipo);
                            insReqManual.input('sid', sql.Numeric(10, 0), newInst); 
                            insReqManual.input('ver', sql.VarChar(50), ver);
                            insReqManual.input('tfc', sql.VarChar(1), (item.tienefc ? String(item.tienefc).trim().charAt(0) : '') || null);
                            insReqManual.input('e0', sql.Numeric(10, 1), choice === 'original' ? item.error0_original : item.error0_nueva);
                            insReqManual.input('e15', sql.Numeric(10, 1), choice === 'original' ? item.error15_original : item.error15_nueva);
                            insReqManual.input('e30', sql.Numeric(10, 1), choice === 'original' ? item.error30_original : item.error30_nueva);

                            await insReqManual.query(`
                                INSERT INTO App_Ma_Equipos_MUESTREOS(id_fichaingresoservicio, frecuencia_correlativo, id_equipo, tienefc, error0, error15, error30, id_muestreador, seleccionado, usado_instalacion, usado_retiro, version, estado) 
                                VALUES(@fid, @corr, @eid, @tfc, @e0, @e15, @e30, @sid, 'N', null, null, @ver, 'ACTIVO')
                            `);
                        }
                    } else {
                        // ASIGNACIÓN NORMAL (Selects de la Web)
                        if (actualizarVersiones) {
                            await transaction.request()
                                .input('fid', sql.Numeric(10, 0), idFichaIngresoServicio)
                                .input('corr', sql.VarChar(50), cleanCorr)
                                .query("UPDATE App_Ma_Equipos_MUESTREOS SET estado='DESACTIVADO' WHERE id_fichaingresoservicio=@fid AND RTRIM(frecuencia_correlativo)=@corr AND estado='ACTIVO'");
                        }

                        // 1. DESACTIVAR solo a los que se van (No están en newSamplers)
                        for (const sId of samplersInTable) {
                            if (!newSamplers.has(sId) || actualizarVersiones) {
                                logger.info(`[EQUIPOS] Desactivando equipos de ${sId} en ${cleanCorr} (Ya no está en la agenda o fuerza refresh)`);
                                await transaction.request()
                                    .input('fid', sql.Numeric(10, 0), idFichaIngresoServicio)
                                    .input('corr', sql.VarChar(50), cleanCorr)
                                    .input('sid', sql.Numeric(10, 0), sId)
                                    .query("UPDATE App_Ma_Equipos_MUESTREOS SET estado='DESACTIVADO' WHERE id_fichaingresoservicio=@fid AND RTRIM(frecuencia_correlativo)=@corr AND id_muestreador=@sid AND estado='ACTIVO'");
                            } else {
                                logger.info(`[EQUIPOS] Manteniendo equipos de ${sId} en ${cleanCorr} (Sigue presente en la agenda)`);
                            }
                        }

                        // 2. INSERTAR solo a los que entran (No estaban en samplersInTable)
                        for (const sId of newSamplers) {
                            if (!samplersInTable.has(sId) || actualizarVersiones) {
                                const mEqRes = await transaction.request()
                                    .input('sid', sql.Numeric(10, 0), sId)
                                    .query("SELECT * FROM mae_equipo WHERE id_muestreador = @sid");
                                
                                logger.info(`[EQUIPOS] Insertando ${mEqRes.recordset.length} equipos para el nuevo muestreador ${sId} en ${cleanCorr}`);

                                for (const eq of mEqRes.recordset) {
                                    const insReq = new sql.Request(transaction);
                                    insReq.input('fid', sql.Numeric(10, 0), idFichaIngresoServicio);
                                    insReq.input('corr', sql.VarChar(50), cleanCorr);
                                    insReq.input('eid', sql.Numeric(10, 0), eq.id_equipo);
                                    insReq.input('sid', sql.Numeric(10, 0), sId);
                                    insReq.input('tfc', sql.VarChar(1), (eq.tienefc ? String(eq.tienefc).trim().charAt(0) : '') || null);
                                    insReq.input('e0', sql.Numeric(10, 1), eq.error0);
                                    insReq.input('e15', sql.Numeric(10, 1), eq.error15);
                                    insReq.input('e30', sql.Numeric(10, 1), eq.error30);
                                    insReq.input('ver', sql.VarChar(50), eq.version || 'v1');

                                    await insReq.query(`
                                        IF NOT EXISTS (
                                            SELECT 1 FROM App_Ma_Equipos_MUESTREOS 
                                            WHERE id_fichaingresoservicio = @fid 
                                              AND RTRIM(frecuencia_correlativo) = @corr 
                                              AND id_equipo = @eid 
                                              AND id_muestreador = @sid 
                                              AND ISNULL(estado, 'ACTIVO') = 'ACTIVO'
                                        )
                                        BEGIN
                                            INSERT INTO App_Ma_Equipos_MUESTREOS(
                                                id_fichaingresoservicio, frecuencia_correlativo, id_equipo,
                                                tienefc, error0, error15, error30, id_muestreador,
                                                seleccionado, usado_instalacion, usado_retiro, version, estado
                                            ) VALUES(
                                                @fid, @corr, @eid,
                                                @tfc, @e0, @e15, @e30, @sid,
                                                'N', null, null, @ver, 'ACTIVO'
                                            )
                                        END
                                    `);
                                }
                            }
                        }
                    }
                }

                successCount++;
            }

            // NOTIFICATION: Asignada (Grouped by Ficha to avoid spam)
            const distinctFichas = [...new Set(assignments.map(a => a.idFichaIngresoServicio))];
            const notifDate = new Date();
            const notifFecha = notifDate.toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' });
            const notifHora = notifDate.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', hour12: false });

            // Fichas de un mismo grupo (visita con varios puntos): se avisa UNA sola vez por grupo, desde la primera ficha.
            const infoGrupos = await this._infoGrupos(pool, distinctFichas);
            const gruposYaAvisados = new Set();

            // For each ficha, collect detailed service information
            for (const fid of distinctFichas) {
                const gi = infoGrupos.get(Number(fid));
                if (gi) {
                    if (gruposYaAvisados.has(gi.id_grupo)) continue;
                    gruposYaAvisados.add(gi.id_grupo);
                }
                const sufijoGrupo = gi ? ` (Visita de ${gi.total} puntos: ${gi.puntos.join(', ')})` : '';
                // Todas las fichas (puntos) de la visita entran en el correo, no solo la primera.
                const idsDetalle = gi && gi.ids ? gi.ids : [Number(fid)];
                // Determine if it was already in process (Reprogramación)
                const statusReq = new sql.Request(transaction);
                statusReq.input('fid', sql.Numeric(10, 0), fid);
                // Query metadata + status (Resumen de Muestreo)
                const metaRes = await statusReq.query(`
                    SELECT
                        e.id_usuario as id_usuario_propietario,
                        e.id_validaciontecnica,
                        e.tipo_fichaingresoservicio as tipo_ficha,
                        e.fichaingresoservicio as correlativo_txt,
                        e.id_tipomuestra_ma, -- Componente
                        e.id_tipomuestra, -- Tipo Muestra
                        e.nombre_tabla_largo as glosa,
                        e.ma_coordenadas as coordenadas,
                        e.ma_punto_muestreo as punto_muestreo,
                        e.id_empresaservicio,
                        e.id_centro,
                        e.id_subarea,
                        e.id_objetivomuestreo_ma,
                        e.id_contacto,
                        e.id_tipomuestreo, -- Monitoreo
                        es.nombre_empresaservicios as empresa_servicio,
                        em.nombre_empresa as cliente,
                        em.email_empresa as correo_empresa_cliente,
                        c.nombre_centro as fuente_centro,
                        s.nombre_subarea,
                        t.nombre_tipomuestreo as monitoreo,
                        obj.nombre_objetivomuestreo_ma as nombre_objetivo,
                        cont.nombre_contacto,
                        cont.email_contacto as correo_contacto,
                        es.email_empresaservicios as correo_empresa_servicio
                    FROM App_Ma_FichaIngresoServicio_ENC e
                    LEFT JOIN mae_empresaservicios es ON e.id_empresaservicio = es.id_empresaservicio
                    LEFT JOIN mae_empresa em ON e.id_empresa = em.id_empresa
                    LEFT JOIN mae_centro c ON e.id_centro = c.id_centro
                    LEFT JOIN mae_subarea s ON e.id_subarea = s.id_subarea
                    LEFT JOIN mae_tipomuestreo t ON e.id_tipomuestreo = t.id_tipomuestreo
                    LEFT JOIN mae_objetivomuestreo_ma obj ON e.id_objetivomuestreo_ma = obj.id_objetivomuestreo_ma
                    LEFT JOIN mae_contacto cont ON e.id_contacto = cont.id_contacto
                    WHERE e.id_fichaingresoservicio = @fid
                `);

                const meta = metaRes.recordset[0] || {};
                const prevStatus = meta.id_validaciontecnica;

                // La ficha puede estar "EN PROCESO" (id_validaciontecnica = 5) porque otros
                // servicios ya fueron asignados antes, pero los servicios de ESTE batch
                // pueden ser una asignación nueva (no tenían fecha previa). Solo se considera
                // reprogramación si al menos uno de los servicios de este batch ya tenía
                // una fecha de muestreo previa.
                const batchAgendaIds = assignments
                    .filter(a => idsDetalle.includes(Number(a.idFichaIngresoServicio)))
                    .map(a => String(a.id));
                const wasPreviouslyAssigned = batchAgendaIds.some(aid => {
                    const hist = historicalData.get(aid);
                    if (!hist || !hist.fecha_muestreo) return false;
                    return new Date(hist.fecha_muestreo).getUTCFullYear() > 1900;
                });
                const isReprogramacion = prevStatus === 5 && wasPreviouslyAssigned;

                // Query detailed information for this ficha
                const detailRequest = new sql.Request(transaction);

                const detailResult = await detailRequest.query(`
                    SELECT 
                        a.id_agendamam, a.id_fichaingresoservicio AS id_ficha_agenda,
                        a.frecuencia_correlativo,
                        a.fecha_muestreo,
                        a.dia, a.mes, a.ano,
                        a.ma_muestreo_fechat as fecha_retiro,
                        m1.nombre_muestreador as muestreador_instalacion,
                        m2.nombre_muestreador as muestreador_retiro,
                        f.nombre_frecuencia,
                        (SELECT COUNT(*) 
                         FROM App_Ma_Agenda_MUESTREOS 
                         WHERE id_fichaingresoservicio = a.id_fichaingresoservicio 
                           AND (estado_caso IS NULL OR estado_caso != 'CANCELADO')) as total_servicios
                    FROM App_Ma_Agenda_MUESTREOS a
                    LEFT JOIN mae_muestreador m1 ON a.id_muestreador = m1.id_muestreador
                    LEFT JOIN mae_muestreador m2 ON a.id_muestreador2 = m2.id_muestreador
                    LEFT JOIN mae_frecuencia f ON a.id_frecuencia = f.id_frecuencia
                    WHERE a.id_fichaingresoservicio IN (${idsDetalle.join(',')})
                      AND (a.estado_caso IS NULL OR a.estado_caso != 'CANCELADO')
                    ORDER BY a.frecuencia_correlativo
                `);

                if (detailResult.recordset.length > 0) {
                    const firstRow = detailResult.recordset[0];
                    const tipoFrecuencia = firstRow.nombre_frecuencia || 'No especificada';
                    const totalServicios = firstRow.total_servicios || 0;
                    const isPuntual = (meta.tipo_ficha || '').toString().trim().toLowerCase() === 'puntual';
                    const assignedAgendaIds = new Set(
                        assignments.filter(a => idsDetalle.includes(Number(a.idFichaIngresoServicio))).map(a => String(a.id))
                    );

                    // Build services array with detailed information
                    const servicios = detailResult.recordset.map((row, index) => {
                        // Extract service number from frecuencia_correlativo (e.g., "72-1-Pendiente-625" -> 1)
                        const correlativoParts = (row.frecuencia_correlativo || '').split('-');
                        const numeroServicio = correlativoParts.length >= 2 ? correlativoParts[1] : (index + 1);

                        // Format date (using UTC to avoid timezone offset issues)
                        const formatDate = (date) => {
                            if (!date) return 'No asignada';
                            const d = new Date(date);
                            const year = d.getUTCFullYear();
                            const month = d.getUTCMonth();
                            const day = d.getUTCDate();
                            return new Date(year, month, day).toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' });
                        };

                        const fechaMuestreo = formatDate(row.fecha_muestreo);
                        const fechaRetiro = formatDate(row.fecha_retiro);

                        // History comparison
                        const history = historicalData.get(String(row.id_agendamam));
                        let oldFecha = null;
                        let oldFechaRetiro = null;
                        let oldInstalacion = null;
                        let oldRetiro = null;
                        let isModified = false;

                        if (history) {
                            // Only set old values if they actually changed
                            const oldF = formatDate(history.fecha_muestreo);
                            if (oldF !== fechaMuestreo) {
                                oldFecha = oldF;
                                isModified = true;
                            }

                            const oldFR = formatDate(history.fecha_retiro);
                            if (oldFR !== fechaRetiro) {
                                oldFechaRetiro = oldFR;
                                isModified = true;
                            }

                            if (history.muestreador_instalacion !== (row.muestreador_instalacion || 'No asignado')) {
                                oldInstalacion = history.muestreador_instalacion || 'Sin Asignar';
                                isModified = true;
                            }
                            if (history.muestreador_retiro !== (row.muestreador_retiro || 'No asignado')) {
                                oldRetiro = history.muestreador_retiro || 'Sin Asignar';
                                isModified = true;
                            }
                        }

                        return {
                            id_agendamam: row.id_agendamam,
                            punto: gi && gi.puntoDe ? (gi.puntoDe[Number(row.id_ficha_agenda)] || null) : null,
                            ordenPunto: gi && gi.ids ? gi.ids.indexOf(Number(row.id_ficha_agenda)) : 0,
                            numero: numeroServicio,
                            muestreador_instalacion: row.muestreador_instalacion || 'No asignado',
                            muestreador_retiro: row.muestreador_retiro || 'No asignado',
                            fecha_muestreo: fechaMuestreo,
                            fecha_retiro: fechaRetiro,
                            old_fecha: oldFecha,
                            old_fecha_retiro: oldFechaRetiro,
                            old_muestreador_instalacion: oldInstalacion,
                            old_muestreador_retiro: oldRetiro,
                            isModified,
                            esPuntual: isPuntual
                        };
                    });

                    // Sort services numerically by their extracted number
                    servicios.sort((a, b) => (a.ordenPunto - b.ordenPunto) || (parseInt(a.numero) - parseInt(b.numero)));

                    // Only show modified services if it's a rescheduling; otherwise only the
                    // services that were part of this assignment batch
                    const serviciosFinal = isReprogramacion
                        ? servicios.filter(s => s.isModified)
                        : servicios.filter(s => assignedAgendaIds.has(String(s.id_agendamam)));

                    // Skip notification if no services were actually modified and it's a reprogramming
                    if (isReprogramacion && serviciosFinal.length === 0) {
                        logger.info(`Ficha ${fid}: Reprogramación skiped because no services changed.`);
                        continue;
                    }

                    // Get user name (Robust fallback logic) - Prioritize 'usuario' (Full Name)
                    let asignadoPor = user.usuario || user.nombre_usuario || user.nombre || user.name;

                    if (!asignadoPor || asignadoPor === 'Sistema' || asignadoPor === 'undefined') {
                        if (user.id && user.id !== 0) {
                            try {
                                const uReq = new sql.Request(transaction);
                                uReq.input('uid', sql.Numeric(10, 0), user.id);
                                const uRes = await uReq.query('SELECT usuario FROM mae_usuario WHERE id_usuario = @uid');
                                if (uRes.recordset.length > 0) {
                                    asignadoPor = uRes.recordset[0].usuario;
                                }
                            } catch (e) {
                                logger.warn('Failed to fetch user name for assignment notification', e);
                            }
                        }
                    }
                    asignadoPor = asignadoPor || 'Usuario Sistema';

                    // Send enhanced notification
                    let eventCode = 'FICHA_ASIGNADA';
                    if (isReprogramacion) {
                        const hasDateChange = serviciosFinal.some(s => s.old_fecha !== null || s.old_fecha_retiro !== null);
                        const hasAssigneeChange = serviciosFinal.some(s => s.old_muestreador_instalacion !== null || s.old_muestreador_retiro !== null);

                        if (hasDateChange && hasAssigneeChange) {
                            eventCode = 'FICHA_MUESTREO_REAGENDADO_REASIGNADO';
                        } else if (hasDateChange) {
                            eventCode = 'FICHA_MUESTREO_REAGENDADO';
                        } else if (hasAssigneeChange) {
                            eventCode = 'FICHA_MUESTREO_REASIGNADO';
                        } else {
                            eventCode = 'FICHA_MUESTREO_REPROGRAMADO'; // Fallback
                        }
                    }
                    this.getFichaContextForNotification(fid, asignadoPor, isReprogramacion ? 'Reasignación de Fechas' : 'Asignación de Fechas', pool).then(baseContext => {
                        unsService.trigger(eventCode, {
                            ...baseContext,
                            correlativo: (meta.correlativo_txt || String(fid)).trim(),
                            id_usuario_accion: user ? (user.id || user.id_usuario || 0) : 0,
                            id_usuario_propietario: meta.id_usuario_propietario,
                            tipo_frecuencia: tipoFrecuencia,
                            total_servicios: totalServicios,
                            servicios: serviciosFinal,
                            asignado_por: asignadoPor,
                            OBSERVACION: (observacionNotificacion || meta.glosa || 'Sin observaciones') + sufijoGrupo
                        }).catch(e => logger.warn('UNS trigger failed:', e));
                    }).catch(e => logger.error('Error in getFichaContextForNotification:', e));
                }
            }

            // UPDATE Ficha Status to 'En Proceso' (so it moves out of Pendiente Programación)
            if (distinctFichas.length > 0) {
                for (const fid of distinctFichas) {
                    const reqUpdateStatus = new sql.Request(transaction);
                    reqUpdateStatus.input('fid', sql.Numeric(10, 0), Number(fid));
                    await reqUpdateStatus.query(`
                     UPDATE App_Ma_FichaIngresoServicio_ENC
                     SET estado_ficha = 'En Proceso',
                         id_validaciontecnica = 5
                     WHERE id_fichaingresoservicio = @fid
                 `);
                }
            }

            // LOG HISTORY (Batch Assignment) - One per Ficha to avoid spam in history
            for (const fid of distinctFichas) {
                // Marca para la línea de tiempo: qué quedó definido (F = fecha, R = responsable). El frontend la quita antes de mostrar el texto.
                const deLaFicha = assignments.filter(a => Number(a.idFichaIngresoServicio) === Number(fid));
                const conFecha = deLaFicha.some(a => a.fecha && !String(a.fecha).startsWith('1900'));
                const conResp = deLaFicha.some(a => Number(a.idMuestreadorInstalacion || 0) > 0 || Number(a.idMuestreadorRetiro || 0) > 0);
                const marca = `[agenda:${conFecha ? 'F' : ''}${conResp ? 'R' : ''}]`;
                await this.logHistorial(transaction, {
                    idFicha: fid,
                    idUsuario: user.id || 0,
                    accion: 'ASIGNACION_MASIVA',
                    estadoAnterior: 'En Proceso',
                    estadoNuevo: 'Asignada (Parcial/Total)',
                    observacion: `${marca} ${observaciones || ''}`.trim()
                });
            }

            await transaction.commit();
            logger.info(`Successfully assigned ${successCount} muestreos with dates, results, and equipment`);

            return {
                success: true,
                message: `✅ Se asignaron correctamente ${successCount} muestreos con sus fechas, resultados y equipos`,
                count: successCount
            };

        } catch (error) {
            logger.error('Error in batchUpdateAgenda service:', {
                message: error.message,
                code: error.code,
                number: error.number,
                state: error.state,
                class: error.class,
                serverName: error.serverName,
                procName: error.procName,
                lineNumber: error.lineNumber,
                stack: error.stack
            });

            if (transaction) {
                try {
                    await transaction.rollback();
                } catch (rollbackError) {
                    logger.error('Error during rollback:', rollbackError);
                }
            }

            throw error;
        }
    }
    // opciones.sinNotificar: no envía el aviso de cancelación (al cancelar varios puntos de una visita, avisa solo el principal).
    async cancelAgendaSampling(idAgenda, idFicha, user, observations, idMotivoCancelacion, opciones = {}) {
        if (!idMotivoCancelacion) throw new Error('Debe indicar el motivo de la cancelación');
        if (!String(observations || '').trim()) throw new Error('Debe indicar una observación para cancelar el muestreo');
        const pool = await getConnection();
        const transaction = new sql.Transaction(pool);

        try {
            await transaction.begin();
            logger.info(`Iniciando cancelación de muestreo: Agenda ${idAgenda}, Ficha ${idFicha}`);

            // 0. Validar estado actual: no permitir cancelar si ya está cancelado o ejecutado (C-04 / C-05)
            const stateReq = new sql.Request(transaction);
            stateReq.input('id_agenda_check', sql.Numeric(18, 0), idAgenda);
            const stateResult = await stateReq.query(`
                SELECT estado_caso, id_estadomuestreo, realizado_por_gem
                FROM App_Ma_Agenda_MUESTREOS
                WHERE id_agendamam = @id_agenda_check
            `);
            if (stateResult.recordset.length === 0) {
                await transaction.rollback();
                throw new Error('El muestreo no existe');
            }
            const currentState = stateResult.recordset[0];
            const currentEstado = (currentState.estado_caso || '').toUpperCase();
            if (currentEstado.includes('CANCELAD') || currentEstado.includes('ANULAD')) {
                await transaction.rollback();
                throw new Error('Este muestreo ya está cancelado');
            }
            // id_estadomuestreo = 3 → REALIZADO; realizado_por_gem indica ejecución
            if (currentState.id_estadomuestreo === 3 || currentState.realizado_por_gem) {
                await transaction.rollback();
                throw new Error('No se puede cancelar un muestreo ya ejecutado');
            }

            // Queda registrado quién canceló y cómo estaba antes, para poder deshacerlo
            await registrarCancelacion(transaction, { idsAgenda: [idAgenda], user, idMotivo: idMotivoCancelacion, observacion: observations });

            // 1. Cancelar Item de Agenda (Individual)
            const agendaReq = new sql.Request(transaction);
            agendaReq.input('id_agenda', sql.Numeric(18, 0), idAgenda);
            agendaReq.input('motivo', sql.VarChar(500), observations || '');
            agendaReq.input('id_motivo', sql.Int, Number(idMotivoCancelacion));
            agendaReq.input('id_estado', sql.Int, 6); // 6 = Cancelado en ADL (la cancelación desde ADL ONE la hace coordinación)
            await agendaReq.query(`
                UPDATE App_Ma_Agenda_MUESTREOS
                SET estado_caso = 'CANCELADO',
                    id_estadomuestreo = @id_estado,
                    id_motivocancelacion = @id_motivo,
                    motivo_cancelacion = @motivo
                WHERE id_agendamam = @id_agenda
            `);

            // 2. Verificar si quedan otros ítems activos para esta ficha
            const checkReq = new sql.Request(transaction);
            checkReq.input('id_ficha', sql.Numeric(18, 0), idFicha);
            const activeResult = await checkReq.query(`
                SELECT COUNT(*) as active_count 
                FROM App_Ma_Agenda_MUESTREOS 
                WHERE id_fichaingresoservicio = @id_ficha 
                AND (estado_caso IS NULL OR estado_caso != 'CANCELADO')
            `);

            const activeCount = activeResult.recordset[0].active_count;
            const newFichaStatus = activeCount > 0 ? 5 : 7; // 5 = En Proceso, 7 = CANCELADO
            const newFichaEstadoText = activeCount > 0 ? 'EN PROCESO' : 'CANCELADO';

            // 3. Actualizar el estado de la Ficha (ENC) según corresponda
            const encReq = new sql.Request(transaction);
            encReq.input('id_ficha_enc', sql.Numeric(18, 0), idFicha);
            encReq.input('new_status', sql.Int, newFichaStatus);
            encReq.input('new_estado_text', sql.VarChar(50), newFichaEstadoText);
            await encReq.query(`
                UPDATE App_Ma_FichaIngresoServicio_ENC 
                SET id_validaciontecnica = @new_status,
                    estado_ficha = @new_estado_text
                WHERE id_fichaingresoservicio = @id_ficha_enc
            `);

            // 4. Log Historial
            await this.logHistorial(transaction, {
                idFicha: idFicha,
                idUsuario: user?.id || 0,
                accion: 'CANCELACION_MUESTREO',
                estadoAnterior: 'En Proceso',
                estadoNuevo: newFichaEstadoText,
                observacion: `Muestreo individual cancelado. Motivo: ${observations || 'No especificado'}. Ficha queda en estado: ${newFichaEstadoText}`
            });

            await transaction.commit();
            logger.info(`Muestreo cancelado exitosamente: Agenda ${idAgenda}`);

            // Si el punto era parte de una visita, sus documentos (FoMa y cadenas) cambian o recién pueden generarse: se le avisa a ADL SAMPLING,
            // que los regenera solo si todos los puntos activos de la visita ya están completos. Un fallo aquí no afecta la cancelación.
            this.avisarVisitaCambiada(idAgenda);

            // NOTIFICACIÓN: Muestreo Cancelado
            if (!opciones.sinNotificar) try {
                const poolNotif = await getConnection();
                const reqNotif = poolNotif.request();
                reqNotif.input('idAgenda', sql.BigInt, Number(idAgenda));
                const detailRes = await reqNotif.query(`
                    SELECT
                        a.frecuencia_correlativo,
                        a.fecha_muestreo,
                        f.fichaingresoservicio,
                        m.nombre_muestreador
                    FROM App_Ma_Agenda_MUESTREOS a
                    INNER JOIN App_Ma_FichaIngresoServicio_ENC f ON a.id_fichaingresoservicio = f.id_fichaingresoservicio
                    LEFT JOIN mae_muestreador m ON a.id_muestreador = m.id_muestreador
                    WHERE a.id_agendamam = @idAgenda
                `);

                if (detailRes.recordset.length > 0) {
                    const info = detailRes.recordset[0];
                    const notifDate = new Date();
                    const notifFechaStr = notifDate.toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' });

                    let fechaMuestreoStr = 'No asignada';
                    if (info.fecha_muestreo) {
                        fechaMuestreoStr = new Date(info.fecha_muestreo).toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' });
                    }

                    // Robust user name resolution (matching batchUpdateAgenda pattern)
                    let canceladoPor = user.usuario || user.nombre_usuario || user.nombre || user.name || user.username;
                    if (!canceladoPor || canceladoPor === 'Sistema' || canceladoPor === 'undefined' || canceladoPor === 'Usuario') {
                        if (user.id && user.id !== 0) {
                            try {
                                const uReq = poolNotif.request();
                                uReq.input('uid', sql.Numeric(10, 0), user.id);
                                const uRes = await uReq.query('SELECT usuario FROM mae_usuario WHERE id_usuario = @uid');
                                if (uRes.recordset.length > 0) {
                                    canceladoPor = uRes.recordset[0].usuario;
                                }
                            } catch (e) {
                                logger.warn('Failed to fetch user name for cancel notification', e);
                            }
                        }
                    }
                    canceladoPor = canceladoPor || 'Usuario';

                    this.getFichaContextForNotification(idFicha, canceladoPor, 'Cancelación de Muestreo', pool).then(baseContext => {
                        unsService.trigger('FICHA_MUESTREO_CANCELADO', {
                            ...baseContext,
                            correlativo: (info.fichaingresoservicio || String(idFicha)).trim(),
                            id_usuario_accion: user ? (user.id || user.id_usuario || 0) : 0,
                            muestreo_correlativo: (info.frecuencia_correlativo || '').trim(),
                            CANTIDAD_CANCELADOS: 1 + (opciones.otrosPuntos?.length || 0),
                            PUNTOS_CANCELADOS: [baseContext.PUNTO_PROPIO, ...(opciones.otrosPuntos || [])].filter(Boolean).join(', '),
                            fecha_muestreo: fechaMuestreoStr,
                            muestreador: info.nombre_muestreador || 'No asignado',
                            OBSERVACION: observations || 'No especificado',
                            usuario_cancela: canceladoPor
                        }).catch(e => logger.warn('UNS trigger failed:', e));
                    }).catch(e => logger.error('Error in getFichaContextForNotification:', e));
                }
            } catch (e) {
                logger.warn('Error enviando notificación de cancelación:', e);
            }

            return { success: true, message: 'Muestreo cancelado correctamente' };

        } catch (error) {
            logger.error('Error en cancelAgendaSampling:', error);
            if (transaction) await transaction.rollback();
            throw error;
        }
    }

    // Equipos nuevos de un muestreador en los muestreos que ya tiene asignados.
    // Al asignar un muestreo se copian a App_Ma_Equipos_MUESTREOS los equipos que el muestreador tenía EN ESE MOMENTO (y la app ADL SAMPLING solo muestra esa copia).
    // Si después se le asignan equipos, no aparecían. Esto agrega los que faltan, SOLO agrega: nunca quita ni cambia lo ya copiado (ni las versiones elegidas a mano).
    // Un equipo que ya tuvo fila en ese muestreo (aunque esté desactivado) no se vuelve a agregar: alguien lo quitó o lo cambió a propósito.
    // Se aplica a los muestreos asignados (con fecha y muestreador), no cancelados, no ejecutados y cuyo instalador/retiro aún no empezó, sin importar en qué etapa
    // esté la ficha (salvo cancelada o ciclo cerrado) y con fecha de hace máximo 7 días o futura (no se tocan muestreos viejos que quedaron pendientes). `idMuestreador` / `idFicha` acotan; sin ellos revisa todos los muestreos pendientes.
    async sincronizarEquiposMuestreo({ idMuestreador = null, idFicha = null, user = null } = {}) {
        const pool = await getConnection();
        const transaction = new sql.Transaction(pool);
        await transaction.begin();
        try {
            const rq = new sql.Request(transaction);
            rq.input('s', sql.Numeric(10, 0), idMuestreador ? Number(idMuestreador) : null);
            rq.input('f', sql.Numeric(10, 0), idFicha ? Number(idFicha) : null);
            const res = await rq.query(`
                DECLARE @ins TABLE (id_fichaingresoservicio NUMERIC(10,0), frecuencia_correlativo VARCHAR(50), id_equipo NUMERIC(10,0), id_muestreador NUMERIC(10,0));
                INSERT INTO App_Ma_Equipos_MUESTREOS
                    (id_fichaingresoservicio, frecuencia_correlativo, id_equipo, tienefc, error0, error15, error30, id_muestreador, seleccionado, usado_instalacion, usado_retiro, version, estado)
                OUTPUT inserted.id_fichaingresoservicio, inserted.frecuencia_correlativo, inserted.id_equipo, inserted.id_muestreador INTO @ins
                SELECT DISTINCT a.id_fichaingresoservicio, RTRIM(a.frecuencia_correlativo), e.id_equipo,
                       NULLIF(LEFT(LTRIM(RTRIM(ISNULL(e.tienefc, ''))), 1), ''), e.error0, e.error15, e.error30, s.id_muestreador,
                       'N', NULL, NULL, ISNULL(e.version, 'v1'), 'ACTIVO'
                FROM App_Ma_Agenda_MUESTREOS a
                INNER JOIN App_Ma_FichaIngresoServicio_ENC f ON f.id_fichaingresoservicio = a.id_fichaingresoservicio
                CROSS APPLY (VALUES (a.id_muestreador, 'I'), (a.id_muestreador2, 'R')) s(id_muestreador, rol)
                INNER JOIN mae_equipo e ON e.id_muestreador = s.id_muestreador
                WHERE s.id_muestreador > 0
                  AND (@s IS NULL OR s.id_muestreador = @s)
                  AND (@f IS NULL OR a.id_fichaingresoservicio = @f)
                  AND f.id_validaciontecnica NOT IN (7, 8)
                  AND a.fecha_muestreo IS NOT NULL AND a.fecha_muestreo >= DATEADD(DAY, -7, CAST(GETDATE() AS DATE))
                  AND ISNULL(a.estado_caso, '') NOT LIKE '%CANCELAD%' AND ISNULL(a.estado_caso, '') NOT LIKE '%ANULAD%'
                  AND ISNULL(a.id_estadomuestreo, 0) <> 3
                  AND UPPER(LTRIM(RTRIM(ISNULL(CAST(a.realizado_por_gem AS NVARCHAR(10)), '')))) NOT IN ('S', 'SI', 'SÍ', '1', 'TRUE')
                  AND ((s.rol = 'I' AND UPPER(ISNULL(a.instalacion_completado, 'N')) <> 'S') OR (s.rol = 'R' AND UPPER(ISNULL(a.retiro_completado, 'N')) <> 'S'))
                  AND NOT EXISTS (
                      SELECT 1 FROM App_Ma_Equipos_MUESTREOS m
                      WHERE m.id_fichaingresoservicio = a.id_fichaingresoservicio AND RTRIM(m.frecuencia_correlativo) = RTRIM(a.frecuencia_correlativo)
                        AND m.id_equipo = e.id_equipo AND m.id_muestreador = s.id_muestreador);
                SELECT i.id_fichaingresoservicio, i.frecuencia_correlativo, i.id_equipo, i.id_muestreador, e.codigo, e.nombre
                FROM @ins i LEFT JOIN mae_equipo e ON e.id_equipo = i.id_equipo
                ORDER BY i.id_fichaingresoservicio, i.frecuencia_correlativo, e.codigo;`);
            const agregados = res.recordset || [];
            const porMuestreo = new Map();
            for (const r of agregados) {
                const k = `${r.id_fichaingresoservicio}|${String(r.frecuencia_correlativo).trim()}`;
                if (!porMuestreo.has(k)) porMuestreo.set(k, { ficha: Number(r.id_fichaingresoservicio), correlativo: String(r.frecuencia_correlativo).trim(), equipos: [] });
                porMuestreo.get(k).equipos.push(String(r.codigo || r.id_equipo).trim());
            }
            const userId = user ? (user.id_usuario || user.id || 0) : 0;
            for (const m of porMuestreo.values()) {
                await this.logHistorial(transaction, {
                    idFicha: m.ficha, idUsuario: userId, accion: 'EQUIPOS_ACTUALIZADOS', estadoAnterior: '', estadoNuevo: '',
                    observacion: `Se agregaron al muestreo ${m.correlativo} los equipos nuevos del muestreador: ${m.equipos.join(', ')}.`,
                });
            }
            await transaction.commit();
            if (agregados.length > 0) logger.info(`[EQUIPOS] Sincronización: ${agregados.length} equipos agregados en ${porMuestreo.size} muestreos`);
            return { agregados: agregados.length, muestreos: [...porMuestreo.values()] };
        } catch (error) {
            try { await transaction.rollback(); } catch (_) { /* ya revertida */ }
            logger.error('[EQUIPOS] Error sincronizando equipos de muestreos:', error);
            throw error;
        }
    }

    async getSamplingEquipos(idFicha, correlativo) {
        const pool = await getConnection();
        try {
            const request = pool.request();
            request.input('idFicha', sql.Numeric(10, 0), idFicha);
            request.input('correlativo', sql.VarChar(50), correlativo);

            const result = await request.query(`
                SELECT 
                    ae.*,
                    e.nombre as nombre_equipo,
                    e.codigo as codigo_actual_equipo,
                    e.tipoequipo as tipo_equipo
                FROM App_Ma_Equipos_MUESTREOS ae
                LEFT JOIN mae_equipo e ON (ae.codigo_equipo IS NOT NULL AND e.codigo = ae.codigo_equipo)
                                      OR (ae.codigo_equipo IS NULL AND e.id_equipo = ae.id_equipo)
                WHERE ae.id_fichaingresoservicio = @idFicha
                  AND ae.frecuencia_correlativo = @correlativo
                  AND ISNULL(ae.estado, 'ACTIVO') = 'ACTIVO'
            `);
            return result.recordset;
        } catch (error) {
            logger.error('Error in getSamplingEquipos:', error);
            throw error;
        }
    }

    async generateFichaPdfBuffer(id) {
        try {
            const doc = new PDFDocument({ margin: 40, size: 'A4' });
            const buffers = [];

            return new Promise(async (resolve, reject) => {
                doc.on('data', buffers.push.bind(buffers));
                doc.on('end', () => {
                    const pdfData = Buffer.concat(buffers);
                    resolve(pdfData);
                });
                doc.on('error', reject);

                await this._drawFichaToPdf(doc, id, { isFirst: true });
                doc.end();
            });
        } catch (error) {
            logger.error('Error generating Ficha PDF:', error);
            throw error;
        }
    }

    async generateBulkFichaPdfBuffer(ids) {
        try {
            const doc = new PDFDocument({ margin: 40, size: 'A4' });
            const buffers = [];

            return new Promise(async (resolve, reject) => {
                doc.on('data', buffers.push.bind(buffers));
                doc.on('end', () => {
                    const pdfData = Buffer.concat(buffers);
                    resolve(pdfData);
                });
                doc.on('error', reject);

                for (let i = 0; i < ids.length; i++) {
                    await this._drawFichaToPdf(doc, ids[i], { isFirst: i === 0 });
                }
                doc.end();
            });
        } catch (error) {
            logger.error('Error generating Bulk Ficha PDF:', error);
            throw error;
        }
    }

    async _drawFichaToPdf(doc, id, options = { isFirst: true }) {
        const ficha = await this.getFichaById(id);
        if (!ficha) return;

        if (!options.isFirst) {
            doc.addPage();
        }

        // Fetch agenda
        const pool = await getConnection();
        const request = pool.request();
        request.input('id', sql.Numeric(10, 0), id);
        // M-06: traer también datos de ejecución del muestreo (fechas reales, totalizadores, ejecutor GEM, observaciones y condiciones)
        const agendaRes = await request.query(`
            SELECT a.id_agendamam, a.frecuencia_correlativo, a.fecha_muestreo,
                   a.ma_muestreo_fechai, a.ma_muestreo_fechat,
                   a.muestreador_fechai, a.muestreador_fechat,
                   a.totalizador_inicio, a.totalizador_final,
                   a.realizado_por_gem, a.estado_caso,
                   a.observaciones_muestreador, a.observaciones_muestreador2,
                   a.condicionmedicion_flujolaminar, a.condicionmedicion_velocidaduniforme, a.condicionmedicion_observacion,
                   m1.nombre_muestreador as instalacion,
                   m2.nombre_muestreador as retiro,
                   e.nombre_estadomuestreo
            FROM App_Ma_Agenda_MUESTREOS a
            LEFT JOIN mae_muestreador m1 ON a.id_muestreador = m1.id_muestreador
            LEFT JOIN mae_muestreador m2 ON a.id_muestreador2 = m2.id_muestreador
            LEFT JOIN mae_estadomuestreo e ON a.id_estadomuestreo = e.id_estadomuestreo
            WHERE a.id_fichaingresoservicio = @id AND ${sqlNoQuitado()}
            ORDER BY a.id_agendamam ASC
        `);
        const agenda = agendaRes.recordset;

        // Fetch results and equipments for executed samplings
        const resultsRes = await pool.request()
            .input('id', sql.Numeric(10, 0), id)
            .query(`
                SELECT r.frecuencia_correlativo, t.nombre_tecnica AS parametro, r.tipo_analisis, r.estado AS valor
                FROM App_Ma_Resultados r
                INNER JOIN mae_tecnica t ON r.id_tecnica = t.id_tecnica
                WHERE r.id_fichaingresoservicio = @id
            `);
        const allResults = resultsRes.recordset;

        const equipmentsRes = await pool.request()
            .input('id', sql.Numeric(10, 0), id)
            .query(`
                SELECT e.frecuencia_correlativo, eq.nombre, eq.codigo, e.usado_instalacion, e.usado_retiro
                FROM App_Ma_Equipos_MUESTREOS e
                INNER JOIN mae_equipo eq ON (e.codigo_equipo IS NOT NULL AND eq.codigo = e.codigo_equipo)
                                        OR (e.codigo_equipo IS NULL AND eq.id_equipo = e.id_equipo)
                WHERE e.id_fichaingresoservicio = @id 
                  AND e.seleccionado = 'S'
                  AND ISNULL(e.estado, 'ACTIVO') = 'ACTIVO'
            `);
        const allEquipments = equipmentsRes.recordset;

        // Fetch historial for observations
        const historial = await this.getHistorial(id);

        // Helper to format date
        const formatDate = (dateString) => {
            if (!dateString) return '';
            const d = new Date(dateString);
            if (isNaN(d.getTime())) return dateString;
            return d.toLocaleDateString('es-CL');
        };

        // Helper for two-column details
        const addTwoColumnDetail = (label1, value1, label2, value2) => {
            doc.font('Helvetica-Bold').fontSize(9).text(label1, 40, doc.y, { continued: true, width: 250 });
            doc.font('Helvetica').text(`: ${value1 || '-'}`, { continued: false });
            const currentY = doc.y - doc.currentLineHeight();

            if (label2) {
                doc.font('Helvetica-Bold').text(label2, 300, currentY, { continued: true, width: 250 });
                doc.font('Helvetica').text(`: ${value2 || '-'}`, { continued: false });
            }
            doc.moveDown(0.2);
        };

        const addSectionTitle = (title, align = 'left') => {
            doc.moveDown(0.5);
            // Dibujar la línea de separación primero
            doc.moveTo(40, doc.y).lineTo(555, doc.y).strokeColor('#e5e7eb').stroke();
            doc.moveDown(0.5);
            
            // Dibujar el subtítulo debajo de la línea
            const titleOpts = { align: align, width: 515 };
            doc.font('Helvetica-Bold').fontSize(11).fillColor('#1f4e78').text(title, 40, doc.y, titleOpts);
            doc.moveDown(0.5);
            doc.fillColor('black');
        };

        // --- HEADER LOGO & TITLE ---
        const logoPath = path.resolve(process.cwd(), '../frontend-adlone/src/assets/images/logo-adlone.png');
        if (fs.existsSync(logoPath)) {
            doc.image(logoPath, 40, 30, { width: 120 });
        }

        doc.moveDown(2); // Provide enough space after the logo
        doc.font('Helvetica-Bold').fontSize(14).fillColor('#1f4e78').text('FICHA DE INGRESO DE SERVICIO - MEDIO AMBIENTE', 40, doc.y, { align: 'center', width: 515 });
        doc.fillColor('black');
        doc.moveDown(1.5);

        // --- DATOS PRINCIPALES ---
        addSectionTitle('Información General');
        addTwoColumnDetail('N° Ficha', ficha.fichaingresoservicio || id, 'Estado', ficha.estado_ficha || 'VIGENTE');
        addTwoColumnDetail('Fecha Creación', formatDate(ficha.fecha_fichacomercial || ficha.fecha), 'Tipo', ficha.tipo_fichaingresoservicio);
        addTwoColumnDetail('Monitoreo (Agua/RIL)', ficha.tipo_fichaingresoservicio, 'Tipo de Agua', ficha.nombre_tipoagua || ficha.nombre_tipoagua_ma);
        addTwoColumnDetail('Responsable Muestreo', ficha.responsablemuestreo || ficha.responsable, 'Cargo Responsable', ficha.nombre_cargo || ficha.nombre_cargo_ma);

        // --- CLIENTES Y UBICACION ---
        addSectionTitle('Cliente, Servicio y Ubicación');
        addTwoColumnDetail('Empresa Facturar', ficha.nombre_empresa, 'Empresa de Servicio', ficha.nombre_empresaservicios);
        addTwoColumnDetail('Fuente Emisora', ficha.nombre_centro, 'Ubicación', ficha.ubicacion);
        addTwoColumnDetail('Región', ficha.nombre_region, 'Comuna', ficha.nombre_comuna);
        addTwoColumnDetail('Código', ficha.codigo_centro, 'Contacto Empresa', ficha.nombre_contacto);
        addTwoColumnDetail('Correo Contacto', ficha.email_contacto, 'Tabla', ficha.nombre_tabla_largo);
        addTwoColumnDetail('Objetivo Muestreo', ficha.nombre_objetivomuestreo_ma, 'Instrumento Ambiental', ficha.instrumento_ambiental);
        addTwoColumnDetail('¿Es ETFA?', ficha.etfa === 'S' || ficha.etfa === true ? 'Sí' : 'No', 'Inspector Ambiental', ficha.agenda?.nombre_inspector || '-');
        addTwoColumnDetail('Componente Ambiental', ficha.nombre_tipomuestra_ma || ficha.nombre_tipomuestra, 'Sub Área', ficha.nombre_subarea);
        addTwoColumnDetail('Punto Muestreo', ficha.ma_punto_muestreo, 'Zona / Coordenadas', formatearCoordenadasUtm(ficha.ma_coordenadas));

        // --- MUESTREO Y PLANIFICACION ---
        addSectionTitle('Detalles de Muestreo y Planificación');
        addTwoColumnDetail('Frecuencia', ficha.agenda?.id_frecuencia || ficha.agenda?.frecuencia || ficha.nombre_frecuencia, 'Periodo', ficha.agenda?.frecuencia_factor);
        addTwoColumnDetail('Multiplicado Por', ficha.agenda?.frecuencia_factor, 'Total Servicios', ficha.agenda?.total_servicios);
        addTwoColumnDetail('Tipo Muestreo', ficha.nombre_tipomuestreo, 'Tipo Muestra', ficha.nombre_tipomuestra);
        addTwoColumnDetail('Actividad', ficha.nombre_actividadmuestreo, 'Duración Muestreo', ficha.ma_duracion_muestreo);
        addTwoColumnDetail('Tipo Descarga', ficha.nombre_tipodescarga, 'Referencia Maps', ficha.referencia_googlemaps);

        // --- CAUDAL Y MEDICIÓN ---
        const hasCaudalDetails = ficha.nombre_formacanal || ficha.nombre_dispositivohidraulico;
        if (hasCaudalDetails || ficha.medicion_caudal) {
            addSectionTitle('Medición y Caudal');
            addTwoColumnDetail('¿Medición Caudal?', ficha.medicion_caudal || (ficha.medicioncaudal === 1 ? 'Sí' : (ficha.medicioncaudal === 2 ? 'No' : ficha.medicioncaudal)), 'Modalidad', ficha.nombre_modalidad);

            if (ficha.nombre_formacanal) {
                addTwoColumnDetail('Forma Canal', ficha.nombre_formacanal, `Valor (${ficha.nombre_um_formacanal || '-'})`, ficha.formacanal_medida);
            }
            if (ficha.nombre_dispositivohidraulico) {
                addTwoColumnDetail('Disp. Hidráulico', ficha.nombre_dispositivohidraulico, `Valor (${ficha.nombre_um_dispositivohidraulico || '-'})`, ficha.dispositivohidraulico_medida);
            }
        }

        // --- PAGINA 2: OBSERVACIONES Y ANALISIS ---
        const hasObservations = (historial && historial.length > 0) || ficha.observaciones_comercial || ficha.observaciones_jefaturatecnica;
        const hasAnalisis = (ficha.detalles && ficha.detalles.length > 0);

        if (hasObservations || hasAnalisis) {
            doc.addPage();

            // --- OBSERVACIONES (HISTORIAL) ---
            if (historial && historial.length > 0) {
                addSectionTitle('Historial de Observaciones');
                const sortedHistorial = [...historial].reverse();

                const tableObs = {
                    headers: [
                        { label: "Fecha y Hora", property: "fecha", width: 90 },
                        { label: "Área", property: "area", width: 80 },
                        { label: "Usuario", property: "user", width: 100 },
                        { label: "Observación", property: "obs", width: 245 }
                    ],
                    rows: sortedHistorial.map(item => {
                        const dateStr = item.fecha ? new Date(item.fecha).toLocaleString('es-CL') : 'Sin fecha';
                        const userStr = item.nombre_real || item.nombre_usuario || 'Sistema';
                        const obsText = item.observacion || 'Sin observaciones.';

                        let areaStr = 'Área';
                        if (item.accion === 'CREACION_FICHA') areaStr = 'Comercial';
                        if (item.accion === 'APROBACION_TECNICA' || item.accion === 'RECHAZO_TECNICA') areaStr = 'Técnica';
                        if (item.accion === 'APROBACION_COORDINACION' || item.accion === 'RECHAZO_COORDINACION') areaStr = 'Coordinación';
                        if (item.accion === 'ASIGNACION_MUESTREO' || item.accion === 'CANCELACION_MUESTREO') areaStr = 'Coord. Muestreo';

                        return [dateStr, areaStr, userStr, obsText];
                    })
                };

                doc.moveDown(0.5);
                const tableWidth = 515;
                const startX = (595 - tableWidth) / 2;

                doc.table(tableObs, {
                    width: tableWidth,
                    x: startX,
                    prepareHeader: () => doc.font("Helvetica-Bold").fontSize(8).fillColor('black'),
                    prepareRow: () => doc.font("Helvetica").fontSize(8).fillColor('#374151')
                });
            }
            else if (ficha.observaciones_comercial || ficha.observaciones_jefaturatecnica) {
                addSectionTitle('Observaciones');
                if (ficha.observaciones_comercial) {
                    doc.font('Helvetica-Bold').fontSize(9).text('Comercial: ', { continued: true });
                    doc.font('Helvetica').text(ficha.observaciones_comercial);
                    doc.moveDown(0.5);
                }
                if (ficha.observaciones_jefaturatecnica) {
                    doc.font('Helvetica-Bold').fontSize(9).text('Técnica: ', { continued: true });
                    doc.font('Helvetica').text(ficha.observaciones_jefaturatecnica);
                    doc.moveDown(0.5);
                }
            }

            // --- ANALISIS ---
            if (hasAnalisis) {
                doc.moveDown(1);
                addSectionTitle('Análisis Físico / Químico / Hidrobiológico');
                const tableAnalisis = {
                    headers: [
                        { label: "Análisis", property: "ana", width: 85 },
                        { label: "Tipo Muestra", property: "tm", width: 50 },
                        { label: "Límite Min", property: "lmin", width: 40 },
                        { label: "Límite Max", property: "lmax", width: 40 },
                        { label: "Error", property: "err", width: 30 },
                        { label: "Error Min", property: "emin", width: 40 },
                        { label: "Error Max", property: "emax", width: 40 },
                        { label: "Tipo Entrega", property: "ent", width: 50 },
                        { label: "Lab. Derivado", property: "lab1", width: 70 },
                        { label: "Lab. Secundario", property: "lab2", width: 70 }
                    ],
                    rows: ficha.detalles.map(a => [
                        a.nombre_tecnica || a.nombre_referenciaanalisis || a.nombre_matriz || '',
                        a.tipo_analisis || 'Terreno',
                        a.limitemax_d || '-',
                        a.limitemax_h || '-',
                        a.llevaerror === 'S' ? 'Sí' : 'No',
                        a.error_min || '-',
                        a.error_max || '-',
                        a.nombre_tipoentrega || (a.id_tipoentrega === 1 ? 'Directa' : (a.id_tipoentrega === 2 ? 'Transporte' : '-')),
                        a.nombre_laboratorioensayo || (a.tipo_analisis === 'Terreno' ? 'Interno' : '-'),
                        a.nombre_laboratorioensayo_2 || '-'
                    ])
                };
                doc.moveDown(0.5);
                const analWidth = 515;
                const analStartX = (595 - analWidth) / 2;

                doc.table(tableAnalisis, {
                    width: analWidth,
                    x: analStartX,
                    prepareHeader: () => doc.font("Helvetica-Bold").fontSize(7).fillColor('black'),
                    prepareRow: () => doc.font("Helvetica").fontSize(7).fillColor('#374151')
                });
            }
        }

        // --- MUESTREOS (AGENDA) ---
        if (agenda && agenda.length > 0) {
            doc.addPage();
            addSectionTitle('Asignación de Fechas y Muestreadores');

            const tableAgenda = {
                headers: [
                    { label: "Corr.", property: "corr", width: 90 },
                    { label: "Fecha", property: "fecha", width: 80 },
                    { label: "Instalación", property: "inst", width: 120 },
                    { label: "Retiro", property: "ret", width: 120 },
                    { label: "Estado", property: "est", width: 80 }
                ],
                rows: agenda.map(a => [
                    a.frecuencia_correlativo || '',
                    a.fecha_muestreo ? new Date(a.fecha_muestreo).toLocaleDateString('es-CL', { timeZone: 'UTC' }) : 'Sin fecha',
                    a.instalacion || 'No asignado',
                    a.retiro || '-',
                    a.nombre_estadomuestreo || ''
                ])
            };
            doc.table(tableAgenda, {
                width: 510,
                prepareHeader: () => doc.font("Helvetica-Bold").fontSize(9).fillColor('black'),
                prepareRow: () => doc.font("Helvetica").fontSize(8).fillColor('#374151')
            });

            // M-06: sección con datos REALES de ejecución (cuando hay muestreos ejecutados)
            const ejecutados = agenda.filter(a => {
                const esEjecutado = (a.realizado_por_gem && String(a.realizado_por_gem).trim().length > 0)
                    || (a.ma_muestreo_fechai && new Date(a.ma_muestreo_fechai).getFullYear() > 1900)
                    || (a.totalizador_inicio && Number(a.totalizador_inicio) > 0)
                    || (a.totalizador_final && Number(a.totalizador_final) > 0);
                return esEjecutado;
            });
            if (ejecutados.length > 0) {
                doc.moveDown(1);
                addSectionTitle('Datos de Ejecución del Muestreo');
                const formatDateTime = (d) => {
                    if (!d) return '-';
                    const dt = new Date(d);
                    if (isNaN(dt.getTime()) || dt.getFullYear() < 1901) return '-';
                    return dt.toLocaleString('es-CL', { timeZone: 'America/Santiago' });
                };
                const tableEjec = {
                    headers: [
                        { label: "Corr.", property: "corr", width: 80 },
                        { label: "Inst. Real", property: "instReal", width: 95 },
                        { label: "Retiro Real", property: "retReal", width: 95 },
                        { label: "Totaliz. Inicio", property: "tIni", width: 70 },
                        { label: "Totaliz. Final", property: "tFin", width: 70 },
                        { label: "Ejecutado por", property: "porGem", width: 100 }
                    ],
                    rows: ejecutados.map(a => [
                        a.frecuencia_correlativo || '',
                        formatDateTime(a.ma_muestreo_fechai || a.muestreador_fechai),
                        formatDateTime(a.ma_muestreo_fechat || a.muestreador_fechat),
                        // 0 = no se usó totalizador (relleno con que se crea la agenda)
                        Number(a.totalizador_inicio) > 0 ? String(a.totalizador_inicio) : '-',
                        Number(a.totalizador_final) > 0 ? String(a.totalizador_final) : '-',
                        a.realizado_por_gem || '-'
                    ])
                };
                doc.table(tableEjec, {
                    width: 510,
                    prepareHeader: () => doc.font("Helvetica-Bold").fontSize(9).fillColor('black'),
                    prepareRow: () => doc.font("Helvetica").fontSize(8).fillColor('#374151')
                });

                // Render detail for each executed sampling
                ejecutados.forEach(a => {
                    const corr = a.frecuencia_correlativo;
                    const samplingResults = allResults.filter(r => r.frecuencia_correlativo === corr && r.tipo_analisis !== 'Laboratorio' && r.tipo_analisis !== 'CostoOperativo');
                    const samplingEquips = allEquipments.filter(e => e.frecuencia_correlativo === corr);

                    if (samplingResults.length > 0 || samplingEquips.length > 0 || a.observaciones_muestreador || a.observaciones_muestreador2 || a.condicionmedicion_flujolaminar || a.condicionmedicion_velocidaduniforme) {
                        if (doc.y > 700) {
                            doc.addPage();
                            addSectionTitle('Detalle de Ejecución (Continuación)');
                        } else {
                            doc.moveDown(0.5);
                        }

                        doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#2b5b84').text(`Detalle de Ejecución — Corr. ${corr}`, 40, doc.y);
                        doc.fillColor('black');
                        doc.moveDown(0.2);

                        // 1. Equipments used
                        if (samplingEquips.length > 0) {
                            const instEquips = samplingEquips.filter(e => e.usado_instalacion === 'S').map(e => `${e.nombre} (${e.codigo})`).join(', ');
                            const retEquips = samplingEquips.filter(e => e.usado_retiro === 'S').map(e => `${e.nombre} (${e.codigo})`).join(', ');
                            
                            doc.font('Helvetica-Bold').fontSize(8).text('Equipos Utilizados:', 50, doc.y, { continued: true });
                            doc.font('Helvetica').fontSize(8).text(` Instalación: ${instEquips || 'Ninguno'} | Retiro: ${retEquips || 'Ninguno'}`);
                            doc.moveDown(0.15);
                        }

                        // 2. Terrain results
                        if (samplingResults.length > 0) {
                            doc.font('Helvetica-Bold').fontSize(8).text('Mediciones de Terreno: ', 50, doc.y, { continued: true });
                            const resultsStr = samplingResults.map(r => `${r.parametro}: ${r.valor || '-'}`).join('  |  ');
                            doc.font('Helvetica').fontSize(8).text(resultsStr);
                            doc.moveDown(0.15);
                        }

                        // 3. Observations and conditions
                        const detailsParts = [];
                        if (a.observaciones_muestreador && a.observaciones_muestreador !== 'Sin observaciones.') {
                            detailsParts.push(`Obs. Inst.: ${a.observaciones_muestreador}`);
                        }
                        if (a.observaciones_muestreador2 && a.observaciones_muestreador2 !== 'Sin observaciones.') {
                            detailsParts.push(`Obs. Retiro: ${a.observaciones_muestreador2}`);
                        }
                        
                        const conds = [];
                        if (a.condicionmedicion_flujolaminar) conds.push(`Flujo Laminar: ${a.condicionmedicion_flujolaminar === 'S' ? 'Sí' : 'No'}`);
                        if (a.condicionmedicion_velocidaduniforme) conds.push(`Velocidad Uniforme: ${a.condicionmedicion_velocidaduniforme === 'S' ? 'Sí' : 'No'}`);
                        if (a.condicionmedicion_observacion && a.condicionmedicion_observacion !== 'Sin observaciones.') conds.push(`Obs. Cond.: ${a.condicionmedicion_observacion}`);

                        if (conds.length > 0) {
                            detailsParts.push(`Condiciones: [${conds.join(' | ')}]`);
                        }

                        if (detailsParts.length > 0) {
                            doc.font('Helvetica-Bold').fontSize(8).text('Detalles Muestreo: ', 50, doc.y, { continued: true });
                            doc.font('Helvetica').fontSize(8).text(detailsParts.join('  |  '));
                            doc.moveDown(0.15);
                        }
                    }
                });
            }
        }
    }

    async generateFichaExcelBuffer(id) {
        try {
            const ficha = await this.getFichaById(id);
            if (!ficha) throw new Error("Ficha no encontrada");

            const pool = await getConnection();
            const request = pool.request();
            request.input('id', sql.Numeric(10, 0), id);

            const [agendaRes, historial] = await Promise.all([
                request.query(`
                    SELECT a.id_agendamam, a.frecuencia_correlativo, a.fecha_muestreo,
                           m1.nombre_muestreador as instalacion,
                           m2.nombre_muestreador as retiro,
                           e.nombre_estadomuestreo
                    FROM App_Ma_Agenda_MUESTREOS a
                    LEFT JOIN mae_muestreador m1 ON a.id_muestreador = m1.id_muestreador
                    LEFT JOIN mae_muestreador m2 ON a.id_muestreador2 = m2.id_muestreador
                    LEFT JOIN mae_estadomuestreo e ON a.id_estadomuestreo = e.id_estadomuestreo
                    WHERE a.id_fichaingresoservicio = @id AND ${sqlNoQuitado()}
                    ORDER BY a.id_agendamam ASC
                `),
                this.getHistorial(id)
            ]);

            const workbook = new ExcelJS.Workbook();
            const sheet = workbook.addWorksheet('Ficha de Ingreso');

            // --- Estilos ---
            const titleStyle = { font: { bold: true, size: 14 } };
            const headerStyle = { font: { bold: true }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE5E7EB' } } };

            let currentRow = 1;

            // --- SECCIÓN 1: INFORMACIÓN GENERAL ---
            sheet.getCell(`A${currentRow}`).value = 'FICHA DE INGRESO DE SERVICIO';
            sheet.getCell(`A${currentRow}`).font = titleStyle;
            currentRow += 2;

            const addRow = (label1, value1, label2, value2) => {
                sheet.getCell(`A${currentRow}`).value = label1;
                sheet.getCell(`A${currentRow}`).font = { bold: true };
                sheet.getCell(`B${currentRow}`).value = value1 || '-';
                if (label2) {
                    sheet.getCell(`D${currentRow}`).value = label2;
                    sheet.getCell(`D${currentRow}`).font = { bold: true };
                    sheet.getCell(`E${currentRow}`).value = value2 || '-';
                }
                currentRow++;
            };

            const formatDate = (d) => d ? new Date(d).toLocaleDateString('es-CL') : '-';

            addRow('Folio / ID', ficha.id_fichaingresoservicio, 'Fecha Creación', formatDate(ficha.fecha_fichacomercial));
            addRow('Tipo Monitoreo', ficha.tipo_monitoreo, 'Tipo de Agua', ficha.nombre_tipoagua);
            addRow('Cliente', ficha.nombre_empresa, 'Empresa Mandante', ficha.nombre_empresaservicio);
            addRow('Fuente Emisora', ficha.nombre_centro, 'Ubicación', ficha.ubicacion);
            addRow('Comuna', ficha.municipio, 'Región', ficha.estado);
            addRow('Código Centro', ficha.codigo_centro, 'Normas/Instrumento', ficha.instrumento_ambiental);
            addRow('Responsable', ficha.responsablemuestreo, 'Cargo', ficha.nombre_cargo);

            currentRow += 2;

            // --- SECCIÓN 2: HISTORIAL DE OBSERVACIONES ---
            sheet.getCell(`A${currentRow}`).value = 'HISTORIAL DE OBSERVACIONES';
            sheet.getCell(`A${currentRow}`).font = titleStyle;
            currentRow++;

            const obsHeaders = ['Fecha y Hora', 'Área', 'Usuario', 'Observación'];
            sheet.getRow(currentRow).values = obsHeaders;
            obsHeaders.forEach((_, i) => {
                sheet.getCell(currentRow, i + 1).style = headerStyle;
            });
            currentRow++;

            if (historial && historial.length > 0) {
                [...historial].reverse().forEach(h => {
                    let areaStr = 'Área';
                    if (h.accion === 'CREACION_FICHA') areaStr = 'Comercial';
                    if (h.accion === 'APROBACION_TECNICA' || h.accion === 'RECHAZO_TECNICA') areaStr = 'Técnica';
                    if (h.accion === 'APROBACION_COORDINACION' || h.accion === 'RECHAZO_COORDINACION') areaStr = 'Coordinación';
                    if (h.accion === 'ASIGNACION_MUESTREO' || h.accion === 'CANCELACION_MUESTREO') areaStr = 'Coord. Muestreo';

                    sheet.getRow(currentRow).values = [
                        h.fecha ? new Date(h.fecha).toLocaleString('es-CL') : '-',
                        areaStr,
                        h.nombre_real || h.nombre_usuario || 'Sistema',
                        h.observacion || '-'
                    ];
                    currentRow++;
                });
            } else {
                sheet.getRow(currentRow).values = ['-', '-', '-', 'Sin observaciones'];
                currentRow++;
            }

            currentRow += 2;

            // --- SECCIÓN 3: ANÁLISIS ---
            sheet.getCell(`A${currentRow}`).value = 'DETALLE DE ANÁLISIS';
            sheet.getCell(`A${currentRow}`).font = titleStyle;
            currentRow++;

            const analHeaders = ['Análisis', 'Tipo Muestra', 'Límite Min', 'Límite Max', 'Error', 'Tipo Entrega', 'Lab. Derivado', 'Lab. Secundario'];
            sheet.getRow(currentRow).values = analHeaders;
            analHeaders.forEach((_, i) => {
                sheet.getCell(currentRow, i + 1).style = headerStyle;
            });
            currentRow++;

            if (ficha.detalles && ficha.detalles.length > 0) {
                ficha.detalles.forEach(d => {
                    sheet.getRow(currentRow).values = [
                        d.nombre_tecnica || d.nombre_referenciaanalisis || '-',
                        d.tipo_analisis || 'Terreno',
                        d.limitemax_d || '-',
                        d.limitemax_h || '-',
                        d.llevaerror === 'S' ? 'Sí' : 'No',
                        d.nombre_tipoentrega || '-',
                        d.nombre_laboratorioensayo || '-',
                        d.nombre_laboratorioensayo_2 || '-'
                    ];
                    currentRow++;
                });
            }

            currentRow += 2;

            // --- SECCIÓN 4: AGENDA ---
            sheet.getCell(`A${currentRow}`).value = 'ASIGNACIÓN DE FECHAS Y MUESTREADORES';
            sheet.getCell(`A${currentRow}`).font = titleStyle;
            currentRow++;

            const agendaHeaders = ['Correlativo', 'Fecha Muestreo', 'Instalación', 'Retiro', 'Estado'];
            sheet.getRow(currentRow).values = agendaHeaders;
            agendaHeaders.forEach((_, i) => {
                sheet.getCell(currentRow, i + 1).style = headerStyle;
            });
            currentRow++;

            if (agendaRes.recordset && agendaRes.recordset.length > 0) {
                agendaRes.recordset.forEach(a => {
                    sheet.getRow(currentRow).values = [
                        a.frecuencia_correlativo || '-',
                        a.fecha_muestreo ? new Date(a.fecha_muestreo).toLocaleDateString('es-CL', { timeZone: 'UTC' }) : 'Sin fecha',
                        a.instalacion || '-',
                        a.retiro || '-',
                        a.nombre_estadomuestreo || '-'
                    ];
                    currentRow++;
                });
            }

            // Ajustar anchos de columna
            sheet.columns.forEach(column => {
                column.width = 20;
            });

            return await workbook.xlsx.writeBuffer();
        } catch (error) {
            logger.error('Error generating Ficha Excel:', error);
            throw error;
        }
    }
    async getMuestreosEjecutados(user) {
        const pool = await getConnection();
        const request = pool.request();

        // Si el usuario tiene rol GEM MAM y tiene empresas asignadas, filtrar solo esas empresas.
        let empresaFilter = '';
        if (user && user.id) {
            const isGem = await gemUsuariosService.isGemUser(user.id);
            if (isGem) {
                const { restringido, ids } = await gemUsuariosService.getEmpresasVisibles(user.id);
                if (restringido) {
                    // Lista vacía con restricción = no ve ninguna empresa (no debe caer en «ve todo»).
                    empresaFilter = ids.length ? `AND f.id_empresa IN (${ids.join(',')})` : 'AND 1 = 0';
                }
            }
        }

        const query = `
            SELECT
                a.id_agendamam,
                a.caso_adlab,
                ${SQL_VERSION_OI} AS oi_version,
                a.frecuencia_correlativo,
                a.fecha_muestreo,
                a.ma_muestreo_fechat as fecha_retiro,
                -- fecha_completado nunca se está guardando desde la app (confirmado: 0 de 3
                -- muestreos reales ejecutados la tienen) — se usa como respaldo la hora real
                -- de término de trabajo, que sí se registra siempre.
                COALESCE(a.fecha_completado, a.retiro_hora_fin_trabajo, a.instalacion_hora_fin_trabajo) as fecha_completado,
                a.id_estadomuestreo,
                e.nombre_estadomuestreo as estado_muestreo,
                f.id_fichaingresoservicio,
                f.fichaingresoservicio as correlativo_ficha,
                f.fecha_fichacomercial,
                f.id_empresa,
                c.nombre_empresa as cliente,
                f.id_empresaservicio,
                cs.nombre_empresa as empresa_servicio,
                f.id_centro,
                ce.nombre_centro as centro,
                f.id_subarea,
                s.nombre_subarea,
                f.id_objetivomuestreo_ma,
                o.nombre_objetivomuestreo_ma as objetivo,
                m.nombre_muestreador as muestreador,
                m2.nombre_muestreador as muestreador_retiro,
                (SELECT TOP 1 gf.id_grupo FROM App_Ma_GrupoMuestreo_Ficha gf WHERE gf.id_fichaingresoservicio = f.id_fichaingresoservicio) AS id_grupo,
                LTRIM(RTRIM(f.ma_punto_muestreo)) AS punto_muestreo,
                a.ma_muestreo_fechai, a.ma_muestreo_horai,
                a.nombre_observadorterreno, a.nombre_observadorterreno_retiro,
                f.estado_ficha,
                a.realizado_por_gem,
                a.fecha_realizado_gem
            FROM App_Ma_Agenda_MUESTREOS a
            JOIN App_Ma_FichaIngresoServicio_ENC f ON a.id_fichaingresoservicio = f.id_fichaingresoservicio
            LEFT JOIN mae_estadomuestreo e ON a.id_estadomuestreo = e.id_estadomuestreo
            LEFT JOIN mae_empresa c ON f.id_empresa = c.id_empresa
            LEFT JOIN mae_empresa cs ON f.id_empresaservicio = cs.id_empresa
            LEFT JOIN mae_centro ce ON f.id_centro = ce.id_centro
            LEFT JOIN mae_subarea s ON f.id_subarea = s.id_subarea
            LEFT JOIN mae_objetivomuestreo_ma o ON f.id_objetivomuestreo_ma = o.id_objetivomuestreo_ma
            LEFT JOIN mae_muestreador m ON a.id_muestreador = m.id_muestreador
            LEFT JOIN mae_muestreador m2 ON a.id_muestreador2 = m2.id_muestreador
            WHERE a.id_estadomuestreo = 3
            ${empresaFilter}
            ORDER BY a.caso_adlab DESC, a.fecha_muestreo DESC, f.id_fichaingresoservicio DESC
        `;

        try {
            const result = await request.query(query);
            const filas = result.recordset || [];
            await this._anexarAvanceDeVisitas(pool, filas);
            return filas;
        } catch (error) {
            logger.error('Error fetching muestreos ejecutados:', error);
            throw error;
        }
    }

    // Hasta `max` fotos de mediciones (<frecuencia>_med_*.jpg) de un punto, más cuántas hay en total. Solo lee el nombre de los archivos.
    _fotosMedicionDe(frecuencia, max = 4) {
        try {
            const carpeta = path.join(process.env.RUTA_FOTOS || 'C:\Users\vremolcoy\Documents\FOTOS APP', String(frecuencia || '').trim());
            if (!fs.existsSync(carpeta)) return { total: 0, muestra: [] };
            const fotos = fs.readdirSync(carpeta).filter((f) => f.toLowerCase().includes('_med_') && /.(jpe?g|png)$/i.test(f));
            return { total: fotos.length, muestra: fotos.slice(0, max).map((f) => `/fotos/${String(frecuencia).trim()}/${f}`) };
        } catch { return { total: 0, muestra: [] }; }
    }

    // A cada fila de un punto ejecutado que pertenece a una visita (grupo + N° de servicio) le agrega cuántos puntos tiene
    // la visita (sin contar los cancelados) y cuáles siguen sin ejecutar: visita_total y visita_pendientes.
    async _anexarAvanceDeVisitas(pool, filas) {
        const grupos = Array.from(new Set(filas.map((r) => Number(r.id_grupo)).filter(Boolean)));
        if (grupos.length === 0) return;
        const hermanas = (await pool.request().query(`
            SELECT gf.id_grupo, a.id_agendamam, a.frecuencia_correlativo, a.id_estadomuestreo, a.estado_caso,
                   LTRIM(RTRIM(e.ma_punto_muestreo)) AS punto
            FROM App_Ma_GrupoMuestreo_Ficha gf
            JOIN App_Ma_Agenda_MUESTREOS a ON a.id_fichaingresoservicio = gf.id_fichaingresoservicio
            JOIN App_Ma_FichaIngresoServicio_ENC e ON e.id_fichaingresoservicio = a.id_fichaingresoservicio
            WHERE gf.id_grupo IN (${grupos.join(',')})`)).recordset;
        const porVisita = new Map();
        for (const h of hermanas) {
            if (String(h.estado_caso || '').toUpperCase() === 'CANCELADO') continue;
            const numero = this._numeroDeServicio(h.frecuencia_correlativo);
            if (numero === null) continue;
            const clave = `${h.id_grupo}-${numero}`;
            if (!porVisita.has(clave)) porVisita.set(clave, []);
            porVisita.get(clave).push(h);
        }
        for (const r of filas) {
            const numero = this._numeroDeServicio(r.frecuencia_correlativo);
            const puntos = r.id_grupo != null && numero !== null ? porVisita.get(`${r.id_grupo}-${numero}`) : null;
            if (!puntos) continue;
            r.visita_total = puntos.length;
            r.fotos_medicion = this._fotosMedicionDe(r.frecuencia_correlativo);
            r.visita_pendientes = puntos
                .filter((p) => Number(p.id_estadomuestreo) !== 3)
                .map((p) => ({ id_agendamam: p.id_agendamam, punto: p.punto || null }));
        }
    }

    async updateRealizadoGem(idAgendamam, userData, isRealizado) {
        const pool = await getConnection();
        const request = pool.request();
        
        request.input('idAgendamam', sql.Numeric, idAgendamam);
        
        let query;
        if (isRealizado) {
            const userName = userData.name || userData.username || userData.nombre_real || userData.nombre_usuario || 'Usuario Desconocido';
            request.input('userName', sql.VarChar, userName);
            query = `
                UPDATE App_Ma_Agenda_MUESTREOS
                SET realizado_por_gem = @userName,
                    fecha_realizado_gem = GETDATE()
                WHERE id_agendamam = @idAgendamam
            `;
        } else {
            query = `
                UPDATE App_Ma_Agenda_MUESTREOS
                SET realizado_por_gem = NULL,
                    fecha_realizado_gem = NULL
                WHERE id_agendamam = @idAgendamam
            `;
        }

        try {
            await request.query(query);
            return { success: true };
        } catch (error) {
            logger.error('Error updating realizado_por_gem:', error);
            throw error;
        }
    }

    /**
     * Deshace «Realizado por GEM» de un muestreo (lo marcado por error). Lo hace la Jefatura Técnica, con un motivo, y queda en el historial de la ficha.
     * El OI no se toca: se corrige aparte en el informe de laboratorio.
     */
    async revertirRealizadoGem(idAgendamam, motivo, user) {
        const texto = String(motivo ?? '').trim();
        if (texto.length < 3 || texto.length > 300) throw this._errorDatos('Escriba el motivo (entre 3 y 300 caracteres).');
        const pool = await getConnection();
        const tx = new sql.Transaction(pool);
        await tx.begin();
        let previo;
        try {
            previo = (await new sql.Request(tx).input('id', sql.Numeric(10, 0), Number(idAgendamam)).query(`
                SELECT a.id_fichaingresoservicio AS ficha, a.realizado_por_gem AS por, CONVERT(VARCHAR(16), a.fecha_realizado_gem, 120) AS cuando
                FROM App_Ma_Agenda_MUESTREOS a WITH (UPDLOCK, ROWLOCK) WHERE a.id_agendamam = @id`)).recordset[0];
            if (!previo) throw this._errorDatos('No se encontró el muestreo.', 404);
            if (!String(previo.por || '').trim()) throw this._errorDatos('Este muestreo no está marcado como realizado.', 409);
            await new sql.Request(tx).input('id', sql.Numeric(10, 0), Number(idAgendamam))
                .query('UPDATE App_Ma_Agenda_MUESTREOS SET realizado_por_gem = NULL, fecha_realizado_gem = NULL WHERE id_agendamam = @id');
            await this.logHistorial(tx, {
                idFicha: previo.ficha, idUsuario: user?.id || 0, accion: 'GEM_REVERTIR_REALIZADO', estadoAnterior: 'Realizado por GEM', estadoNuevo: 'Pendiente',
                observacion: `Se revirtió «Realizado por GEM» (lo había marcado ${previo.por} el ${previo.cuando}). Motivo: ${texto}`,
            });
            await tx.commit();
        } catch (e) {
            try { await tx.rollback(); } catch { /* ya revertida */ }
            throw e;
        }
        auditService.log({
            usuario_id: user?.id || 0, area_key: 'medio_ambiente', modulo_nombre: 'Muestreos completados', evento_tipo: 'GEM_REVERTIR_REALIZADO',
            entidad_nombre: 'App_Ma_Agenda_MUESTREOS', entidad_id: idAgendamam,
            descripcion_humana: `${user?.nombre_usuario || user?.usuario || 'Un usuario'} revirtió «Realizado por GEM» del muestreo ${idAgendamam}. Motivo: ${texto}`,
            datos_anteriores: { realizado_por_gem: previo.por, fecha_realizado_gem: previo.cuando }, datos_nuevos: { realizado_por_gem: null }, severidad: 2,
        });
        return { success: true };
    }

    // Programa (objetivo de muestreo) de una ficha: de él depende el valor por defecto del reparto del OI (ver utils/modoOi.js).
    async _programaDeFicha(pool, idFicha) {
        const r = await pool.request().input('f', sql.Numeric, idFicha).query(`
            SELECT LTRIM(RTRIM(o.nombre_objetivomuestreo_ma)) AS programa
            FROM App_Ma_FichaIngresoServicio_ENC f
            LEFT JOIN mae_objetivomuestreo_ma o ON o.id_objetivomuestreo_ma = f.id_objetivomuestreo_ma
            WHERE f.id_fichaingresoservicio = @f`);
        return r.recordset[0]?.programa || null;
    }

    // Lo que la pantalla necesita para preguntar a qué puntos va el OI: el valor por defecto del programa y los otros puntos de la visita.
    async getOpcionesOi(idAgendamam) {
        const pool = await getConnection();
        const { propio, hermanos } = await this._agendasHermanas(pool, idAgendamam);
        if (!propio) throw this._errorDatos('El muestreo no existe', 404);
        const programa = await this._programaDeFicha(pool, propio.id_fichaingresoservicio);
        let oiDe = new Map();
        if (hermanos.length > 0) {
            const filas = (await pool.request().query(`SELECT id_agendamam, caso_adlab FROM App_Ma_Agenda_MUESTREOS WHERE id_agendamam IN (${hermanos.map((h) => Number(h.id_agendamam)).join(',')})`)).recordset;
            oiDe = new Map(filas.map((f) => [Number(f.id_agendamam), String(f.caso_adlab || '').trim() || null]));
        }
        return {
            programa,
            modoPorDefecto: modoOiDePrograma(programa),
            puntos: hermanos.map((h) => ({
                id_agenda: Number(h.id_agendamam),
                id_ficha: Number(h.id_fichaingresoservicio),
                punto: h.punto || null,
                retiro_completado: h.retiro_completado === 'S',
                caso_adlab: oiDe.get(Number(h.id_agendamam)) || null,
            })),
        };
    }

    // `opciones.alcance`: 'punto' (solo este), 'visita' (todos los puntos) o 'puntos' (los de `opciones.idsAgenda`). Sin él, el valor por defecto del
    // programa: un OI por punto, salvo Certificación ASC (un OI para toda la visita, ver utils/modoOi.js).
    async updateCasoAdlab(idAgendamam, casoAdlab, opciones = {}) {
        const pool = await getConnection();
        const request = pool.request();

        // Validate length (column is VARCHAR(10))
        if (!casoAdlab || casoAdlab.trim().length === 0) {
            throw new Error('El código de caso no puede estar vacío.');
        }
        if (casoAdlab.trim().length > 10) {
            throw new Error('El código de caso no puede superar los 10 caracteres.');
        }

        const idCasoStr = casoAdlab.replace(/\D/g, '');
        const idCaso = idCasoStr ? parseInt(idCasoStr, 10) : null;
        const oi = casoAdlab.trim();

        // El OI se aplica a este punto, a toda la visita o solo a los puntos elegidos (el mismo muestreo: mismo N° de servicio, el 2.º segmento de
        // frecuencia_correlativo, de los otros puntos del grupo). Una ficha sin grupo va sola, como siempre.
        const { propio, hermanos } = await this._agendasHermanas(pool, idAgendamam);
        if (!propio) throw new Error('No se encontró el muestreo.');
        const programa = await this._programaDeFicha(pool, propio.id_fichaingresoservicio);
        const reparto = repartirOi({
            propio: propio.id_agendamam, hermanos, alcance: opciones.alcance, idsElegidos: opciones.idsAgenda,
            modoPorDefecto: modoOiDePrograma(programa),
        });
        const idsConjunto = reparto.ids;

        // Validar que el caso_adlab no esté ya asignado a un muestreo ajeno a este conjunto
        const dupCheck = await pool.request()
            .input('casoAdlab', sql.VarChar(10), oi)
            .query(`
                SELECT TOP 1 id_agendamam
                FROM App_Ma_Agenda_MUESTREOS
                WHERE caso_adlab = @casoAdlab
                  AND id_agendamam NOT IN (${idsConjunto.join(',')})
            `);
        if (dupCheck.recordset.length > 0) {
            throw new Error(`El código de caso "${oi}" ya está asignado a otro muestreo.`);
        }

        const transaction = new sql.Transaction(pool);
        try {
            await transaction.begin();
            const asignar = async (ids) => {
                const rq = new sql.Request(transaction);
                rq.input('casoAdlab', sql.VarChar(10), oi);
                rq.input('idCaso', sql.Numeric, idCaso);
                return rq.query(`
                    UPDATE App_Ma_Agenda_MUESTREOS
                    SET caso_adlab  = @casoAdlab,
                        id_caso     = @idCaso,
                        estado_caso = 'PROCESO'
                    WHERE id_agendamam IN (${ids.join(',')})
                      AND retiro_completado = 'S'
                `);
            };

            const propia = await asignar([Number(propio.id_agendamam)]);
            if (propia.rowsAffected[0] === 0) {
                throw new Error('No se encontró el muestreo o no cumple la condición retiro_completado = S.');
            }
            // Los demás puntos elegidos reciben el mismo OI si ya tienen el retiro completado; los que aún no, quedan pendientes.
            const listos = reparto.ids.filter((id) => id !== Number(propio.id_agendamam));
            const pendientes = reparto.pendientes;
            if (listos.length > 0) await asignar(listos);

            await transaction.commit();

            let puntosPendientes = [];
            if (pendientes.length > 0) {
                const fichas = [...new Set(pendientes.map((h) => Number(h.id_fichaingresoservicio)))];
                const nombres = (await pool.request().query(
                    `SELECT id_fichaingresoservicio AS id, ma_punto_muestreo AS punto FROM App_Ma_FichaIngresoServicio_ENC WHERE id_fichaingresoservicio IN (${fichas.join(',')})`
                )).recordset;
                puntosPendientes = pendientes.map((h) => ({
                    id_agendamam: Number(h.id_agendamam),
                    id_ficha: Number(h.id_fichaingresoservicio),
                    punto: nombres.find((n) => Number(n.id) === Number(h.id_fichaingresoservicio))?.punto || null,
                }));
            }
            logger.info(`[updateCasoAdlab] id_agendamam=${idAgendamam} caso_adlab="${oi}" alcance=${reparto.alcance} → PROCESO (+${listos.length} del grupo, ${pendientes.length} pendientes)`);
            return { success: true, aplicados: 1 + listos.length, alcance: reparto.alcance, pendientes: puntosPendientes };
        } catch (error) {
            try { await transaction.rollback(); } catch (e) { /* ya revertida */ }
            logger.error('Error updating caso_adlab:', error);
            throw error;
        }
    }

    async getExecutionDetail(id, correlativo) {
        try {
            const pool = await getConnection();

            const ejecutarQueryPrincipal = async (frec) => {
                return await pool.request()
                    .input('id', sql.Int, id)
                    .input('frecuencia', sql.VarChar, frec)
                    .query(`
                        SELECT TOP 1
                            a.id_agendamam, a.frecuencia_correlativo, a.caso_adlab,
                            e.nombre_empresa, c.nombre_centro, f.tipo_fichaingresoservicio,
                            CONVERT(VARCHAR(10), a.fecha_muestreo, 103) AS fecha_muestreo,
                            o.nombre_objetivomuestreo_ma, f.instrumento_ambiental, s.nombre_subarea,
                            f.observaciones_coordinador, f.referencia_googlemaps, f.id_fichaingresoservicio,
                            m.nombre_muestreador AS muestreador_inicio, m2.nombre_muestreador AS muestreador_retiro,
                            a.ma_muestreo_horai, CONVERT(VARCHAR(10), a.ma_muestreo_fechai, 23) AS ma_muestreo_fechai, a.ma_temperaturai, a.ma_phi, a.totalizador_inicio,
                            a.ma_muestreo_horat, CONVERT(VARCHAR(10), a.ma_muestreo_fechat, 23) AS ma_muestreo_fechat, a.ma_temperaturat, a.ma_pht, a.totalizador_final,
                            a.ma_hora_compuesta, CONVERT(VARCHAR(10), a.ma_fecha_compuesta, 23) AS ma_fecha_compuesta, a.ma_temperatura_compuesta, a.ma_ph_compuesta,
                            a.vdd, a.id_archivo_terreno, f.medicion_caudal, dh.nombre_dispositivohidraulico,
                            a.instalacion_completado, a.retiro_completado,
                            a.condicionmedicion_flujolaminar, a.condicionmedicion_velocidaduniforme, a.condicionmedicion_observacion,
                            a.nombre_observadorterreno, a.cargo_observadorterreno,
                            a.nombre_observadorterreno_retiro, a.cargo_observadorterreno_retiro,
                            a.observaciones_muestreador, a.observaciones_muestreador2,
                            ct.nombre_contacto, ct.email_contacto,
                            a.temperatura_corregidai, a.temperatura_corregidat, a.temperatura_corregidacompuesta, a.temperatura_fc,
                            a.id_supervisor, a.id_supervisor_retiro,
                            LTRIM(RTRIM(f.ma_punto_muestreo)) AS punto_muestreo,
                            f.ma_coordenadas, -- Add UTM coordinates as fallback
                            CONVERT(VARCHAR(10), a.fechaderivado, 103) AS fechaderivado, a.horaderivado,
                            l.nombre_laboratorioensayo AS laboratorio_derivacion_nombre,
                            a.realizado_por_gem,
                            a.fecha_realizado_gem
                        FROM App_Ma_FichaIngresoServicio_ENC f
                        INNER JOIN mae_empresa e ON f.id_empresa = e.id_empresa
                        INNER JOIN App_Ma_Agenda_MUESTREOS a ON f.id_fichaingresoservicio = a.id_fichaingresoservicio
                        INNER JOIN mae_muestreador m ON a.id_muestreador = m.id_muestreador
                        LEFT JOIN mae_muestreador m2 ON a.id_muestreador2 = m2.id_muestreador
                        INNER JOIN mae_centro c ON f.id_centro = c.id_centro
                        LEFT JOIN mae_objetivomuestreo_ma o ON f.id_objetivomuestreo_ma = o.id_objetivomuestreo_ma
                        LEFT JOIN mae_subarea s ON f.id_subarea = s.id_subarea
                        LEFT JOIN mae_dispositivohidraulico dh ON f.id_dispositivohidraulico = dh.id_dispositivohidraulico
                        LEFT JOIN mae_contacto ct ON f.id_contacto = ct.id_contacto
                        LEFT JOIN App_Ma_Resultados r 
                            ON a.frecuencia_correlativo = r.frecuencia_correlativo
                            AND r.tipo_analisis = 'Laboratorio'
                        LEFT JOIN mae_laboratorioensayo l 
                            ON r.id_laboratorioensayo = l.id_laboratorioensayo
                        WHERE f.id_fichaingresoservicio = @id AND a.frecuencia_correlativo = @frecuencia
                    `);
            };

            const frecuenciaOriginal = correlativo.trim();
            let agendaResult = await ejecutarQueryPrincipal(frecuenciaOriginal);

            // Fallback strategy: Pendiente -> Ejecutado
            if (agendaResult.recordset.length === 0 && frecuenciaOriginal.includes("Pendiente")) {
                const frecuenciaEjecutado = frecuenciaOriginal.replace("Pendiente", "Ejecutado");
                logger.debug(`Reintentando getExecutionDetail con frecuencia Ejecutado: ${frecuenciaEjecutado}`);
                agendaResult = await ejecutarQueryPrincipal(frecuenciaEjecutado);
            }

            if (agendaResult.recordset.length === 0) {
                throw new Error('No se encontró la ficha con la frecuencia proporcionada');
            }

            const f = agendaResult.recordset[0];
            const frecuenciaReal = f.frecuencia_correlativo;

            // Coordinate extraction from Google Maps Link
            let lat = null;
            let lng = null;
            if (f.referencia_googlemaps) {
                // Try to extract from query parameters (e.g., query=-33.44,-70.66)
                const queryMatch = f.referencia_googlemaps.match(/query=(-?\d+\.\d+),(-?\d+\.\d+)/);
                if (queryMatch) {
                    lat = queryMatch[1];
                    lng = queryMatch[2];
                } else {
                    // Try to extract from path (e.g., /@ -33.44,-70.66,15z)
                    const pathMatch = f.referencia_googlemaps.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
                    if (pathMatch) {
                        lat = pathMatch[1];
                        lng = pathMatch[2];
                    }
                }
            }

            // Structured response matching what FichaDetailView expects
            const fichaData = {
                ...f,
                latitud: lat,
                longitud: lng
            };

            // Fetch Laboratories Principal/Suplente from DET
            const labResult = await pool.request()
                .input('id', sql.Int, id)
                .query(`
                    SELECT TOP 1
                        l1.nombre_laboratorioensayo AS lab_principal,
                        l2.nombre_laboratorioensayo AS lab_suplente
                    FROM App_Ma_FichaIngresoServicio_DET det
                    LEFT JOIN mae_laboratorioensayo l1 ON det.id_laboratorioensayo = l1.id_laboratorioensayo
                    LEFT JOIN mae_laboratorioensayo l2 ON det.id_laboratorioensayo_2 = l2.id_laboratorioensayo
                    WHERE det.id_fichaingresoservicio = @id AND det.tipo_analisis = 'Laboratorio'
                    ORDER BY CASE WHEN det.id_laboratorioensayo_2 > 0 THEN 0 ELSE 1 END
                `);

            const laboratorios = labResult.recordset[0] || { lab_principal: null, lab_suplente: null };

            // Fetch Analysis results with sub-query for Suplente
            const analisisResult = await pool.request()
                .input('id', sql.Int, id)
                .input('frecuencia', sql.VarChar, frecuenciaReal)
                .query(`
                    SELECT 
                        t.nombre_tecnica AS parametro, 
                        r.uf_individual, r.limitemax_d, r.limitemax_h, r.id_tecnica, LTRIM(RTRIM(ISNULL(r.cumplimiento, ''))) AS cumplimiento,
                        CASE 
                            WHEN r.tipo_analisis = 'Laboratorio' THEN 'Lab'
                            ELSE ISNULL(r.estado, '')
                        END AS valor,
                        r.tipo_analisis,
                        r.observacion,
                        r.id_laboratorioensayo,
                        l.nombre_laboratorioensayo,
                        COALESCE(detSuplente.id_laboratorioensayo_2, 0) AS id_laboratorioensayo_2,
                        l2.nombre_laboratorioensayo AS nombre_laboratorioensayo_2
                    FROM App_Ma_Resultados r
                    INNER JOIN mae_tecnica t ON r.id_tecnica = t.id_tecnica
                    LEFT JOIN mae_laboratorioensayo l ON r.id_laboratorioensayo = l.id_laboratorioensayo
                    OUTER APPLY (
                        SELECT TOP 1 det2.id_laboratorioensayo_2
                        FROM App_Ma_FichaIngresoServicio_DET det2
                        WHERE det2.id_fichaingresoservicio = r.id_fichaingresoservicio
                          AND det2.id_laboratorioensayo_2 IS NOT NULL
                          AND det2.id_laboratorioensayo_2 > 0
                    ) detSuplente
                    LEFT JOIN mae_laboratorioensayo l2 ON detSuplente.id_laboratorioensayo_2 = l2.id_laboratorioensayo
                    WHERE r.id_fichaingresoservicio = @id AND r.frecuencia_correlativo = @frecuencia
                    ORDER BY t.nombre_tecnica
                `);

            // Fetch Equipment
            // Solo los equipos realmente usados en el servicio (seleccionado = 'S'); los asignados
            // pero no usados no se muestran.
            const equiposResult = await pool.request()
                .input('id', sql.Int, id)
                .input('frecuencia', sql.VarChar, frecuenciaReal)
                .query(`
                    SELECT
                        eq.nombre, eq.codigo, e.usado_instalacion, e.usado_retiro,
                        e.id_equipo, LTRIM(RTRIM(ISNULL(eq.que_mide, ''))) AS que_mide, LTRIM(RTRIM(ISNULL(eq.tipoequipo, ''))) AS tipoequipo
                    FROM App_Ma_Equipos_MUESTREOS e
                    INNER JOIN mae_equipo eq ON (e.codigo_equipo IS NOT NULL AND eq.codigo = e.codigo_equipo)
                                            OR (e.codigo_equipo IS NULL AND eq.id_equipo = e.id_equipo)
                    WHERE e.id_fichaingresoservicio = @id
                      AND e.frecuencia_correlativo = @frecuencia
                      AND e.seleccionado = 'S'
                      AND ISNULL(e.estado, 'ACTIVO') = 'ACTIVO'
                `);

            // Filesystem Media Logic
            const media = { ma_fotografia: '' };
            const rootFotosPath = process.env.RUTA_FOTOS || 'C:\\Users\\vremolcoy\\Documents\\FOTOS APP';
            const correlativoFolder = path.join(rootFotosPath, frecuenciaReal.trim());
            const signaturesRaw = [];

            if (fs.existsSync(correlativoFolder)) {
                try {
                    const files = fs.readdirSync(correlativoFolder);
                    const fsPhotos = [];
                    const fsMediciones = [];
                    const fsDocs = [];

                    files.forEach(file => {
                        const publicUrl = `/fotos/${frecuenciaReal.trim()}/${file}`;
                        const lowerFile = file.toLowerCase();

                        if (lowerFile.includes('firma') && lowerFile.endsWith('.png')) {
                            signaturesRaw.push({
                                nombre: file,
                                ruta: publicUrl,
                                // En las fichas Puntuales la firma se guarda como "_muestreo": es el mismo proceso único de "instalacion"
                                tipo: lowerFile.includes('instalacion') || lowerFile.endsWith('_muestreo.png') ? 'instalacion' : lowerFile.includes('retiro') ? 'retiro' : 'desconocido',
                                rol: lowerFile.includes('muestreador') ? 'muestreador' : lowerFile.includes('observador') ? 'observador' : lowerFile.includes('supervisor') ? 'supervisor' : 'otro'
                            });
                        } else if (lowerFile.includes('_med_') && /\.(jpg|jpeg|png)$/i.test(file)) {
                            // <frecuencia>_med_<parametro>_<punto>_<fase>.<ext>: el parametro va con guiones en vez de espacios
                            const m = file.match(/_med_([^_]+)_.*_(instalacion|muestreo|retiro)(?:_\d+)?\.[A-Za-z0-9]+$/i);
                            fsMediciones.push({
                                ruta: publicUrl,
                                parametro: m ? m[1].replace(/-/g, ' ') : 'Medición',
                                fase: m ? m[2].toLowerCase().replace('muestreo', 'instalacion') : null,
                            });
                        } else if (lowerFile.includes('foto') && /\.(jpg|jpeg|png)$/i.test(file)) {
                            fsPhotos.push(publicUrl);
                        } else if (lowerFile.endsWith('.pdf')) {
                            if (lowerFile.startsWith('foma_') && !lowerFile.startsWith('foma_visita_') && !lowerFile.startsWith('foma_grupo_')) {
                                fsDocs.push({
                                    nombre: file,
                                    tipo: 'FoMa',
                                    ruta: publicUrl,
                                    label: 'Documento FoMa'
                                });
                            } else if (lowerFile.startsWith('cadenacustodia_') && !lowerFile.startsWith('cadenacustodiavisita_')) {
                                let labName = 'General';
                                const strippedFreq = frecuenciaReal.trim();
                                const prefixRegex = new RegExp(`^cadenacustodia_${strippedFreq}_`, 'i');
                                
                                if (prefixRegex.test(file)) {
                                    labName = file.replace(prefixRegex, '')
                                                  .replace(/\.pdf$/i, '')
                                                  .replace(/_/g, ' ');
                                } else {
                                    // Fallback
                                    const parts = file.split('_');
                                    if (parts.length > 2) {
                                        labName = parts.slice(2).join(' ').replace(/\.pdf$/i, '');
                                    }
                                }

                                fsDocs.push({
                                    nombre: file,
                                    tipo: 'Cadena de Custodia',
                                    ruta: publicUrl,
                                    label: labName.replace(/ planilla$/i, ''),
                                    formato: / planilla$/i.test(labName) ? 'Formato Hidrolab' : 'Formato ADL'
                                });
                            }
                        }
                    });

                    media.ma_fotografia = fsPhotos.join(';');
                    media.fotos_medicion = fsMediciones;
                    media.documentos = fsDocs;
                } catch (fsErr) {
                    logger.warn(`Could not read correlativo folder ${correlativoFolder}: ${fsErr.message}`);
                }
            }

            // Documentos de la visita: en una visita con varios puntos hay UN FoMa y UNA cadena de custodia por laboratorio, guardados en la
            // carpeta de uno de sus puntos (no en la de cada uno). Se buscan en las carpetas de todos los puntos y se muestran desde cualquiera.
            try {
                if (f.id_agendamam) {
                    const { propio, hermanos } = await this._agendasHermanas(pool, f.id_agendamam);
                    if (propio && hermanos.length > 0) {
                        const vistos = new Set((media.documentos || []).map((d) => d.nombre));
                        const docsVisita = [];
                        // En una visita, el FoMa que hay en la carpeta del punto es solo el suyo
                        // El FoMa de cada punto trae en su nombre la ficha y la agenda (FoMa_<ficha>-<n>-<estado>-<agenda>.pdf). Se atribuye por el nombre,
                        // no por la carpeta donde quedó guardado: los FoMa de varios puntos pueden estar en la carpeta de uno solo.
                        const todos = [propio, ...hermanos];
                        const puntoDeFoma = (archivo) => {
                            const m = /^foma_(\d+)-\d+-[a-z]+-(\d+)/i.exec(archivo);
                            if (!m) return null;
                            return todos.find((x) => String(x.id_fichaingresoservicio) === m[1] && String(x.id_agendamam) === m[2]) || null;
                        };
                        const marcarFomaPunto = (doc, pt) => {
                            doc.label = pt === propio ? 'FoMa de este punto' : 'FoMa de ' + (pt.punto || 'otro punto');
                            doc.punto = pt.punto || null;
                            doc.correlativo = String(pt.frecuencia_correlativo || '').trim();
                            doc.id_ficha = Number(pt.id_fichaingresoservicio) || null;
                        };
                        (media.documentos || []).forEach((d) => {
                            if (d.tipo === 'FoMa') marcarFomaPunto(d, puntoDeFoma(d.nombre) || propio);
                        });
                        for (const punto of [propio, ...hermanos]) {
                            const base = String(punto.frecuencia_correlativo || '').trim();
                            const candidatas = [...new Set([base, base.replace('Pendiente', 'Ejecutado'), base.replace('Ejecutado', 'Pendiente')])];
                            for (const carpeta of candidatas) {
                                const dir = path.join(rootFotosPath, carpeta);
                                if (!carpeta || !fs.existsSync(dir)) continue;
                                for (const archivo of fs.readdirSync(dir)) {
                                    const minus = archivo.toLowerCase();
                                    if (!minus.endsWith('.pdf') || vistos.has(archivo)) continue;
                                    const esFomaGrupo = minus.startsWith('foma_grupo_');
                                    const esFomaPunto = minus.startsWith('foma_') && !esFomaGrupo && !minus.startsWith('foma_visita_');
                                    const esFoma = esFomaGrupo || minus.startsWith('foma_visita_');
                                    const esCadena = minus.startsWith('cadenacustodiavisita_');
                                    if (!esFoma && !esCadena && !esFomaPunto) continue;
                                    vistos.add(archivo);
                                    const ruta = '/fotos/' + carpeta + '/' + archivo;
                                    if (esFomaPunto) {
                                        // FoMa propio de otro punto de la visita: se muestra en este detalle con el nombre de su punto
                                        const doc = { nombre: archivo, tipo: 'FoMa', ruta };
                                        marcarFomaPunto(doc, puntoDeFoma(archivo) || punto);
                                        docsVisita.push(doc);
                                        continue;
                                    }
                                    if (esFoma) {
                                        docsVisita.push({ nombre: archivo, tipo: 'FoMa', ruta, label: esFomaGrupo ? 'FoMa de los puntos que comparten OI' : 'FoMa de la visita (todos los puntos)', visita: true });
                                    } else {
                                        const m = /^cadenacustodiavisita_[^_]+_(.+)\.pdf$/i.exec(archivo);
                                        const lab = m ? m[1].replace(/_/g, ' ') : 'General';
                                        docsVisita.push({ nombre: archivo, tipo: 'Cadena de Custodia', ruta, label: lab.replace(/ planilla$/i, ''), formato: / planilla$/i.test(lab) ? 'Formato Hidrolab' : 'Formato ADL', visita: true });
                                    }
                                }
                            }
                        }
                        if (docsVisita.length > 0) media.documentos = (media.documentos || []).concat(docsVisita);
                    }
                }
            } catch (visitaErr) {
                logger.warn('No se pudieron buscar los documentos de la visita: ' + visitaErr.message);
            }

            // Versiones respaldadas antes de una enmienda: van en su propia lista, para que no se confundan con las vigentes
            try {
                const { anotarVersiones } = await import('./documentosAnteriores.js');
                const base = frecuenciaReal.trim();
                media.documentos_anteriores = anotarVersiones(rootFotosPath, media.documentos, [base]);
            } catch (anterioresErr) {
                logger.warn('No se pudieron leer las versiones anteriores de los documentos: ' + anterioresErr.message);
            }

            // ✅ FIX FIRMAS-VACÍAS: firmas antiguas se guardaron sin sufijo "_instalacion"/"_retiro"
            // (quedan con tipo:'desconocido'); sin este fallback nunca aparecen en ninguno de los
            // dos procesos. Mismo criterio aplicado en api-app-mam (getDetalleGeneral).
            // Documentos que el muestreador rellenó antes de la visita (materiales, muestreador automático, verificación de equipos)
            try {
                const { default: documentosPreviosService } = await import('./documentosPrevios.service.js');
                media.previos = await documentosPreviosService.deFicha(id, frecuenciaReal);
            } catch (previosErr) {
                logger.warn('No se pudieron leer los documentos previos a la visita: ' + previosErr.message);
            }

            const signaturesParaProceso = (tipo) => {
                const propias = signaturesRaw.filter(fi => fi.tipo === tipo);
                const rolesCubiertos = new Set(propias.map(fi => fi.rol));
                const legado = signaturesRaw.filter(fi => fi.tipo === 'desconocido' && !rolesCubiertos.has(fi.rol));
                return [...propias, ...legado];
            };

            // Estado de los documentos para quien copia los datos a ADLSOFT: mientras el FoMa no se envía al cliente, el muestreador puede enmendar
            let documentos = null;
            try {
                const [ag, enm] = await Promise.all([
                    pool.request().input('a', sql.Int, f.id_agendamam).query('SELECT foma_enviado FROM App_Ma_Agenda_MUESTREOS WHERE id_agendamam = @a'),
                    pool.request().input('a', sql.Int, f.id_agendamam).query(`
                        SELECT e.numero, e.tipo, e.enviada_en, e.motivo, e.resumen, e.usuario, e.origen, e.fecha, e.cambios
                        FROM dbo.App_Ma_Enmienda e JOIN dbo.App_Ma_Enmienda_Agenda x ON x.id_enmienda = e.id_enmienda
                        WHERE x.id_agendamam = @a ORDER BY e.fecha, e.id_enmienda`).catch(() => ({ recordset: [] })),
                ]);
                const enviado = String(ag.recordset[0]?.foma_enviado || '').trim().toUpperCase() === 'S';
                documentos = {
                    fomaEnviado: enviado,
                    // Hay dato registrado y el FoMa aún no sale: todavía puede cambiar
                    puedeCambiar: !enviado && f.retiro_completado === 'S',
                    // Enmiendas: cambios hechos con el FoMa ya enviado al cliente (numeradas y enviadas de nuevo al cliente)
                    enmiendas: [],
                    // Historial interno: TODO cambio hecho después de subir el muestreo (ediciones antes de enviar el FoMa y enmiendas), con el antes y el ahora
                    historial: [],
                };
                for (const e of enm.recordset) {
                    let cambios = [];
                    try { cambios = e.cambios ? JSON.parse(e.cambios) : []; } catch { /* sin detalle */ }
                    const esEnmienda = String(e.tipo || 'ENMIENDA').toUpperCase() === 'ENMIENDA';
                    const cumplimiento = cambios.filter((c) => c.tipo === 'cumplimiento');
                    const base = { numero: e.numero, motivo: e.motivo, resumen: e.resumen, usuario: e.usuario, origen: e.origen, fecha: e.fecha, enviada_en: e.enviada_en || null };
                    if (esEnmienda) documentos.enmiendas.push({ ...base, cumplimiento });
                    documentos.historial.push({
                        ...base,
                        tipo: esEnmienda ? 'ENMIENDA' : 'EDICION',
                        // Solo lo que cambió en ESTE punto
                        cambios: cambios
                            .filter((c) => c.campo && c.tipo !== 'cumplimiento' && Number(c.id_agendamam) === Number(f.id_agendamam) && !c.automatico)
                            .map((c) => ({ campo: c.campo, antes: c.antes ?? null, despues: c.despues ?? null })),
                        cumplimiento,
                    });
                }
            } catch (docErr) {
                logger.warn('No se pudo leer el estado de los documentos / enmiendas: ' + docErr.message);
            }

            return {
                ficha: f,
                equipos: equiposResult.recordset,
                analisis: analisisResult.recordset,
                laboratorios: laboratorios,
                media,
                documentos,
                procesos: {
                    instalacion: f.instalacion_completado === 'S' || f.ma_muestreo_fechai ? {
                        nombreMuestreador: f.muestreador_inicio || 'S/D',
                        fecha: f.ma_muestreo_fechai,
                        hora: f.ma_muestreo_horai,
                        nombreObservador: f.nombre_observadorterreno || 'S/D',
                        cargoObservador: f.cargo_observadorterreno || 'S/D',
                        observaciones: f.observaciones_muestreador || 'Sin observaciones.',
                        supervisado: f.id_supervisor ? 'S' : 'N',
                        firmas: signaturesParaProceso('instalacion'),
                        condiciones: {
                            flujoLaminar: f.condicionmedicion_flujolaminar,
                            velUniforme: f.condicionmedicion_velocidaduniforme,
                            observaciones: f.condicionmedicion_observacion
                        }
                    } : null,
                    retiro: f.retiro_completado === 'S' || f.ma_muestreo_fechat ? {
                        nombreMuestreador: f.muestreador_retiro || 'S/D',
                        fecha: f.ma_muestreo_fechat,
                        hora: f.ma_muestreo_horat,
                        nombreObservador: f.nombre_observadorterreno_retiro || 'S/D',
                        cargoObservador: f.cargo_observadorterreno_retiro || 'S/D',
                        observaciones: f.observaciones_muestreador2 || 'Sin observaciones.',
                        supervisado: f.id_supervisor_retiro ? 'S' : 'N',
                        derivacion: {
                            laboratorio: f.laboratorio_derivacion_nombre || 'Interno',
                            fecha: f.fechaderivado,
                            hora: f.horaderivado
                        },
                        firmas: signaturesParaProceso('retiro'),
                        condiciones: {
                            flujoLaminar: f.condicionmedicion_flujolaminar,
                            velUniforme: f.condicionmedicion_velocidaduniforme,
                            observaciones: f.condicionmedicion_observacion
                        }
                    } : null
                }
            };
        } catch (error) {
            logger.error('Error in getExecutionDetail refactored:', error);
            throw error;
        }
    }

    // Llamada a ADL SAMPLING (api-app-mam) con la clave de servicio. Así el envío al cliente usa UNA sola lógica: la de la app.
    async _llamarAppMam(ruta, { metodo = 'GET', cuerpo, consulta } = {}) {
        const baseUrl = process.env.APP_MAM_API_URL;
        if (!baseUrl || !process.env.INTERNAL_API_KEY) throw new Error('No está configurada la conexión con ADL SAMPLING (APP_MAM_API_URL / INTERNAL_API_KEY).');
        const url = `${baseUrl}${ruta}${consulta ? `?${new URLSearchParams(consulta)}` : ''}`;
        const r = await fetch(url, {
            method: metodo,
            headers: { 'Content-Type': 'application/json', 'x-internal-key': process.env.INTERNAL_API_KEY },
            body: cuerpo ? JSON.stringify(cuerpo) : undefined,
            signal: AbortSignal.timeout(120000),
        });
        const body = await r.json().catch(() => ({}));
        if (!r.ok) {
            const e = new Error(body.message || `ADL SAMPLING respondió HTTP ${r.status}`);
            e.statusCode = [400, 404, 409].includes(r.status) ? r.status : 502; // 409: la enmienda ya no corresponde (el FoMa ya se envió)
            throw e;
        }
        return body;
    }

    /** Igual que _llamarAppMam pero enviando un archivo (multipart): `campos` son los datos y `archivo` { buffer, nombre, tipo }. */
    async _subirArchivoAppMam(ruta, { campos = {}, archivo }) {
        const baseUrl = process.env.APP_MAM_API_URL;
        if (!baseUrl || !process.env.INTERNAL_API_KEY) throw new Error('No está configurada la conexión con ADL SAMPLING (APP_MAM_API_URL / INTERNAL_API_KEY).');
        const form = new FormData();
        for (const [k, v] of Object.entries(campos)) if (v !== undefined && v !== null) form.append(k, String(v));
        form.append('foto', new Blob([archivo.buffer], { type: archivo.tipo || 'image/jpeg' }), archivo.nombre || 'foto.jpg');
        const r = await fetch(`${baseUrl}${ruta}`, { method: 'POST', headers: { 'x-internal-key': process.env.INTERNAL_API_KEY }, body: form, signal: AbortSignal.timeout(120000) });
        const body = await r.json().catch(() => ({}));
        if (!r.ok) {
            const e = new Error(body.message || `ADL SAMPLING respondió HTTP ${r.status}`);
            e.statusCode = [400, 404, 409].includes(r.status) ? r.status : 502;
            throw e;
        }
        return body;
    }

    // Edición de fotos de un muestreo (solo con el permiso EDITAR_MUESTREO). La lógica vive en ADL SAMPLING; las fotos no van al cliente, así que no hay enmienda.
    _usuarioDe(user) { return (user && (user.nombre || user.name || user.username || user.email)) || 'ADL ONE'; }

    async getFotosEdicion({ idFicha, correlativo }) {
        const idAgenda = await this._idAgendaDe(idFicha, correlativo);
        return this._llamarAppMam('/ficha/interno/fotos-visita', { consulta: { id_agendamam: idAgenda } });
    }

    async agregarFotoEdicion({ idAgendamam, fase, archivo, user }) {
        return this._subirArchivoAppMam('/ficha/interno/foto-agregar', { campos: { id_agendamam: idAgendamam, fase, usuario: this._usuarioDe(user) }, archivo });
    }

    async reemplazarFotoEdicion({ idAgendamam, nombre, archivo, user }) {
        return this._subirArchivoAppMam('/ficha/interno/foto-reemplazar', { campos: { id_agendamam: idAgendamam, nombre, usuario: this._usuarioDe(user) }, archivo });
    }

    async quitarFotoEdicion({ idAgendamam, nombre, user }) {
        return this._llamarAppMam('/ficha/interno/foto-quitar', { metodo: 'POST', cuerpo: { id_agendamam: idAgendamam, nombre, usuario: this._usuarioDe(user) } });
    }

    async moverFotoEdicion({ idAgendamam, nombre, idAgendamamDestino, user }) {
        return this._llamarAppMam('/ficha/interno/foto-mover', { metodo: 'POST', cuerpo: { id_agendamam: idAgendamam, nombre, id_agendamam_destino: idAgendamamDestino, usuario: this._usuarioDe(user) } });
    }

    // Id de agenda (id_agendamam) de un muestreo a partir de su ficha y correlativo.
    async _idAgendaDe(idFicha, correlativo) {
        const pool = await getConnection();
        const r = await pool.request()
            .input('id', sql.Int, idFicha)
            .input('correlativo', sql.VarChar, correlativo)
            .query('SELECT TOP 1 id_agendamam FROM App_Ma_Agenda_MUESTREOS WHERE id_fichaingresoservicio = @id AND frecuencia_correlativo = @correlativo');
        if (!r.recordset.length) { const e = new Error('Muestreo no encontrado.'); e.statusCode = 404; throw e; }
        return Number(r.recordset[0].id_agendamam);
    }

    // Enmiendas: corregir lo que el muestreador ingresó, después de subirlo y antes de enviar el FoMa al cliente. La lógica (reglas, cálculo de la
    // temperatura corregida, numeración «Enmienda - N», FoMa y cadenas) vive en ADL SAMPLING (api-app-mam); ADL ONE solo la llama con la clave de servicio.
    async getEstadoEnmienda({ idFicha, correlativo }) {
        const idAgenda = await this._idAgendaDe(idFicha, correlativo);
        return this._llamarAppMam('/ficha/interno/enmienda-estado', { consulta: { id_agendamam: idAgenda } });
    }

    /** Todo lo que ingresó el muestreador en cada punto de la visita (valores, coordenadas, equipos, termómetro y parámetros de terreno), para corregirlo punto por punto. */
    async getVisitaEdicion({ idFicha, correlativo }) {
        const idAgenda = await this._idAgendaDe(idFicha, correlativo);
        return this._llamarAppMam('/ficha/interno/enmienda-visita', { consulta: { id_agendamam: idAgenda } });
    }

    /** El FoMa de la visita como quedaría si se cancelan esos puntos (PDF en base64), sin cancelar nada. */
    async vistaPreviaFomaCancelacion({ idAgenda, cancelar, motivo, observacion, user }) {
        const usuario = (user && (user.nombre || user.name || user.username || user.email)) || 'ADL';
        return this._llamarAppMam('/ficha/interno/foma-vista-previa', { metodo: 'POST', cuerpo: { id_agendamam: idAgenda, cancelar, motivo, observacion, usuario } });
    }

    async enmendarMuestreo({ idFicha, correlativo, motivo, cambios, tecnicas, coordenadas, user }) {
        const idAgenda = await this._idAgendaDe(idFicha, correlativo);
        const usuario = (user && (user.nombre || user.name || user.username || user.email)) || 'ADL';
        const r = await this._llamarAppMam('/ficha/interno/enmendar', { metodo: 'POST', cuerpo: { id_agendamam: idAgenda, motivo, cambios, tecnicas, coordenadas, usuario } });
        logger.info(`Enmienda ${r.enmienda && r.enmienda.numero} de la agenda ${idAgenda} hecha desde ADL ONE por ${usuario}`);
        return r;
    }

    /** El FoMa real (PDF en base64) como quedaría con la enmienda, sin guardar nada. */
    async borradorEnmienda({ idFicha, correlativo, motivo, cambios, tecnicas, coordenadas, user }) {
        const idAgenda = await this._idAgendaDe(idFicha, correlativo);
        const usuario = (user && (user.nombre || user.name || user.username || user.email)) || 'ADL';
        return this._llamarAppMam('/ficha/interno/enmienda-borrador', { metodo: 'POST', cuerpo: { id_agendamam: idAgenda, motivo, cambios, tecnicas, coordenadas, usuario } });
    }

    /** A quién irá el FoMa de un muestreo: contacto de empresa, contactos confirmados del centro y copia interna. */
    async getDestinatariosFoma({ idFicha, correlativo }) {
        const idAgenda = await this._idAgendaDe(idFicha, correlativo);
        return this._llamarAppMam('/ficha/interno/foma-destinatarios', { consulta: { id_agendamam: idAgenda } });
    }

    /**
     * Envía el FoMa al cliente desde ADL ONE con la MISMA lógica que la app (ADL SAMPLING): un correo con todos los FoMa de la visita,
     * al contacto de empresa y a los contactos confirmados del centro, con copia a la lista interna. Ya no hay destinatarios a mano.
     * La cadena de custodia no se envía por correo.
     */
    async enviarDocumentosManual(data) {
        const { idFicha, correlativo, documento, user, idsPuntos } = data;
        if (!documento || documento.tipo !== 'FoMa') {
            const e = new Error('Solo el FoMa se envía por correo. La cadena de custodia se puede ver y descargar.');
            e.statusCode = 400;
            throw e;
        }
        const idAgenda = await this._idAgendaDe(idFicha, correlativo);
        const usuario = (user && (user.nombre || user.name || user.username || user.email)) || 'ADL ONE';
        const ids = Array.isArray(idsPuntos) ? idsPuntos.map(Number).filter(Boolean) : [];
        const r = await this._llamarAppMam('/ficha/interno/enviar-foma', { metodo: 'POST', cuerpo: { id_agendamam: idAgenda, usuario, ids_puntos: ids.length ? ids : undefined } });
        logger.info(`FoMa de la agenda ${idAgenda} enviado desde ADL ONE por ${user && (user.username || user.email || user.id)} a ${r.enviado_a}`);
        return { success: true, message: 'FoMa enviado al cliente.', enviado_a: r.enviado_a };
    }

    /** Qué FoMa tiene la visita de este muestreo (uno por punto o el de toda la visita) y si ya se enviaron: para elegir cuáles enviar. */
    async getOpcionesEnvioFoma({ idFicha, correlativo }) {
        const idAgenda = await this._idAgendaDe(idFicha, correlativo);
        return this._llamarAppMam('/ficha/interno/opciones-envio-foma', { consulta: { id_agendamam: idAgenda } });
    }

    /** Historial de envíos al cliente y de cambios posteriores a la subida de la visita de este muestreo. */
    async getHistorialEnvios({ idFicha, correlativo }) {
        const idAgenda = await this._idAgendaDe(idFicha, correlativo);
        return this._llamarAppMam('/ficha/interno/historial-envios', { consulta: { id_agendamam: idAgenda } });
    }

    // Cadenas de custodia a pedido (laboratorio y formato): la regla y los PDF son los de ADL SAMPLING.
    async getCadenasOpciones(idAgendamam) {
        return this._llamarAppMam('/ficha/interno/cadena-opciones', { consulta: { id_agendamam: idAgendamam } });
    }

    // Una opción suelta (laboratorio y formato) o, por grupos de análisis, lo elegido para cada grupo y si los que coinciden van juntos o separados.
    async generarCadena({ idAgendamam, idLaboratorio, formato, asignacion, unir }) {
        const cuerpo = asignacion
            ? { id_agendamam: idAgendamam, asignacion, unir: unir !== false }
            : { id_agendamam: idAgendamam, id_laboratorio: idLaboratorio, formato };
        return this._llamarAppMam('/ficha/interno/cadena-generar', { metodo: 'POST', cuerpo });
    }

    /**
     * Pide a api-app-mam que regenere los PDFs de FoMa y/o Cadena de Custodia
     * ya existentes para un muestreo, ahora mostrando "ID CASO" en vez de
     * "Folio" (caso_adlab ya debe estar guardado en BD antes de llamar esto —
     * el template lo lee en vivo). No lanza si un documento falla: cada
     * resultado queda reflejado en el objeto devuelto.
     */
    // Al deshacer una visita o quitarle puntos, los ya ejecutados necesitan sus documentos: se le pide a ADL SAMPLING que los genere (si están firmados),
    // sin que el muestreador tenga que volver a firmar. Un fallo aquí no afecta el cambio ya guardado.
    async _regenerarDocumentosDe(idsFicha) {
        try {
            const ids = (idsFicha || []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
            if (ids.length === 0) return;
            const pool = await getConnection();
            const agendas = (await pool.request().query(`
                SELECT id_agendamam AS id FROM App_Ma_Agenda_MUESTREOS
                WHERE id_fichaingresoservicio IN (${ids.join(',')}) AND retiro_completado = 'S' AND ISNULL(estado_caso, '') NOT LIKE '%CANCELAD%'`)).recordset;
            agendas.forEach((a) => this.avisarVisitaCambiada(a.id));
        } catch (e) {
            logger.warn(`No se pudieron pedir los documentos tras cambiar la visita: ${e.message}`);
        }
    }

    avisarVisitaCambiada(idAgendamam) {
        const baseUrl = process.env.APP_MAM_API_URL;
        if (!baseUrl || !process.env.INTERNAL_API_KEY) return;
        fetch(`${baseUrl}/ficha/interno/regenerar-documentos-visita`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-internal-key': process.env.INTERNAL_API_KEY },
            body: JSON.stringify({ id_agendamam: Number(idAgendamam) }),
            signal: AbortSignal.timeout(30000),
        }).then(async (r) => {
            const body = await r.json().catch(() => ({}));
            if (!r.ok) logger.warn(`Documentos de la visita no regenerados (agenda ${idAgendamam}): ${body.message || 'HTTP ' + r.status}`);
            else if (body.regenerados) logger.info(`Documentos de la visita regenerados tras cancelar la agenda ${idAgendamam}`);
        }).catch((e) => logger.warn(`No se pudo avisar a ADL SAMPLING de la visita (agenda ${idAgendamam}): ${e.message}`));
    }

    async regenerarDocumentos(idAgendamam, { foma, cadena } = {}) {
        const baseUrl = process.env.APP_MAM_API_URL;
        const headers = {
            'Content-Type': 'application/json',
            'x-internal-key': process.env.INTERNAL_API_KEY,
        };
        const resultado = { foma: null, cadena: null };

        // Si el muestreo es parte de una visita con varios puntos, los documentos que cambian con el OI son los DE LA VISITA (un FoMa y una cadena por
        // laboratorio, cada punto con su OI): se regeneran todos juntos. Los del punto individual, que en una visita casi no existen, siguen abajo.
        let visita = null;
        if ((foma || cadena) && await this._esPuntoDeVisita(idAgendamam)) {
            try {
                const response = await fetch(`${baseUrl}/ficha/interno/regenerar-documentos-visita`, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({ id_agendamam: Number(idAgendamam) }),
                    signal: AbortSignal.timeout(60000),
                });
                const body = await response.json().catch(() => ({}));
                if (!response.ok) throw new Error(body.message || `HTTP ${response.status}`);
                visita = { ok: true, regenerados: !!body.regenerados };
            } catch (e) {
                logger.warn('Error regenerando los documentos de la visita:', e.message);
                visita = { ok: false, error: e.message };
            }
        }

        if (foma) {
            try {
                const response = await fetch(`${baseUrl}/ficha/interno/generar-foma`, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({ id_agendamam: idAgendamam }),
                    signal: AbortSignal.timeout(15000),
                });
                if (!response.ok) {
                    const body = await response.json().catch(() => ({}));
                    throw new Error(body.message || `HTTP ${response.status}`);
                }
                resultado.foma = { ok: true };
            } catch (e) {
                logger.warn('Error regenerando FoMa:', e.message);
                resultado.foma = { ok: false, error: e.message };
            }
        }

        if (cadena) {
            try {
                const response = await fetch(`${baseUrl}/ficha/interno/generar-cadena-custodia`, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({ id_agendamam: idAgendamam }),
                    signal: AbortSignal.timeout(15000),
                });
                const body = await response.json().catch(() => ({}));
                if (!response.ok) {
                    throw new Error(body.message || `HTTP ${response.status}`);
                }
                resultado.cadena = { ok: true, regenerados: body.regenerados };
            } catch (e) {
                logger.warn('Error regenerando Cadena de Custodia:', e.message);
                resultado.cadena = { ok: false, error: e.message };
            }
        }

        // Si fallaron los documentos de la visita, se avisa por cada documento pedido (la pantalla muestra el motivo)
        if (visita && !visita.ok) {
            if (foma) resultado.foma = { ok: false, error: `FoMa de la visita: ${visita.error}` };
            if (cadena) resultado.cadena = { ok: false, error: `Cadena de la visita: ${visita.error}` };
        }
        resultado.visita = visita;
        return resultado;
    }

    // FoMa de una visita a pedido: formato 'oi' (uno por punto o por los que comparten OI) o 'visita' (uno solo con todos los puntos)
    async generarFomaVisita(idAgendamam, formato) {
        const baseUrl = process.env.APP_MAM_API_URL;
        if (!baseUrl || !process.env.INTERNAL_API_KEY) throw this._errorDatos('La generación de documentos de ADL SAMPLING no está configurada en este servidor.', 503);
        let response;
        try {
            response = await fetch(`${baseUrl}/ficha/interno/generar-foma-visita`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-internal-key': process.env.INTERNAL_API_KEY },
                body: JSON.stringify({ id_agendamam: Number(idAgendamam), formato: formato === 'visita' ? 'visita' : 'oi' }),
                signal: AbortSignal.timeout(60000),
            });
        } catch (e) {
            logger.warn('No se pudo pedir el FoMa de la visita:', e.message);
            throw this._errorDatos('No se pudo comunicar con ADL SAMPLING para generar el FoMa. Intente nuevamente.', 503);
        }
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw this._errorDatos(body.message || `No se pudo generar el FoMa (HTTP ${response.status}).`, response.status);
        return { archivos: body.archivos || [] };
    }

    // ¿Este muestreo es parte de una visita con otros puntos (mismo grupo y mismo N° de servicio, sin cancelados)?
    async _esPuntoDeVisita(idAgendamam) {
        try {
            const pool = await getConnection();
            const { propio, hermanos } = await this._agendasHermanas(pool, idAgendamam);
            return !!propio && hermanos.length > 0;
        } catch (e) {
            logger.warn('No se pudo saber si el muestreo es parte de una visita:', e.message);
            return false;
        }
    }
}

export default new FichaIngresoService();
