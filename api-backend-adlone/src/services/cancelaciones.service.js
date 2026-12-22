// Registro de cancelaciones de muestreos (tabla compartida con ADL SAMPLING): quién canceló, cuándo, por qué, fotos y estado anterior.
// Reactivar no borra: marca el mismo registro como deshecho.
import crypto from 'node:crypto';
import sql from 'mssql';
import { getConnection } from '../config/database.js';

const nombreDeUsuario = async (request, user) => {
    const dado = user?.usuario || user?.nombre_usuario || user?.nombre || user?.name;
    if (dado) return dado;
    const id = Number(user?.id || user?.id_usuario) || 0;
    if (!id) return 'Usuario de ADL';
    return (await request.input('uid', sql.Numeric(10, 0), id).query('SELECT usuario FROM mae_usuario WHERE id_usuario = @uid')).recordset[0]?.usuario || 'Usuario de ADL';
};

/** Anota las agendas que están por cancelarse. Debe llamarse dentro de la transacción y ANTES de actualizar su estado. */
export const registrarCancelacion = async (transaction, { idsAgenda, user, idMotivo, observacion }) => {
    const nombre = await nombreDeUsuario(new sql.Request(transaction), user);
    const lote = crypto.randomUUID();
    for (const idAgenda of idsAgenda) {
        await new sql.Request(transaction)
            .input('lote', sql.VarChar(40), lote)
            .input('agenda', sql.Numeric(18, 0), idAgenda)
            .input('usuario', sql.Int, Number(user?.id || user?.id_usuario) || null)
            .input('nombre', sql.NVarChar(150), nombre)
            .input('motivo', sql.Int, Number(idMotivo))
            .input('obs', sql.NVarChar(500), String(observacion || '').trim().slice(0, 500))
            .query(`
                INSERT INTO App_Ma_Cancelacion (lote, id_agendamam, id_fichaingresoservicio, origen, id_usuario, nombre_usuario, id_motivocancelacion, observacion,
                                                prev_estado_caso, prev_id_estadomuestreo, prev_id_validaciontecnica, prev_estado_ficha, avisada)
                SELECT @lote, a.id_agendamam, a.id_fichaingresoservicio, 'ADL', @usuario, @nombre, @motivo, @obs,
                       a.estado_caso, a.id_estadomuestreo, f.id_validaciontecnica, f.estado_ficha, 1
                FROM App_Ma_Agenda_MUESTREOS a
                INNER JOIN App_Ma_FichaIngresoServicio_ENC f ON f.id_fichaingresoservicio = a.id_fichaingresoservicio
                WHERE a.id_agendamam = @agenda`);
    }
};

/** Historial de cancelaciones de un muestreo, la más reciente primero. */
export const cancelacionesDeAgenda = async (idAgenda) => {
    const pool = await getConnection();
    const filas = (await pool.request().input('a', sql.Numeric(18, 0), idAgenda).query(`
        SELECT c.id_cancelacion, c.lote, c.origen, c.nombre_usuario, c.observacion, m.nombre_motivo AS motivo,
               CONVERT(VARCHAR(33), c.fecha, 126) + 'Z' AS fecha, c.deshecha_por, CONVERT(VARCHAR(33), c.deshecha_en, 126) + 'Z' AS deshecha_en
        FROM App_Ma_Cancelacion c
        LEFT JOIN mae_motivocancelacion m ON m.id_motivocancelacion = c.id_motivocancelacion
        WHERE c.id_agendamam = @a ORDER BY c.id_cancelacion DESC`)).recordset;
    for (const f of filas) {
        f.fotos = (await pool.request().input('l', sql.VarChar(40), f.lote)
            .query('SELECT id_foto, nombre_archivo FROM App_Ma_Cancelacion_Foto WHERE lote = @l ORDER BY id_foto')).recordset;
    }
    return filas;
};

export const rutaDeFoto = async (idFoto) => {
    const pool = await getConnection();
    return (await pool.request().input('id', sql.Int, idFoto).query('SELECT ruta_archivo FROM App_Ma_Cancelacion_Foto WHERE id_foto = @id')).recordset[0]?.ruta_archivo || null;
};

/** Devuelve un muestreo cancelado al estado que tenía. Lanza un error con `statusCode` si no se puede. */
export const reactivarMuestreo = async (idAgenda, user) => {
    const pool = await getConnection();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        const r = (await new sql.Request(transaction).input('a', sql.Numeric(18, 0), idAgenda).query(`
            SELECT TOP 1 c.id_cancelacion, c.prev_estado_caso, c.prev_id_estadomuestreo, c.prev_id_validaciontecnica, c.prev_estado_ficha,
                   a.estado_caso, a.id_fichaingresoservicio AS ficha
            FROM App_Ma_Cancelacion c INNER JOIN App_Ma_Agenda_MUESTREOS a WITH (UPDLOCK) ON a.id_agendamam = c.id_agendamam
            WHERE c.id_agendamam = @a AND c.deshecha_en IS NULL ORDER BY c.id_cancelacion DESC`)).recordset[0];
        if (!r || !/CANCELAD/i.test(String(r.estado_caso || ''))) {
            throw Object.assign(new Error('Este muestreo no tiene una cancelación registrada que deshacer. Use «Reagendar» para volver a programarlo.'), { statusCode: 409 });
        }
        const nombre = await nombreDeUsuario(new sql.Request(transaction), user);
        await new sql.Request(transaction)
            .input('a', sql.Numeric(18, 0), idAgenda)
            .input('caso', sql.VarChar(50), r.prev_estado_caso)
            .input('estado', sql.Int, r.prev_id_estadomuestreo)
            .query(`UPDATE App_Ma_Agenda_MUESTREOS SET estado_caso = @caso, id_estadomuestreo = @estado, id_motivocancelacion = NULL, motivo_cancelacion = NULL WHERE id_agendamam = @a`);
        await new sql.Request(transaction)
            .input('f', sql.Numeric(18, 0), r.ficha)
            .input('val', sql.Int, Number(r.prev_id_validaciontecnica) === 7 ? 5 : r.prev_id_validaciontecnica)
            .input('est', sql.VarChar(50), Number(r.prev_id_validaciontecnica) === 7 ? 'EN PROCESO' : r.prev_estado_ficha)
            .query('UPDATE App_Ma_FichaIngresoServicio_ENC SET id_validaciontecnica = @val, estado_ficha = @est WHERE id_fichaingresoservicio = @f AND id_validaciontecnica = 7');
        await new sql.Request(transaction).input('id', sql.Int, r.id_cancelacion).input('n', sql.NVarChar(150), nombre)
            .query('UPDATE App_Ma_Cancelacion SET deshecha_en = SYSUTCDATETIME(), deshecha_por = @n WHERE id_cancelacion = @id');
        const { default: fichaService } = await import('./ficha.service.js');
        await fichaService.logHistorial(transaction, {
            idFicha: r.ficha, idUsuario: Number(user?.id || user?.id_usuario) || 0, accion: 'CANCELACION_DESHECHA',
            estadoAnterior: 'CANCELADO', estadoNuevo: '', observacion: `Muestreo reactivado por ${nombre}.`,
        });
        await transaction.commit();
        fichaService.avisarVisitaCambiada(idAgenda);
        return { success: true };
    } catch (error) {
        try { await transaction.rollback(); } catch (_) { /* ya cerrada */ }
        throw error;
    }
};

// ── FoMa de una visita cancelada desde la oficina ──
// El documento (formulario tachado, sin firmas, con folio) lo arma y lo envía ADL SAMPLING (api-app-mam) con la clave de servicio; aquí solo se llama.
const LOTE = /^[0-9a-f-]{36}$/i;
const validarLote = (lote) => {
    if (!LOTE.test(String(lote || ''))) throw Object.assign(new Error('Cancelación no válida.'), { statusCode: 400 });
    return String(lote);
};
const llamarMam = async (ruta, { metodo = 'GET', cuerpo, binario = false } = {}) => {
    const baseUrl = process.env.APP_MAM_API_URL;
    if (!baseUrl || !process.env.INTERNAL_API_KEY) throw new Error('No está configurada la conexión con ADL SAMPLING (APP_MAM_API_URL / INTERNAL_API_KEY).');
    const r = await fetch(`${baseUrl}${ruta}`, {
        method: metodo,
        headers: { 'Content-Type': 'application/json', 'x-internal-key': process.env.INTERNAL_API_KEY },
        body: cuerpo ? JSON.stringify(cuerpo) : undefined,
        signal: AbortSignal.timeout(120000),
    });
    if (!r.ok) {
        const body = await r.json().catch(() => ({}));
        throw Object.assign(new Error(body.message || `ADL SAMPLING respondió HTTP ${r.status}`), { statusCode: [400, 404, 409].includes(r.status) ? r.status : 502 });
    }
    return binario ? Buffer.from(await r.arrayBuffer()) : r.json();
};

/** Si la cancelación necesita FoMa, si ya se generó (folio) y a quién se envió. */
export const estadoFomaCancelacion = (lote) => llamarMam(`/cancelaciones/interno/lote/${validarLote(lote)}`);

/** Genera el FoMa sin firmas y lo envía a los contactos del cliente (igual que el FoMa de un muestreo normal). */
export const generarFomaCancelacion = async (lote, user, { enviar = true } = {}) => {
    const r = await llamarMam(`/cancelaciones/interno/lote/${validarLote(lote)}/foma`, { metodo: 'POST', cuerpo: { enviar } });
    return r;
};

export const pdfFomaCancelacion = (lote) => llamarMam(`/cancelaciones/interno/lote/${validarLote(lote)}/pdf`, { binario: true });
