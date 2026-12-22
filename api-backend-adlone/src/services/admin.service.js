import { getConnection } from '../config/database.js';
import sql from 'mssql';
import { excluirSinVencimiento } from '../utils/sinVencimientoSql.js';
import fichaService from './ficha.service.js';
import PDFDocument from 'pdfkit-table';
import fs from 'fs';
import path from 'path';
import logger from '../utils/logger.js';
import ursService from './urs.service.js';
import { cambiosDeMuestreador } from '../utils/actualizacionMuestreador.js';

// mae_muestreador_documento.id_competencia llega con una migración: hasta que
// se ejecute, los documentos se siguen listando (como generales) en vez de
// romper la pantalla. Se comprueba una vez y se cachea solo si ya existe.
let docCompetenciaColumnExists = false;
const hasDocCompetenciaColumn = async (pool) => {
    if (docCompetenciaColumnExists) return true;
    try {
        const r = await pool.request().query("SELECT COL_LENGTH('mae_muestreador_documento', 'id_competencia') AS c");
        docCompetenciaColumnExists = !!r.recordset[0]?.c;
        if (!docCompetenciaColumnExists) logger.warn('Falta mae_muestreador_documento.id_competencia — ejecute migrations/add_competencia_to_muestreador_documento.sql');
    } catch (e) {
        logger.warn('No se pudo verificar mae_muestreador_documento.id_competencia: ' + e.message);
    }
    return docCompetenciaColumnExists;
};

// Igual para las columnas observacion/habilitado de mae_muestreador_competencia
// y su tabla de historial (todo viene en la misma migración).
let competenciaObservacionColumnExists = false;
const hasCompetenciaObservacionColumn = async (pool) => {
    if (competenciaObservacionColumnExists) return true;
    try {
        const r = await pool.request().query(`SELECT COL_LENGTH('mae_muestreador_competencia', 'observacion') AS c,
                                                     COL_LENGTH('mae_muestreador_competencia', 'habilitado') AS hab,
                                                     OBJECT_ID('mae_muestreador_competencia_historial', 'U') AS h`);
        const row = r.recordset[0] || {};
        competenciaObservacionColumnExists = !!row.c && !!row.hab && !!row.h;
        if (!competenciaObservacionColumnExists) logger.warn('Falta mae_muestreador_competencia.observacion — ejecute migrations/add_observacion_to_muestreador_competencia.sql');
    } catch (e) {
        logger.warn('No se pudo verificar mae_muestreador_competencia.observacion: ' + e.message);
    }
    return competenciaObservacionColumnExists;
};

// Las asignaciones deshabilitadas ya no se borran (quedan con habilitado='N'):
// toda consulta que lea "las competencias del muestreador" debe filtrarlas.
// Antes de la migración no existe la columna y todas cuentan como habilitadas.
const filtroCompetenciaHabilitada = async (pool, alias = 'mc') =>
    (await hasCompetenciaObservacionColumn(pool)) ? `AND ${alias}.habilitado = 'S'` : '';

const validarObservacionCompetencia = async (observacion, accion) => {
    const obs = String(observacion || '').trim();
    if (!obs) { const e = new Error(`La observación es obligatoria para ${accion} la competencia`); e.statusCode = 400; throw e; }
    if (!(await hasCompetenciaObservacionColumn(await getConnection()))) {
        const e = new Error('Falta ejecutar la migración add_observacion_to_muestreador_competencia.sql para guardar la observación');
        e.statusCode = 409;
        throw e;
    }
    return obs.substring(0, 1000);
};

// Helper to execute Stored Procedures
const callSP = async (spName, params = {}) => {
    try {
        const pool = await getConnection();
        const request = pool.request();

        // Add inputs
        for (const [key, value] of Object.entries(params)) {
            request.input(key, value);
        }

        const result = await request.execute(spName);
        return result.recordset || result.recordsets[0] || []; // Return first recordset default
    } catch (error) {
        logger.error(`Error executing SP ${spName}:`, error);
        throw error;
    }
};

export const adminService = {
    // --- MUESTREADORES ---

    getMuestreadores: async (nombre, estado) => {
        try {
            const pool = await getConnection();
            const request = pool.request();
            const soloHabilitadas = await filtroCompetenciaHabilitada(pool);

            let query = `
                SELECT
                    id_muestreador,
                    nombre_muestreador,
                    correo_electronico,
                    habilitado,
                    en_entrenamiento,
                    firma_muestreador,
                    (SELECT c.nombre_competencia AS nombre, c.activo AS activo
                     FROM mae_muestreador_competencia mc
                     JOIN mae_competencia c ON c.id_competencia = mc.id_competencia
                     WHERE mc.id_muestreador = mae_muestreador.id_muestreador ${soloHabilitadas}
                     ORDER BY c.orden, c.nombre_competencia
                     FOR JSON PATH) AS competencias_json
                FROM mae_muestreador
                WHERE 1=1
            `;

            // Filtro por nombre (si viene vacío o null, no filtra)
            if (nombre) {
                request.input('Nombre', sql.VarChar(200), `%${nombre}%`);
                query += ' AND nombre_muestreador LIKE @Nombre';
            }

            // Mapear ACTIVOS/INACTIVOS/TODOS al campo habilitado ('S'/'N')
            if (estado === 'ACTIVOS' || estado === 'ACTIVO') {
                query += ` AND habilitado = 'S'`;
            } else if (estado === 'INACTIVOS' || estado === 'INACTIVO') {
                query += ` AND habilitado = 'N'`;
            }
            // Si es 'TODOS' o no viene estado, no filtra por habilitado

            query += ' ORDER BY nombre_muestreador ASC';

            const result = await request.query(query);
            return result.recordset;
        } catch (error) {
            logger.error('Error fetching muestreadores:', error);
            throw error;
        }
    },


    createMuestreador: async (data) => {
        // SP: MAM_Admin_Muestreador_Create @Nombre, @Correo, @Clave, @Firma
        const result = await callSP('MAM_Admin_Muestreador_Create', {
            Nombre: data.nombre,
            Correo: data.correo,
            Clave: data.clave,
            Firma: data.firma
        });
        if (!result || !result[0] || !result[0].id_muestreador) {
            throw new Error('El SP no devolvió un id_muestreador válido');
        }
        // «Agregar muestreador existente» sin competencias: queda En entrenamiento hasta que Calidad las asigne.
        if (data.en_entrenamiento === 'S' || data.en_entrenamiento === 'N') {
            const pool = await getConnection();
            await pool.request()
                .input('id', sql.Numeric(10, 0), Number(result[0].id_muestreador))
                .input('val', sql.Char(1), data.en_entrenamiento)
                .query('UPDATE mae_muestreador SET en_entrenamiento = @val WHERE id_muestreador = @id');
            return { ...result[0], en_entrenamiento: data.en_entrenamiento };
        }
        return result[0];
    },

    // Crea una solicitud real en el sistema URS (mae_solicitud, tipo "Nuevo
    // Muestreador" — ver migrations/add_solicitud_tipo_nuevo_muestreador.sql),
    // así aparece en la bandeja de Solicitudes (panel lateral) de quien tenga
    // el rol "Área Gestión de Calidad" — igual que cualquier otra solicitud
    // de equipos. ursService.createRequest ya dispara la notificación (UNS
    // evento SOLICITUD_NUEVA) a quienes tienen permiso GESTION sobre el tipo,
    // resuelto automáticamente desde rel_solicitud_tipo_permiso — no hace
    // falta notificar aparte.
    solicitarNuevoMuestreador: async (nombrePropuesto, origen, idUsuarioSolicitante) => {
        const pool = await getConnection();

        const tipoRes = await pool.request()
            .query(`SELECT id_tipo FROM mae_solicitud_tipo WHERE nombre = 'Nuevo Muestreador'`);
        const idTipo = tipoRes.recordset[0]?.id_tipo;
        if (!idTipo) {
            throw new Error('El tipo de solicitud "Nuevo Muestreador" no está configurado. Ejecute migrations/add_solicitud_tipo_nuevo_muestreador.sql.');
        }

        const observaciones = `Se solicita agregar el muestreador "${nombrePropuesto}" al sistema (detectado al analizar un Excel de ${origen}).`;
        const solicitud = await ursService.createRequest(
            idTipo,
            idUsuarioSolicitante,
            { nombre_propuesto: nombrePropuesto, origen_deteccion: origen },
            'NORMAL',
            'Gestión de Calidad',
            observaciones,
            []
        );

        // createRequest agrega fecha_suceso/fecha_extravio a CUALQUIER tipo de
        // solicitud que no los traiga (pensado para reportes de incidente/
        // extravío) — no aplican a un alta de muestreador, se limpian acá sin
        // tocar esa lógica compartida por otros tipos de solicitud.
        const datosLimpios = { ...solicitud.datos_json };
        delete datosLimpios.fecha_suceso;
        delete datosLimpios.fecha_extravio;
        await pool.request()
            .input('id', sql.Numeric(10, 0), solicitud.id_solicitud)
            .input('datos', sql.NVarChar(sql.MAX), JSON.stringify(datosLimpios))
            .query('UPDATE mae_solicitud SET datos_json = @datos WHERE id_solicitud = @id');

        return { id_solicitud: solicitud.id_solicitud };
    },

    updateMuestreador: async (id, data) => {
        // Actualización directa (no por MAM_Admin_Muestreador_Update): la clave solo se escribe si viene una nueva.
        const cambios = cambiosDeMuestreador(data);
        if (cambios.length) {
            const poolCambios = await getConnection();
            const peticion = poolCambios.request().input('id', sql.Numeric(10, 0), Number(id));
            for (const c of cambios) peticion.input(c.parametro, sql.VarChar(c.largo ?? sql.MAX), c.valor);
            await peticion.query(`UPDATE mae_muestreador SET ${cambios.map((c) => `${c.columna} = @${c.parametro}`).join(', ')} WHERE id_muestreador = @id`);
        }
        const pool = await getConnection();
        const req = pool.request();
        req.input('id', sql.Numeric(10, 0), Number(id));
        const result = await req.query(`
            SELECT id_muestreador, nombre_muestreador, correo_electronico, habilitado, firma_muestreador
            FROM mae_muestreador WHERE id_muestreador = @id
        `);
        return result.recordset[0] ?? { success: true };
    },

    disableMuestreador: async (id) => {
        // SP: MAM_Admin_Muestreador_Disable @Id
        await callSP('MAM_Admin_Muestreador_Disable', { Id: id });
        return { success: true };
    },

    disableMuestreadorWithReassignment: async (id, reassignmentOptions) => {
        // 1. Disable the sampler
        await adminService.disableMuestreador(id);
        logger.info(`ADMIN ACTION: Sampler ${id} disabled.`);

        // 2. Perform reassignment — if it fails, re-enable the sampler (compensation)
        try {
            const { equipoService } = await import('./equipo.service.js');
            await equipoService.executeEquipmentReassignment(id, reassignmentOptions);
        } catch (reassignError) {
            logger.error(`ADMIN ACTION: Reassignment failed for sampler ${id}, re-enabling.`, reassignError);
            try {
                await adminService.enableMuestreador(id);
                logger.info(`ADMIN ACTION: Compensation succeeded — sampler ${id} re-enabled after failed reassignment.`);
            } catch (compensationError) {
                logger.error(`ADMIN ACTION: CRITICAL — sampler ${id} is disabled but re-enable compensation also failed. Manual intervention required.`, compensationError);
            }
            throw reassignError;
        }

        return { success: true };
    },

    enableMuestreador: async (id) => {
        const pool = await getConnection();
        const request = pool.request();
        request.input('id', sql.Numeric(10, 0), id);
        await request.query("UPDATE mae_muestreador SET habilitado = 'S' WHERE id_muestreador = @id");
        return { success: true };
    },

    // --- ENTRENAMIENTO ---
    setEntrenamiento: async (id, enEntrenamiento) => {
        const pool = await getConnection();
        const val = enEntrenamiento === 'S' ? 'S' : 'N';
        await pool.request()
            .input('id', sql.Numeric(10, 0), Number(id))
            .input('val', sql.Char(1), val)
            .query('UPDATE mae_muestreador SET en_entrenamiento = @val WHERE id_muestreador = @id');
        return { id_muestreador: Number(id), en_entrenamiento: val };
    },

    // --- DOCUMENTOS DE MUESTREADOR ---
    getDocumentosMuestreador: async (id) => {
        const pool = await getConnection();
        const conCompetencia = await hasDocCompetenciaColumn(pool);
        // Los documentos del flujo de competencias (con paso) son privados y se ven en su pantalla (competenciaFlujo.service.js).
        const conPaso = !!(await pool.request().query("SELECT COL_LENGTH('mae_muestreador_documento', 'paso') AS c")).recordset[0].c;
        const r = await pool.request()
            .input('id', sql.Numeric(10, 0), Number(id))
            .query(`SELECT id_documento, id_muestreador, nombre_documento, descripcion, ruta_archivo, fecha_subida, id_usuario_subida,
                           ${conCompetencia ? 'id_competencia' : 'CAST(NULL AS INT) AS id_competencia'}
                    FROM mae_muestreador_documento WHERE id_muestreador = @id ${conPaso ? 'AND paso IS NULL' : ''} ORDER BY fecha_subida DESC`);
        return r.recordset;
    },

    addDocumentoMuestreador: async (id, { nombre_documento, descripcion, ruta_archivo, id_usuario_subida, id_competencia }) => {
        const pool = await getConnection();
        const idComp = Number(id_competencia) || null;
        if (idComp && !(await hasDocCompetenciaColumn(pool))) {
            const e = new Error('Falta ejecutar la migración add_competencia_to_muestreador_documento.sql para adjuntar documentos por competencia');
            e.statusCode = 409;
            throw e;
        }
        const req = pool.request()
            .input('id', sql.Numeric(10, 0), Number(id))
            .input('nombre', sql.NVarChar(200), nombre_documento)
            .input('desc', sql.NVarChar(500), descripcion || null)
            .input('ruta', sql.NVarChar(500), ruta_archivo)
            .input('uid', sql.Numeric(10, 0), id_usuario_subida || null);
        if (idComp) req.input('comp', sql.Int, idComp);
        const r = await req.query(`INSERT INTO mae_muestreador_documento (id_muestreador, nombre_documento, descripcion, ruta_archivo, id_usuario_subida${idComp ? ', id_competencia' : ''})
                    OUTPUT INSERTED.id_documento
                    VALUES (@id, @nombre, @desc, @ruta, @uid${idComp ? ', @comp' : ''})`);
        return { id_documento: r.recordset[0].id_documento };
    },

    deleteDocumentoMuestreador: async (idDoc) => {
        const pool = await getConnection();
        const conCompetencia = await hasDocCompetenciaColumn(pool);
        const sel = await pool.request()
            .input('id', sql.Int, Number(idDoc))
            .query(`SELECT ruta_archivo, id_muestreador, ${conCompetencia ? 'id_competencia' : 'CAST(NULL AS INT) AS id_competencia'}
                    FROM mae_muestreador_documento WHERE id_documento = @id`);
        // Los documentos de una competencia deshabilitada quedan como respaldo de
        // solo lectura: no se pueden eliminar hasta que se vuelva a habilitar.
        const doc = sel.recordset[0];
        // Los del flujo de competencias (sin ruta pública) se quitan desde su pantalla, con sus reglas.
        if (doc && !doc.ruta_archivo) {
            const e = new Error('Este documento es del flujo de competencias: se quita desde «Gestionar competencias».');
            e.statusCode = 409;
            throw e;
        }
        if (doc?.id_competencia && (await hasCompetenciaObservacionColumn(pool))) {
            const hab = await pool.request()
                .input('m', sql.Numeric(10, 0), Number(doc.id_muestreador))
                .input('c', sql.Int, Number(doc.id_competencia))
                .query(`SELECT 1 AS ok FROM mae_muestreador_competencia mc
                        JOIN mae_competencia c ON c.id_competencia = mc.id_competencia
                        WHERE mc.id_muestreador = @m AND mc.id_competencia = @c AND mc.habilitado = 'S' AND c.activo = 'S'`);
            if (!hab.recordset.length) {
                const e = new Error('La competencia está deshabilitada: sus documentos solo se pueden ver, no eliminar');
                e.statusCode = 409;
                throw e;
            }
        }
        await pool.request()
            .input('id', sql.Int, Number(idDoc))
            .query('DELETE FROM mae_muestreador_documento WHERE id_documento = @id');
        const ruta = sel.recordset[0]?.ruta_archivo;
        if (ruta) {
            try {
                const uploadRoot = process.env.UPLOAD_PATH || path.join(process.cwd(), 'uploads');
                const abs = path.join(uploadRoot, ruta.replace(/^\/uploads\//, ''));
                if (fs.existsSync(abs)) fs.unlinkSync(abs);
            } catch (e) { logger.warn('No se pudo borrar archivo físico del documento:', e.message); }
        }
        return { success: true };
    },

    // --- COMPETENCIAS (maestro) ---
    getCompetencias: async (incluirInactivas = false) => {
        const pool = await getConnection();
        const where = incluirInactivas ? '' : "WHERE activo = 'S'";
        const r = await pool.request().query(`
            SELECT id_competencia, nombre_competencia, descripcion, activo, orden
            FROM mae_competencia ${where}
            ORDER BY CASE WHEN orden IS NULL THEN 1 ELSE 0 END, orden, nombre_competencia
        `);
        return r.recordset;
    },

    createCompetencia: async ({ nombre_competencia, descripcion, orden }) => {
        const pool = await getConnection();
        const dup = await pool.request()
            .input('n', sql.NVarChar(200), nombre_competencia)
            .query("SELECT COUNT(*) c FROM mae_competencia WHERE activo='S' AND LOWER(LTRIM(RTRIM(nombre_competencia))) = LOWER(LTRIM(RTRIM(@n)))");
        if (dup.recordset[0].c > 0) { const e = new Error('Ya existe una competencia activa con ese nombre'); e.statusCode = 409; throw e; }
        const r = await pool.request()
            .input('n', sql.NVarChar(200), nombre_competencia)
            .input('d', sql.NVarChar(500), descripcion || null)
            .input('o', sql.Int, orden ?? null)
            .query(`INSERT INTO mae_competencia (nombre_competencia, descripcion, orden)
                    OUTPUT INSERTED.id_competencia VALUES (@n, @d, @o)`);
        return { id_competencia: r.recordset[0].id_competencia };
    },

    updateCompetencia: async (id, { nombre_competencia, descripcion, orden }) => {
        const pool = await getConnection();
        await pool.request()
            .input('id', sql.Int, Number(id))
            .input('n', sql.NVarChar(200), nombre_competencia)
            .input('d', sql.NVarChar(500), descripcion || null)
            .input('o', sql.Int, orden ?? null)
            .query(`UPDATE mae_competencia SET nombre_competencia=@n, descripcion=@d, orden=@o WHERE id_competencia=@id`);
        return { success: true };
    },

    // SOFT DELETE: marca inactiva, conserva asignaciones existentes
    deactivateCompetencia: async (id) => {
        const pool = await getConnection();
        const soloHabilitadas = await filtroCompetenciaHabilitada(pool);
        const cnt = await pool.request()
            .input('id', sql.Int, Number(id))
            .query(`SELECT COUNT(*) c FROM mae_muestreador_competencia mc WHERE mc.id_competencia = @id ${soloHabilitadas}`);
        await pool.request()
            .input('id', sql.Int, Number(id))
            .query("UPDATE mae_competencia SET activo='N' WHERE id_competencia=@id");
        return { success: true, asignados: cnt.recordset[0].c };
    },

    reactivateCompetencia: async (id) => {
        const pool = await getConnection();
        await pool.request().input('id', sql.Int, Number(id))
            .query("UPDATE mae_competencia SET activo='S' WHERE id_competencia=@id");
        return { success: true };
    },

    // --- COMPETENCIAS por muestreador ---
    // Solo las habilitadas: las deshabilitadas (habilitado='N') siguen en la
    // tabla, pero su motivo se consulta en el historial.
    getCompetenciasMuestreador: async (id) => {
        const pool = await getConnection();
        const conObservacion = await hasCompetenciaObservacionColumn(pool);
        const soloHabilitadas = await filtroCompetenciaHabilitada(pool);
        const r = await pool.request()
            .input('id', sql.Numeric(10, 0), Number(id))
            .query(`SELECT c.id_competencia, c.nombre_competencia, c.activo, mc.fecha_asignacion,
                           ${conObservacion
                               ? `mc.observacion, (SELECT TOP 1 u.nombre_usuario FROM mae_usuario u WHERE u.id_usuario = mc.id_usuario_asignacion) AS usuario_asignacion`
                               : 'CAST(NULL AS NVARCHAR(1000)) AS observacion, CAST(NULL AS VARCHAR(100)) AS usuario_asignacion'}
                    FROM mae_muestreador_competencia mc
                    JOIN mae_competencia c ON c.id_competencia = mc.id_competencia
                    WHERE mc.id_muestreador = @id ${soloHabilitadas}
                    ORDER BY c.orden, c.nombre_competencia`);
        return r.recordset;
    },

    // Habilita UNA competencia con su observación obligatoria. Si la fila ya
    // existe (habilitada o deshabilitada antes) se reactiva en el mismo
    // registro, conservando su fecha de asignación original. El cambio queda
    // además en el historial.
    habilitarCompetenciaMuestreador: async (id, idCompetencia, observacion, idUsuario) => {
        const obs = await validarObservacionCompetencia(observacion, 'habilitar');
        const pool = await getConnection();
        const comp = await pool.request().input('c', sql.Int, Number(idCompetencia))
            .query("SELECT 1 AS ok FROM mae_competencia WHERE id_competencia = @c AND activo = 'S'");
        if (!comp.recordset.length) { const e = new Error('La competencia no existe o está inactiva'); e.statusCode = 404; throw e; }
        const transaction = new sql.Transaction(pool);
        try {
            await transaction.begin();
            await new sql.Request(transaction)
                .input('id', sql.Numeric(10, 0), Number(id))
                .input('c', sql.Int, Number(idCompetencia))
                .input('obs', sql.NVarChar(1000), obs)
                .input('uid', sql.Numeric(10, 0), idUsuario || null)
                .query(`IF EXISTS (SELECT 1 FROM mae_muestreador_competencia WHERE id_muestreador = @id AND id_competencia = @c)
                            UPDATE mae_muestreador_competencia
                            SET habilitado = 'S', observacion = @obs, id_usuario_asignacion = @uid, fecha_modificacion = GETDATE()
                            WHERE id_muestreador = @id AND id_competencia = @c
                        ELSE
                            INSERT INTO mae_muestreador_competencia (id_muestreador, id_competencia, habilitado, observacion, id_usuario_asignacion, fecha_modificacion)
                            VALUES (@id, @c, 'S', @obs, @uid, GETDATE());
                        INSERT INTO mae_muestreador_competencia_historial (id_muestreador, id_competencia, accion, observacion, id_usuario)
                        VALUES (@id, @c, 'HABILITADA', @obs, @uid);`);
            await transaction.commit();
        } catch (e) {
            await transaction.rollback();
            throw e;
        }
        return { success: true };
    },

    // Deshabilita sin borrar: la fila queda con habilitado='N' y el motivo
    // obligatorio en `observacion` (y en el historial). Los documentos
    // adjuntos a la competencia tampoco se borran.
    deshabilitarCompetenciaMuestreador: async (id, idCompetencia, observacion, idUsuario) => {
        const obs = await validarObservacionCompetencia(observacion, 'deshabilitar');
        const pool = await getConnection();
        const transaction = new sql.Transaction(pool);
        try {
            await transaction.begin();
            await new sql.Request(transaction)
                .input('id', sql.Numeric(10, 0), Number(id))
                .input('c', sql.Int, Number(idCompetencia))
                .input('obs', sql.NVarChar(1000), obs)
                .input('uid', sql.Numeric(10, 0), idUsuario || null)
                .query(`UPDATE mae_muestreador_competencia
                        SET habilitado = 'N', observacion = @obs, id_usuario_asignacion = @uid, fecha_modificacion = GETDATE()
                        WHERE id_muestreador = @id AND id_competencia = @c;
                        INSERT INTO mae_muestreador_competencia_historial (id_muestreador, id_competencia, accion, observacion, id_usuario)
                        VALUES (@id, @c, 'DESHABILITADA', @obs, @uid);`);
            await transaction.commit();
        } catch (e) {
            await transaction.rollback();
            throw e;
        }
        return { success: true };
    },

    // Historial de habilitaciones/deshabilitaciones del muestreador, del más
    // reciente al más antiguo. Vacío si la migración aún no se ejecutó.
    getHistorialCompetenciasMuestreador: async (id) => {
        const pool = await getConnection();
        if (!(await hasCompetenciaObservacionColumn(pool))) return [];
        const r = await pool.request()
            .input('id', sql.Numeric(10, 0), Number(id))
            .query(`SELECT h.id_historial, h.id_competencia, h.accion, h.observacion, h.fecha,
                           (SELECT TOP 1 u.nombre_usuario FROM mae_usuario u WHERE u.id_usuario = h.id_usuario) AS usuario
                    FROM mae_muestreador_competencia_historial h
                    WHERE h.id_muestreador = @id
                    ORDER BY h.fecha DESC, h.id_historial DESC`);
        return r.recordset;
    },

    // Reemplaza SOLO las competencias ACTIVAS asignadas; nunca toca las inactivas ya asignadas
    setCompetenciasMuestreador: async (id, ids) => {
        const pool = await getConnection();
        const transaction = new sql.Transaction(pool);
        const wanted = (ids || []).map(Number).filter(Boolean);
        const conEstado = await hasCompetenciaObservacionColumn(pool);
        try {
            await transaction.begin();
            // Las activas que ya no vienen en la lista se quitan; las que se
            // mantienen conservan su fecha y observación. Con la migración
            // aplicada se deshabilitan (habilitado='N') en vez de borrarse.
            const delReq = new sql.Request(transaction).input('id', sql.Numeric(10, 0), Number(id));
            wanted.forEach((cid, i) => delReq.input(`k${i}`, sql.Int, cid));
            const mantener = wanted.length ? `AND mc.id_competencia NOT IN (${wanted.map((_, i) => `@k${i}`).join(', ')})` : '';
            await delReq.query(conEstado
                ? `UPDATE mc SET mc.habilitado = 'N', mc.fecha_modificacion = GETDATE()
                   FROM mae_muestreador_competencia mc
                   JOIN mae_competencia c ON c.id_competencia = mc.id_competencia
                   WHERE mc.id_muestreador = @id AND c.activo = 'S' AND mc.habilitado = 'S' ${mantener}`
                : `DELETE mc FROM mae_muestreador_competencia mc
                   JOIN mae_competencia c ON c.id_competencia = mc.id_competencia
                   WHERE mc.id_muestreador = @id AND c.activo = 'S' ${mantener}`);
            for (const cid of wanted) {
                await new sql.Request(transaction)
                    .input('id', sql.Numeric(10, 0), Number(id))
                    .input('c', sql.Int, cid)
                    .query(`${conEstado
                        ? `UPDATE mae_muestreador_competencia SET habilitado = 'S', fecha_modificacion = GETDATE()
                           WHERE id_muestreador = @id AND id_competencia = @c AND habilitado = 'N';`
                        : ''}
                            INSERT INTO mae_muestreador_competencia (id_muestreador, id_competencia)
                            SELECT @id, @c
                            WHERE EXISTS (SELECT 1 FROM mae_competencia WHERE id_competencia=@c AND activo='S')
                              AND NOT EXISTS (SELECT 1 FROM mae_muestreador_competencia WHERE id_muestreador=@id AND id_competencia=@c)`);
            }
            await transaction.commit();
            return { success: true };
        } catch (e) {
            await transaction.rollback();
            throw e;
        }
    },

    // MS-04: contar asignaciones futuras (no canceladas, fecha_muestreo >= hoy) del muestreador
    getMuestreadorFutureAssignments: async (id) => {
        const pool = await getConnection();
        const result = await pool.request()
            .input('id', sql.Numeric(10, 0), Number(id))
            .query(`
                SELECT
                    a.id_agendamam,
                    a.frecuencia_correlativo,
                    a.fecha_muestreo,
                    a.ma_muestreo_fechat as fecha_retiro,
                    a.id_fichaingresoservicio,
                    a.estado_caso,
                    CASE WHEN a.id_muestreador = @id THEN 'INSTALACION' ELSE 'RETIRO' END as rol
                FROM App_Ma_Agenda_MUESTREOS a
                WHERE (a.id_muestreador = @id OR a.id_muestreador2 = @id)
                  AND (a.estado_caso IS NULL OR a.estado_caso NOT IN ('CANCELADO', 'ANULADO', 'REALIZADO'))
                  AND (
                      (a.fecha_muestreo IS NOT NULL AND a.fecha_muestreo >= CAST(GETDATE() AS DATE))
                   OR (a.ma_muestreo_fechat IS NOT NULL AND a.ma_muestreo_fechat >= CAST(GETDATE() AS DATE) AND a.ma_muestreo_fechat > '1900-01-01')
                  )
                ORDER BY a.fecha_muestreo ASC
            `);
        return {
            count: result.recordset.length,
            assignments: result.recordset
        };
    },

    // Mismo cálculo que usa la app ADL Sampling en su propia pantalla de
    // Estadísticas (getEstadisticas en api-app-mam/services/fichaLecturasExtra.js)
    // — se replica acá en vez de llamar a ese otro backend para que el número
    // que ve el supervisor en ADL ONE sea exactamente el mismo que ve el
    // muestreador en su celular, sin depender de que ambos servicios estén
    // arriba a la vez.
    getEstadisticasMuestreador: async (id, fechaInicio, fechaFin) => {
        const pool = await getConnection();
        const result = await pool.request()
            .input('id', sql.Numeric(10, 0), Number(id))
            .input('inicio', sql.Date, fechaInicio)
            .input('fin', sql.Date, fechaFin)
            .query(`
                SELECT
                    COUNT(*) as total,
                    SUM(CASE
                        WHEN (a.id_muestreador = @id AND a.instalacion_completado = 'S') OR
                             (a.id_muestreador2 = @id AND a.retiro_completado = 'S')
                        THEN 1 ELSE 0 END) as ejecutadas,
                    SUM(CASE
                        WHEN (a.id_muestreador = @id AND ISNULL(a.instalacion_completado,'N') <> 'S') OR
                             (a.id_muestreador2 = @id AND ISNULL(a.retiro_completado,'N') <> 'S')
                        THEN 1 ELSE 0 END) as pendientes,
                    SUM(CASE
                        WHEN ((a.id_muestreador = @id AND ISNULL(a.instalacion_completado,'N') <> 'S') OR
                              (a.id_muestreador2 = @id AND ISNULL(a.retiro_completado,'N') <> 'S'))
                             AND a.fecha_muestreo < CAST(GETDATE() AS DATE)
                        THEN 1 ELSE 0 END) as atrasadas
                FROM App_Ma_Agenda_MUESTREOS a
                INNER JOIN App_Ma_FichaIngresoServicio_ENC f ON a.id_fichaingresoservicio = f.id_fichaingresoservicio
                WHERE
                    (a.id_muestreador = @id OR a.id_muestreador2 = @id)
                    AND a.fecha_muestreo BETWEEN @inicio AND @fin
            `);
        const row = result.recordset[0] || { total: 0, ejecutadas: 0, pendientes: 0, atrasadas: 0 };
        const cumplimiento = row.total > 0 ? Math.round((row.ejecutadas / row.total) * 100) : 0;
        return { ...row, cumplimiento };
    },

    // Agenda de un muestreador en un rango de fechas — para su perfil (tab
    // "Agenda") y exportación. A diferencia de getMuestreadorFutureAssignments
    // (que solo mira adelante, para advertir al deshabilitar), esta trae
    // cualquier rango con los datos legibles (empresa/centro/objetivo), no solo
    // ids crudos.
    getAgendaMuestreador: async (id, fechaInicio, fechaFin) => {
        const pool = await getConnection();
        const result = await pool.request()
            .input('id', sql.Numeric(10, 0), Number(id))
            .input('inicio', sql.Date, fechaInicio)
            .input('fin', sql.Date, fechaFin)
            .query(`
                SELECT
                    a.id_agendamam,
                    a.frecuencia_correlativo,
                    a.fecha_muestreo,
                    a.ma_muestreo_fechat as fecha_retiro,
                    a.estado_caso,
                    a.id_estadomuestreo,
                    a.instalacion_completado,
                    a.retiro_completado,
                    CASE WHEN a.id_muestreador = @id THEN 'Instalación' ELSE 'Retiro' END as rol,
                    f.id_fichaingresoservicio,
                    f.fichaingresoservicio as correlativo_ficha,
                    emp.nombre_empresa as cliente,
                    ce.nombre_centro as centro,
                    om.nombre_objetivomuestreo_ma as objetivo
                FROM App_Ma_Agenda_MUESTREOS a
                INNER JOIN App_Ma_FichaIngresoServicio_ENC f ON a.id_fichaingresoservicio = f.id_fichaingresoservicio
                LEFT JOIN mae_empresa emp ON f.id_empresa = emp.id_empresa
                LEFT JOIN mae_centro ce ON f.id_centro = ce.id_centro
                LEFT JOIN mae_objetivomuestreo_ma om ON f.id_objetivomuestreo_ma = om.id_objetivomuestreo_ma
                WHERE
                    (a.id_muestreador = @id OR a.id_muestreador2 = @id)
                    AND a.fecha_muestreo BETWEEN @inicio AND @fin
                ORDER BY a.fecha_muestreo ASC, a.id_agendamam ASC
            `);
        return result.recordset;
    },

    checkDuplicateMuestreador: async (nombre, correo) => {
        const n = nombre?.trim() || null;
        const c = correo?.trim() || null;
        if (!n && !c) return [];
        nombre = n;
        correo = c;
        const pool = await getConnection();
        const request = pool.request();
        const conditions = [];
        if (nombre) {
            request.input('nombre', sql.VarChar(200), nombre);
            conditions.push('nombre_muestreador = @nombre');
        }
        if (correo) {
            request.input('correo', sql.VarChar(200), correo);
            conditions.push('correo_electronico = @correo');
        }
        const result = await request.query(`
            SELECT id_muestreador, nombre_muestreador, correo_electronico, habilitado
            FROM mae_muestreador
            WHERE ${conditions.join(' OR ')}
        `);
        return result.recordset;
    },

    // --- DASHBOARD ---
    getDashboardStats: async () => {
        try {
            const pool = await getConnection();
            const sinVenc = await excluirSinVencimiento(pool);

            const settled = await Promise.allSettled([
                pool.request().query(`
                    SELECT
                        SUM(CASE WHEN
                            estado IN ('PENDIENTE', 'PENDIENTE_CALIDAD', 'PENDIENTE_TECNICA', 'EN_REVISION_TECNICA')
                            OR (estado = 'APROBADO' AND estado_tecnica = 'PENDIENTE')
                        THEN 1 ELSE 0 END) as pendientesTotales,
                        SUM(CASE WHEN estado = 'PENDIENTE_CALIDAD' THEN 1 ELSE 0 END) as pendientesCalidad,
                        SUM(CASE WHEN
                            estado IN ('PENDIENTE_TECNICA', 'EN_REVISION_TECNICA')
                            OR (estado = 'APROBADO' AND estado_tecnica = 'PENDIENTE')
                        THEN 1 ELSE 0 END) as pendientesTecnica
                    FROM mae_solicitud_equipo
                `),
                pool.request().query(`
                    SELECT count(*) as count
                    FROM App_Ma_Agenda_MUESTREOS
                    WHERE estado_caso != 'CANCELADO'
                    AND estado_caso != 'ANULADA'
                    AND CAST(fecha_muestreo as DATE) = CAST(GETDATE() as DATE)
                `),
                pool.request().query(`
                    SELECT count(*) as count
                    FROM mae_solicitud_equipo
                    WHERE tipo_solicitud = 'REVISION'
                    AND estado IN ('PENDIENTE', 'PENDIENTE_TECNICA', 'PENDIENTE_CALIDAD', 'EN_REVISION_TECNICA')
                `),
                pool.request().query(`
                    SELECT count(*) as count
                    FROM mae_solicitud_equipo
                    WHERE tipo_solicitud = 'REVISION'
                    AND estado = 'APROBADO'
                `),
                pool.request().query(`
                    SELECT
                        SUM(CASE WHEN habilitado = 'S' THEN 1 ELSE 0 END) as activos,
                        SUM(CASE WHEN habilitado != 'S' OR habilitado IS NULL THEN 1 ELSE 0 END) as inactivos
                    FROM mae_equipo
                `),
                pool.request().query(`
                    SELECT
                        SUM(CASE WHEN id_validaciontecnica IN (1, 3, 6) THEN 1 ELSE 0 END) as fichasPendientes,
                        SUM(CASE WHEN id_validaciontecnica = 5 THEN 1 ELSE 0 END) as fichasEnProceso,
                        COUNT(*) as totalFichas
                    FROM App_Ma_FichaIngresoServicio_ENC
                `),
                pool.request().query(`
                    SELECT
                        SUM(CASE WHEN estado_caso IS NULL OR estado_caso = '' THEN 1 ELSE 0 END) as muestreosPendientes,
                        SUM(CASE WHEN estado_caso = 'RETIRO' THEN 1 ELSE 0 END) as muestreosRetiro,
                        COUNT(*) as totalMuestreos
                    FROM App_Ma_Agenda_MUESTREOS
                    WHERE (estado_caso != 'CANCELADO' OR estado_caso IS NULL)
                `),
                pool.request().query(`
                    SELECT
                        SUM(CASE WHEN estado = 'APROBADO' AND MONTH(fecha_aprobacion) = MONTH(GETDATE()) AND YEAR(fecha_aprobacion) = YEAR(GETDATE()) THEN 1 ELSE 0 END) as aprobadasMes,
                        SUM(CASE WHEN estado = 'RECHAZADA' AND MONTH(fecha_revision) = MONTH(GETDATE()) AND YEAR(fecha_revision) = YEAR(GETDATE()) THEN 1 ELSE 0 END) as rechazadasMes
                    FROM mae_solicitud_equipo
                `),
                pool.request().query(`
                    SELECT COUNT(*) as count
                    FROM mae_equipo
                    WHERE habilitado = 'S'
                    AND CAST(Siguiente_verificacion AS DATE) < CAST(GETDATE() as DATE)${sinVenc}
                `),
                pool.request().query(`
                    SELECT COUNT(*) as count
                    FROM mae_usuario
                    WHERE habilitado = 'S'
                `),
                pool.request().query(`
                    SELECT tipo_solicitud as name, count(*) as value
                    FROM mae_solicitud_equipo
                    GROUP BY tipo_solicitud
                `),
                pool.request().query(`
                    SELECT CAST(fecha_solicitud as DATE) as name, count(*) as value
                    FROM mae_solicitud_equipo
                    WHERE fecha_solicitud >= DATEADD(day, -7, GETDATE())
                    GROUP BY CAST(fecha_solicitud as DATE)
                    ORDER BY name
                `),
                pool.request().query(`
                    SELECT ISNULL(tipoequipo, 'Sin Tipo') as name, count(*) as value
                    FROM mae_equipo
                    GROUP BY tipoequipo
                `),
                pool.request().query(`
                    SELECT MONTH(fecha_muestreo) as name, count(*) as value
                    FROM App_Ma_Agenda_MUESTREOS
                    WHERE YEAR(fecha_muestreo) = YEAR(GETDATE())
                    GROUP BY MONTH(fecha_muestreo)
                    ORDER BY name
                `)
            ]);

            const row = (i, fallback = {}) => settled[i].status === 'fulfilled' ? (settled[i].value.recordset[0] ?? fallback) : fallback;
            const rows = (i) => settled[i].status === 'fulfilled' ? (settled[i].value.recordset ?? []) : [];

            settled.forEach((s, i) => {
                if (s.status === 'rejected') logger.warn(`getDashboardStats: query ${i} failed`, s.reason);
            });

            const pd = row(0); const mh = row(1); const iv = row(2); const ir = row(3);
            const eq = row(4); const fc = row(5); const ag = row(6); const ms = row(7);
            const evc = row(8); const us = row(9);

            return {
                pendientes: pd.pendientesTotales || 0,
                pendientesCalidad: pd.pendientesCalidad || 0,
                pendientesTecnica: pd.pendientesTecnica || 0,
                muestrasHoy: mh.count || 0,
                informesPorRealizar: iv.count || 0,
                informesRealizados: ir.count || 0,
                equiposActivos: eq.activos || 0,
                equiposInactivos: eq.inactivos || 0,
                fichasPendientes: fc.fichasPendientes || 0,
                fichasEnProceso: fc.fichasEnProceso || 0,
                totalFichas: fc.totalFichas || 0,
                muestreosPendientes: ag.muestreosPendientes || 0,
                muestreosRetiro: ag.muestreosRetiro || 0,
                totalMuestreos: ag.totalMuestreos || 0,
                aprobadasMes: ms.aprobadasMes || 0,
                rechazadasMes: ms.rechazadasMes || 0,
                equiposVencidos: evc.count || 0,
                totalUsuarios: us.count || 0,
                charts: {
                    solicitudesPorTipo: rows(10),
                    evolucionSolicitudes: rows(11),
                    equiposPorTipo: rows(12),
                    actividadMuestreo: rows(13)
                }
            };
        } catch (error) {
            logger.error('Error fetching dashboard stats:', error);
            throw error;
        }
    },

    // --- CALENDARIO REPLICA ---
    getCalendario: async (mes, ano) => {
        try {
            const pool = await getConnection();
            const request = pool.request();

            let query = `
                SELECT 
                    a.id_agendamam,
                    a.fecha_muestreo,
                    a.dia, a.mes, a.ano,
                    a.frecuencia,
                    a.id_fichaingresoservicio,
                    a.id_estadomuestreo,
                    f.id_empresa,
                    e.nombre_empresa,
                    f.id_fuenteemisora,
                    fe.nombre_fuenteemisora,
                    fm.nombre_fuenteemisora as nombre_fuenteemisora_ma,
                    obj.nombre_objetivomuestreo_ma,
                    sec.nombre_sector
                FROM App_Ma_Agenda_MUESTREOS a
                LEFT JOIN App_Ma_FichaIngresoServicio_ENC f ON a.id_fichaingresoservicio = f.id_fichaingresoservicio
                LEFT JOIN mae_empresa e ON f.id_empresa = e.id_empresa
                LEFT JOIN mae_fuenteemisora fe ON f.id_fuenteemisora = fe.id_fuenteemisora
                LEFT JOIN mae_fuenteemisora_ma fm ON f.id_fuenteemisora = fm.id_fuenteemisora
                LEFT JOIN mae_objetivomuestreo_ma obj ON f.id_objetivomuestreo_ma = obj.id_objetivomuestreo_ma
                LEFT JOIN mae_sector sec ON f.id_sector = sec.id_sector
                WHERE (a.estado_caso IS NULL OR (a.estado_caso != 'CANCELADO' AND a.estado_caso != 'ANULADA'))
            `;

            if (mes) {
                request.input('mes', sql.Int, mes);
                query += ' AND a.mes = @mes';
            }
            if (ano) {
                request.input('ano', sql.Int, ano);
                query += ' AND a.ano = @ano';
            }

            const result = await request.query(query);
            return result.recordset;
        } catch (error) {
            logger.error('Error fetching calendario data:', error);
            throw error;
        }
    },

    // --- EXPORT DATA ---
    getTableData: async (name, type = 'TABLE', params = {}) => {
        const allowedTables = [
            'mae_empresaservicios',
            'mae_empresa',
            'mae_cargo',
            'mae_muestreador',
            'mae_instrumentoambiental',
            'mae_umedida',
            'mae_estadomuestreo',
            'App_Ma_FichaIngresoServicio_ENC',
            'mae_zonageografica',
            'mae_equipo',
            'mae_equipo_historial',
            'mae_solicitud_equipo'
        ];

        const allowedSPs = [
            'maestro_lugaranalisis',
            'consulta_contacto_una_empresa',
            'consulta_centro',
            'consulta_objetivomuestreo_ma_oservicios',
            'consulta_tipomuestra_medioambiente',
            'consulta_subarea_medioambiente',
            'consulta_inspectorambiental',
            'consulta_tipomuestreo_medio_ambiente',
            'consulta_tipomuestra_ma',
            'consulta_mae_actividadmuestreo',
            'consulta_mae_tipodescarga',
            'Consulta_Mae_Modalidad',
            'Consulta_Frecuencia_Periodo',
            'Consulta_Mae_Formacanal',
            'Consulta_Mae_Dispositivohidraulico',
            'Consulta_App_Ma_Normativa',
            'Consulta_App_Ma_NormativaReferencia',
            'Consulta_App_Ma_ReferenciaAnalisis',
            'consulta_laboratorioensayo',
            'Maestro_Tipoentrega'
        ];

        try {
            if (type === 'TABLE') {
                if (!allowedTables.includes(name)) {
                    throw new Error(`Acceso no autorizado a la tabla: ${name}`);
                }
                const pool = await getConnection();

                if (name === 'App_Ma_FichaIngresoServicio_ENC') {
                    const query = `
                        SELECT 
                            e.id_fichaingresoservicio as [ID Ficha],
                            e.tipo_fichaingresoservicio as [Tipo Monitoreo],
                            e.fecha_fichacomercial as [Fecha Creación],
                            cli.nombre_empresa as [Cliente],
                            cen.nombre_centro as [Centro],
                            la.nombre_lugaranalisis as [Lugar Análisis],
                            es.nombre_empresaservicios as [Empresa Servicio],
                            sub.nombre_subarea as [Sub-área],
                            tm.nombre_tipomuestra_ma as [Tipo Muestra],
                            e.ma_coordenadas as [Coordenadas],
                            e.ma_punto_muestreo as [Punto Muestreo],
                            e.instrumento_ambiental as [Instrumento Ambiental],
                            ag.frecuencia as [Frecuencia Valor],
                            nor.nombre_normativa as [Normativa],
                            nref.nombre_normativareferencia as [Referencia],
                            d.tipo_analisis as [Tipo Análisis],
                            d.uf_individual as [UF Individual]
                        FROM App_Ma_FichaIngresoServicio_ENC e
                        LEFT JOIN App_Ma_FichaIngresoServicio_DET d ON e.id_fichaingresoservicio = d.id_fichaingresoservicio AND d.activo = 1
                        LEFT JOIN mae_empresa cli ON e.id_empresa = cli.id_empresa
                        LEFT JOIN mae_centro cen ON e.id_centro = cen.id_centro
                        LEFT JOIN mae_lugaranalisis la ON e.id_lugaranalisis = la.id_lugaranalisis
                        LEFT JOIN mae_empresaservicios es ON e.id_empresaservicio = es.id_empresaservicio
                        LEFT JOIN mae_subarea sub ON e.id_subarea = sub.id_subarea
                        LEFT JOIN mae_tipomuestra_ma tm ON e.id_tipomuestra_ma = tm.id_tipomuestra_ma
                        LEFT JOIN mae_normativa nor ON d.id_normativa = nor.id_normativa
                        LEFT JOIN mae_normativareferencia nref ON d.id_normativareferencia = nref.id_normativareferencia
                        OUTER APPLY (
                            SELECT TOP 1 frecuencia 
                            FROM App_Ma_Agenda_MUESTREOS 
                            WHERE id_fichaingresoservicio = e.id_fichaingresoservicio
                        ) ag
                        WHERE 1=1
                    `;

                    const request = pool.request();
                    let filterQuery = '';

                    if (params.ficha) {
                        filterQuery += ' AND e.id_fichaingresoservicio = @ficha';
                        request.input('ficha', sql.Int, params.ficha);
                    }
                    if (params.estado) {
                        filterQuery += ' AND e.estado_ficha = @estado';
                        request.input('estado', sql.VarChar, params.estado);
                    }
                    if (params.fechaDesde) {
                        filterQuery += ' AND e.fecha_fichacomercial >= @fechaDesde';
                        request.input('fechaDesde', sql.Date, params.fechaDesde);
                    }
                    if (params.fechaHasta) {
                        filterQuery += ' AND e.fecha_fichacomercial <= @fechaHasta';
                        request.input('fechaHasta', sql.Date, params.fechaHasta);
                    }
                    if (params.tipo) {
                        filterQuery += ' AND e.tipo_fichaingresoservicio = @tipo';
                        request.input('tipo', sql.VarChar, params.tipo);
                    }
                    if (params.empresaFacturar) {
                        filterQuery += ' AND cli.nombre_empresa = @empresaFacturar';
                        request.input('empresaFacturar', sql.VarChar, params.empresaFacturar);
                    }
                    if (params.empresaServicio) {
                        filterQuery += ' AND es.nombre_empresaservicios = @empresaServicio';
                        request.input('empresaServicio', sql.VarChar, params.empresaServicio);
                    }
                    if (params.centro) {
                        filterQuery += ' AND cen.nombre_centro = @centro';
                        request.input('centro', sql.VarChar, params.centro);
                    }
                    if (params.objetivo) {
                        filterQuery += ' AND e.ma_objetivo_muestreo = @objetivo';
                        request.input('objetivo', sql.VarChar, params.objetivo);
                    }
                    if (params.subArea) {
                        filterQuery += ' AND sub.nombre_subarea = @subArea';
                        request.input('subArea', sql.VarChar, params.subArea);
                    }

                    const finalQuery = query + filterQuery + ' ORDER BY e.id_fichaingresoservicio DESC, d.item ASC';
                    const result = await request.query(finalQuery);
                    return result.recordset;
                }

                if (name === 'mae_equipo') {
                    const query = `
                        SELECT 
                            e.id_equipo as [ID],
                            e.codigo as [Código],
                            e.nombre as [Nombre Equipo],
                            e.tipoequipo as [Categoría],
                            e.sede as [Ubicación],
                            FORMAT(e.Siguiente_verificacion, 'dd/MM/yyyy') as [Vigencia],
                            m.nombre_muestreador as [Responsable],
                            CASE WHEN e.habilitado = 'S' THEN 'Activo' ELSE 'Inactivo' END as [Estado],
                            e.sigla as [Sigla],
                            e.correlativo as [Número],
                            CASE WHEN e.tienefc = 'S' THEN 'SI' ELSE 'NO' END as [Tiene FC],
                            e.que_mide as [Qué Mide],
                            e.unidad_medida_textual as [Unidad],
                            e.error0 as [Error 0%],
                            e.error15 as [Error 15%],
                            e.error30 as [Error 30%],
                            e.observacion as [Observaciones],
                            e.version as [Versión]
                        FROM mae_equipo e
                        LEFT JOIN mae_muestreador m ON e.id_muestreador = m.id_muestreador
                        ORDER BY e.codigo ASC
                    `;
                    const result = await pool.request().query(query);
                    return result.recordset;
                }

                if (name === 'mae_equipo_historial') {
                    const query = `
                        SELECT 
                            h.id_equipo as [ID Equipo],
                            h.version as [Versión],
                            h.codigo as [Código],
                            h.nombre as [Nombre],
                            h.sede as [Ubicación],
                            FORMAT(h.Siguiente_verificacion, 'dd/MM/yyyy') as [Vigencia],
                            m.nombre_muestreador as [Responsable],
                            CASE WHEN h.habilitado = 'S' THEN 'Activo' ELSE 'Inactivo' END as [Estado],
                            h.que_mide as [Qué Mide],
                            u.nombre_usuario as [Modificado Por],
                            FORMAT(h.fecha_cambio, 'dd/MM/yyyy HH:mm') as [Fecha Cambio],
                            h.observacion as [Notas de Cambio]
                        FROM mae_equipo_historial h
                        LEFT JOIN mae_muestreador m ON h.id_muestreador = m.id_muestreador
                        LEFT JOIN mae_usuario u ON h.usuario_cambio = u.id_usuario
                        ORDER BY h.fecha_cambio DESC
                    `;
                    const result = await pool.request().query(query);
                    return result.recordset;
                }

                if (name === 'mae_solicitud_equipo') {
                    const query = `
                        SELECT 
                            s.id_solicitud as [ID Solicitud],
                            s.tipo_solicitud as [Tipo],
                            s.estado as [Estado Calidad],
                            s.estado_tecnica as [Estado Técnica],
                            FORMAT(s.fecha_solicitud, 'dd/MM/yyyy HH:mm') as [Fecha],
                            u.nombre_usuario as [Solicitante],
                            s.origen_solicitud as [Origen],
                            s.feedback_aprobacion as [Respuesta Calidad],
                            s.feedback_tecnica as [Respuesta Técnica],
                            s.datos_json as [Detalles (JSON Raw)]
                        FROM mae_solicitud_equipo s
                        LEFT JOIN mae_usuario u ON s.usuario_solicita = u.id_usuario
                        ORDER BY s.id_solicitud DESC
                    `;
                    const result = await pool.request().query(query);
                    return result.recordset;
                }

                const result = await pool.request().query(`SELECT * FROM ${name}`);
                return result.recordset;
            } else if (type === 'SP') {
                if (!allowedSPs.includes(name)) {
                    throw new Error(`Acceso no autorizado al procedimiento: ${name}`);
                }

                // Si no hay parámetros y es un SP conocido que falla sin ellos, 
                // hacemos bypass a la tabla directamente para exportación completa.
                const spToTableMap = {
                    'consulta_subarea_medioambiente': 'mae_subarea',
                    'consulta_tipomuestra_ma': 'mae_tipomuestra_ma',
                    'Consulta_App_Ma_NormativaReferencia': 'mae_normativareferencia',
                    'consulta_contacto_una_empresa': 'maestro_contacto',
                    'Consulta_App_Ma_ReferenciaAnalisis': 'mae_referenciaanalisis'
                };

                const isNoParams = !params || Object.keys(params).length === 0;

                if (isNoParams && spToTableMap[name]) {
                    const tableName = spToTableMap[name];
                    try {
                        const pool = await getConnection();
                        const result = await pool.request().query(`SELECT * FROM ${tableName}`);
                        return result.recordset;
                    } catch (tableError) {
                        logger.error(`Error bypass SP ${name} to table ${tableName}:`, tableError);
                        // No lanzamos error aquí, dejaremos que intente el SP por si acaso
                    }
                }

                try {
                    return await callSP(name, params);
                } catch (spError) {
                    // Si falla el SP y habíamos intentado un bypass, lanzamos el error del bypass o del SP detallado
                    const detail = spError.message.includes('expects parameter') 
                        ? `El procedimiento ${name} requiere un ID para filtrar, pero se intentó exportación completa. Error DB: ${spError.message}`
                        : spError.message;
                    throw new Error(detail);
                }
            } else {
                throw new Error('Tipo de exportación no soportado');
            }
        } catch (error) {
            logger.error(`Error fetching export data for ${name} (${type}):`, error);
            const finalMessage = error.message.includes('Acceso no autorizado') ? error.message : `Error en recurso ${name}: ${error.message}`;
            throw new Error(finalMessage);
        }
    },
    
    async getExportPdf(params) {
        try {
            // Re-use logic for App_Ma_FichaIngresoServicio_ENC but return IDs
            const pool = await getConnection();
            
            const baseQuery = `
                SELECT f.id_fichaingresoservicio
                FROM App_Ma_FichaIngresoServicio_ENC f
                LEFT JOIN mae_empresa e ON f.id_empresa = e.id_empresa
                LEFT JOIN mae_centro c ON f.id_centro = c.id_centro
                LEFT JOIN mae_empresaservicios es ON f.id_empresaservicio = es.id_empresaservicio
                LEFT JOIN mae_objetivomuestreo_ma om ON f.id_objetivomuestreo_ma = om.id_objetivomuestreo_ma
                LEFT JOIN mae_subarea sa ON f.id_subarea = sa.id_subarea
                LEFT JOIN mae_usuario u ON f.id_usuario = u.id_usuario
                WHERE 1=1
            `;

            const request = pool.request();
            let filterQuery = '';

            if (params.ficha) {
                filterQuery += ' AND f.id_fichaingresoservicio = @ficha';
                request.input('ficha', sql.Int, params.ficha);
            }
            if (params.estado) {
                filterQuery += ' AND f.estado_ficha = @estado';
                request.input('estado', sql.VarChar, params.estado);
            }
            if (params.fechaDesde) {
                filterQuery += ' AND f.fecha_fichacomercial >= @fechaDesde';
                request.input('fechaDesde', sql.Date, params.fechaDesde);
            }
            if (params.fechaHasta) {
                filterQuery += ' AND f.fecha_fichacomercial <= @fechaHasta';
                request.input('fechaHasta', sql.Date, params.fechaHasta);
            }
            if (params.tipo) {
                filterQuery += ' AND f.tipo_fichaingresoservicio = @tipo';
                request.input('tipo', sql.VarChar, params.tipo);
            }
            if (params.empresaFacturar) {
                filterQuery += ' AND e.nombre_empresa = @empresaFacturar';
                request.input('empresaFacturar', sql.VarChar, params.empresaFacturar);
            }
            if (params.empresaServicio) {
                filterQuery += ' AND es.nombre_empresaservicios = @empresaServicio';
                request.input('empresaServicio', sql.VarChar, params.empresaServicio);
            }
            if (params.centro) {
                filterQuery += ' AND c.nombre_centro = @centro';
                request.input('centro', sql.VarChar, params.centro);
            }
            if (params.objetivo) {
                filterQuery += ' AND om.nombre_objetivomuestreo_ma = @objetivo';
                request.input('objetivo', sql.VarChar, params.objetivo);
            }
            if (params.subArea) {
                filterQuery += ' AND sa.nombre_subarea = @subArea';
                request.input('subArea', sql.VarChar, params.subArea);
            }
            if (params.usuario) {
                filterQuery += ' AND u.nombre_usuario = @usuario';
                request.input('usuario', sql.VarChar, params.usuario);
            }

            const finalQuery = baseQuery + filterQuery + ' ORDER BY f.id_fichaingresoservicio DESC';
            const result = await request.query(finalQuery);
            const ids = result.recordset.map(r => r.id_fichaingresoservicio);

            if (ids.length === 0) {
                throw new Error('No se encontraron fichas con los filtros seleccionados');
            }

            return await fichaService.generateBulkFichaPdfBuffer(ids);
        } catch (error) {
            logger.error('Error in getExportPdf:', error);
            throw error;
        }
    },

    async generateMuestreadoresPdfBuffer(nombre, estado) {
        try {
            const muestreadores = await this.getMuestreadores(nombre, estado);
            
            return new Promise((resolve, reject) => {
                const doc = new PDFDocument({ margin: 40, size: 'A4' });
                const buffers = [];
                doc.on('data', buffers.push.bind(buffers));
                doc.on('end', () => {
                    const pdfData = Buffer.concat(buffers);
                    resolve(pdfData);
                });
                doc.on('error', reject);

                // Header
                const logoPath = path.resolve(process.cwd(), '../frontend-adlone/src/assets/images/logo-adlone.png');
                if (fs.existsSync(logoPath)) {
                    doc.image(logoPath, 40, 30, { width: 100 });
                }
                
                doc.font('Helvetica-Bold').fontSize(14).fillColor('#1f4e78').text('LISTADO DE MUESTREADORES', 40, 80, { align: 'center', width: 515 });
                doc.fontSize(10).fillColor('#64748b').text(`Generado el: ${new Date().toLocaleString('es-CL')}`, { align: 'center', width: 515 });
                doc.moveDown(2);

                const table = {
                    title: "Información de Personal de Muestreo",
                    headers: [
                        { label: "ID", property: 'id_muestreador', width: 40 },
                        { label: "Nombre", property: 'nombre_muestreador', width: 180 },
                        { label: "Correo Electrónico", property: 'correo_electronico', width: 180 },
                        { label: "Estado", property: 'habilitado', width: 50 },
                        { label: "Firma", property: 'tiene_firma', width: 50 }
                    ],
                    rows: muestreadores.map(m => [
                        m.id_muestreador,
                        m.nombre_muestreador,
                        m.correo_electronico || '-',
                        m.habilitado === 'S' ? 'Activo' : 'Inactivo',
                        m.firma ? 'Sí' : 'No'
                    ])
                };

                doc.table(table, {
                    width: 515,
                    prepareHeader: () => doc.font("Helvetica-Bold").fontSize(9).fillColor('black'),
                    prepareRow: (_row, _indexColumn, _indexRow, _rectRow, _rectCell) => {
                        doc.font("Helvetica").fontSize(8).fillColor('#374151');
                    }
                });

                doc.end();
            });
        } catch (error) {
            logger.error('Error generating Muestreadores PDF:', error);
            throw error;
        }
    }
};

export default adminService;
