import sql from 'mssql';
import { getConnection } from '../config/database.js';
import logger from '../utils/logger.js';
import verificacionTemperaturaService from './verificacionTemperatura.service.js';
import auditService from './audit.service.js';
import { firmaDeMuestreador } from './firmaMuestreador.js';
import { aceptacionEnAppActiva } from './fichaFirmaRecibe.js';

// La verificación de temperatura (OI-FoGe-39) enviada a firma, vista y firmada por su muestreador desde ADL SAMPLING con su firma registrada.
// Si ve un error la devuelve a borrador con una explicación. Usa el mismo interruptor que las fichas de entrega (FIRMA_EQUIPO_EN_APP=1).

const TABLA = 'mae_verificacion_temperatura';
const error = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

/** La ficha, solo si es de este muestreador y está enviada a firma (o ya firmada, para volver a verla). */
export const revisarPropia = (ficha, idMuestreador) => {
    if (!ficha || Number(ficha.id_muestreador) !== Number(idMuestreador) || !['PENDIENTE_FIRMA', 'FIRMADA'].includes(ficha.estado)) {
        throw error('No tiene esta verificación por firmar.', 404);
    }
    return ficha;
};

export const resumenParaLaApp = (v) => ({
    id_verificacion: v.id_verificacion,
    codigo_equipo: v.codigo_equipo,
    nombre_equipo: v.nombre_equipo,
    fecha_verificacion: v.fecha_verificacion,
    enviada_por: v.responsable_nombre || null,
    cumple: v.calculo.cumple,
    errores: [0, 15, 30].map((rango) => ({ rango, error: v.calculo.rangos[rango]?.promedio ?? null })),
    observacion: v.observacion || null,
});

export const historialDeVerificacion = (v) => ({
    id_verificacion: v.id_verificacion,
    id_equipo: v.id_equipo,
    codigo_equipo: v.codigo_equipo,
    nombre_equipo: v.nombre_equipo,
    estado: 'COMPLETO',
    motivo: null,
    fecha: v.fecha_firma,
    puede_ver: true,
    pasos: [
        ...(v.fecha_envio ? [{ texto: 'Enviado', nombre: v.enviada_por || null, estado: 'HECHO', fecha: v.fecha_envio }] : []),
        { texto: 'Firma del muestreador', nombre: v.nombre, estado: 'HECHO', fecha: v.fecha_firma },
    ],
});

const leerPropia = async (id, idMuestreador) => {
    const pool = await getConnection();
    const ficha = (await pool.request().input('id', sql.Int, Number(id)).query(`SELECT * FROM ${TABLA} WHERE id_verificacion = @id`)).recordset[0];
    return { pool, ficha: revisarPropia(ficha, idMuestreador) };
};

/** Quien la envió a firma (o quien la preparó): recibe el aviso y es el usuario del registro de auditoría. */
const idDeQuienEnvio = (ficha) => Number(ficha.id_usuario_envio_firma || ficha.id_usuario_responsable || ficha.id_usuario_crea) || null;

const registrar = (ficha, evento, descripcion, datos) => {
    const idUsuario = idDeQuienEnvio(ficha);
    if (!idUsuario) return;
    auditService.log({
        usuario_id: idUsuario,
        area_key: 'gestion-calidad',
        modulo_nombre: 'Verificación de Temperatura',
        evento_tipo: evento,
        entidad_nombre: TABLA,
        entidad_id: ficha.id_verificacion,
        descripcion_humana: `${descripcion} — ${ficha.codigo_equipo}`.slice(0, 500),
        datos_anteriores: { estado: 'PENDIENTE_FIRMA' },
        datos_nuevos: datos,
    }).catch(() => { /* ya registrado por audit.service */ });
};

/** Aviso en ADL ONE a quien la envió a firma. Si falla no se pierde la firma. */
const avisarAQuienEnvio = async (ficha, titulo, mensaje) => {
    const idUsuario = idDeQuienEnvio(ficha);
    if (!idUsuario) return;
    try {
        const { default: uns } = await import('./uns.service.js');
        await uns.sendWebNotification(idUsuario, titulo, mensaje, 'INFO');
    } catch (e) {
        logger.warn(`Verificación T° ${ficha.id_verificacion}: no se pudo avisar al usuario ${idUsuario}: ${e.message}`);
    }
};

const nombreDe = async (pool, idMuestreador) => (await pool.request().input('m', sql.Numeric(10, 0), Number(idMuestreador))
    .query('SELECT RTRIM(nombre_muestreador) AS nombre FROM mae_muestreador WHERE id_muestreador = @m')).recordset[0]?.nombre || 'El muestreador';

const verificacionTemperaturaMuestreadorService = {
    async tieneFirma(idMuestreador) {
        return !!(await firmaDeMuestreador(await getConnection(), idMuestreador));
    },

    /** Las que este muestreador tiene por firmar. Si algo falla aquí, la app igual muestra las fichas de entrega. */
    async pendientes(idMuestreador) {
        if (!aceptacionEnAppActiva()) return [];
        try {
            const pool = await getConnection();
            if (!(await pool.request().query(`SELECT OBJECT_ID('${TABLA}', 'U') AS id`)).recordset[0]?.id) return [];
            const r = await pool.request().input('m', sql.Numeric(10, 0), Number(idMuestreador))
                .query(`SELECT id_verificacion FROM ${TABLA} WHERE estado = 'PENDIENTE_FIRMA' AND id_muestreador = @m ORDER BY fecha_verificacion DESC, id_verificacion DESC`);
            const lista = [];
            for (const x of r.recordset) lista.push(resumenParaLaApp(await verificacionTemperaturaService.obtener(x.id_verificacion)));
            return lista;
        } catch (e) {
            logger.error(`No se pudieron leer las verificaciones de temperatura por firmar del muestreador ${idMuestreador}:`, e);
            return [];
        }
    },

    /** Las que este muestreador ya firmó, con la misma forma que el historial de fichas de entrega. */
    async historial(idMuestreador) {
        try {
            const pool = await getConnection();
            if (!(await pool.request().query(`SELECT OBJECT_ID('${TABLA}', 'U') AS id`)).recordset[0]?.id) return [];
            const r = await pool.request().input('m', sql.Numeric(10, 0), Number(idMuestreador)).query(`
                SELECT TOP 100 v.id_verificacion, v.id_equipo, v.codigo_equipo, v.nombre_equipo, RTRIM(m.nombre_muestreador) AS nombre,
                       CONVERT(varchar(16), v.fecha_envio_firma, 120) AS fecha_envio, CONVERT(varchar(16), v.fecha_firma, 120) AS fecha_firma,
                       (SELECT TOP 1 ISNULL(NULLIF(LTRIM(RTRIM(u.usuario)), ''), u.nombre_usuario) FROM mae_usuario u WHERE u.id_usuario = v.id_usuario_envio_firma) AS enviada_por
                FROM ${TABLA} v JOIN mae_muestreador m ON m.id_muestreador = v.id_muestreador
                WHERE v.estado IN ('FIRMADA', 'PENDIENTE_VOBO') AND v.id_muestreador = @m ORDER BY v.fecha_firma DESC, v.id_verificacion DESC`);
            return r.recordset.map(historialDeVerificacion);
        } catch (e) {
            logger.error(`No se pudo leer el historial de verificaciones del muestreador ${idMuestreador}:`, e);
            return [];
        }
    },

    async pdf(id, idMuestreador) {
        await leerPropia(id, idMuestreador);
        return verificacionTemperaturaService.pdf(id);
    },

    async firmar(id, idMuestreador) {
        const { pool, ficha } = await leerPropia(id, idMuestreador);
        if (ficha.estado === 'FIRMADA') return { firmada: true }; // reintento tras perder la respuesta
        const firma = await firmaDeMuestreador(pool, idMuestreador);
        if (!firma) throw error('Aún no tiene una firma registrada. Regístrela y vuelva a firmar.', 422);
        await verificacionTemperaturaService.firmar(id, null, { id_muestreador: Number(idMuestreador), firma: firma.imagen });
        const nombre = await nombreDe(pool, idMuestreador);
        registrar(ficha, 'FIRMA_DESDE_SAMPLING', `${nombre} la firmó desde ADL SAMPLING`, { estado: 'FIRMADA', id_muestreador: Number(idMuestreador) });
        await avisarAQuienEnvio(ficha, 'Verificación de temperatura firmada', `${nombre} firmó desde ADL SAMPLING la verificación de ${ficha.codigo_equipo}.`);
        return { firmada: true };
    },

    /** El muestreador ve algo mal: vuelve a borrador y quien la envió recibe la explicación. */
    async observar(id, idMuestreador, motivo = '') {
        const m = String(motivo || '').trim().slice(0, 250);
        if (m.length < 5) throw error('Escriba qué está mal en la verificación.');
        const { pool, ficha } = await leerPropia(id, idMuestreador);
        if (ficha.estado !== 'PENDIENTE_FIRMA') throw error('Esta verificación ya fue firmada.', 409);
        await verificacionTemperaturaService.volverBorrador(id, null);
        const nombre = await nombreDe(pool, idMuestreador);
        registrar(ficha, 'OBSERVADA_POR_MUESTREADOR', `${nombre} la devolvió desde ADL SAMPLING: ${m}`, { estado: 'BORRADOR', motivo: m });
        await avisarAQuienEnvio(ficha, 'Verificación de temperatura devuelta',
            `${nombre} no firmó la verificación de ${ficha.codigo_equipo} y volvió a borrador: ${m}`);
        return { devuelta: true };
    },
};

export default verificacionTemperaturaMuestreadorService;
