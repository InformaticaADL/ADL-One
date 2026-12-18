import sql from 'mssql';
import { getConnection } from '../config/database.js';
import logger from '../utils/logger.js';
import auditService from './audit.service.js';
import firmaDigitalService from './firmaDigital.service.js';
import gcDocumentosService from './gcDocumentos.service.js';
import revisionDocumentalService from './revisionDocumental.service.js';
import { equipoService } from './equipo.service.js';
import { PERMISOS_GC, puedeGc } from '../utils/permisosCalidad.js';
import { pdfCaudal } from './fichasEquipo.pdf.js';
import { calcularCaudal, lecturasValidas, MIN_LECTURAS } from '../utils/verificacionCaudal.calc.js';
import { calcularSiguiente } from '../utils/reglasControlEquipo.js';
import { hoyChile } from '../utils/fechaChile.js';
import { avisarUsuario, avisarPermiso, PERMISO_AREA_TECNICA } from '../utils/avisosCalidad.js';

// Formulario OI-FoGe-30 «Verificación Intermedia Sonda Caudal» (migrations/add_verificacion_caudal.sql).
//
// Se verifica una sonda de caudal contra un equipo de referencia (molinete): se anotan el caudal de referencia y las
// lecturas de la sonda (hasta 10); el sistema calcula el promedio, el % de desviación y el índice (caudal menor / caudal
// mayor) con su grado de correlación, y se acepta un índice > 0,90 (±10 %). Queda en BORRADOR mientras se llena; con
// el V°B° queda FIRMADA y se aplica al equipo:
//   · cumple    → última verificación = fecha; siguiente = fecha próxima (según el control de fechas del equipo:
//                 contrastación semestral, o trimestral si así está definido); la vigencia se extiende.
//   · no cumple → el equipo pasa a Fuera de Servicio hasta corregirse y verificarse de nuevo.
// En ambos casos queda una línea en el historial del equipo y el PDF firmado en el Archivo de Fichas.

const TABLA = 'mae_verificacion_caudal';
const error = (mensaje, statusCode = 400) => Object.assign(new Error(mensaje), { statusCode });
// Hoy según la hora de Chile (no UTC): ver utils/fechaChile.js.
const hoyYmd = () => hoyChile();
const esFecha = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const dmy = (ymd) => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}` : '');
const dmyCorto = (ymd) => `${ymd.slice(8, 10)}.${ymd.slice(5, 7)}.${ymd.slice(2, 4)}`;
const texto = (v, max) => String(v ?? '').trim().slice(0, max);
const num = (v) => (v === null || v === undefined || v === '' ? null : Number(String(v).replace(',', '.')));
const fmt = (n, d = 2) => (n === null || n === undefined ? '' : Number(n).toLocaleString('es-CL', { maximumFractionDigits: d }));
const esImagen = (f) => /^data:image\/(png|jpeg);base64,/.test(String(f || '')) && String(f).length <= 900_000;
export const UNIDADES = ['L/s', 'm³/h'];

/** La línea que queda en el historial del equipo al firmar la verificación. */
export const lineaHistorialCaudal = (v) => {
    const r = `${v.cumple ? 'Cumple' : 'NO CUMPLE'}`;
    const datos = `Caudal referencia ${fmt(v.caudal_referencia, 4)} ${v.unidad || ''} (${v.equipo_referencia || 'equipo de referencia'}), promedio sonda ${fmt(v.caudal_promedio, 3)} ${v.unidad || ''}, desviación ${fmt(v.desviacion_pct)} %, índice ${fmt(v.indice, 3)} (${v.grado})`;
    return `${dmyCorto(v.fecha_verificacion)} Verificación intermedia de caudal (OI-FoGe-30, N° ${v.id_verificacion}): ${r}. ${datos.replace(/\s+/g, ' ').trim()}.`
        + (v.cumple ? '' : ' Equipo pasa a Fuera de Servicio hasta su corrección y nueva verificación.');
};

/** Aviso por la Notificación Unificada (UNS); si falla, solo queda en el log. */
const notificar = async (idUsuario, titulo, mensaje, idVerificacion) => {
    try {
        const { default: uns } = await import('./uns.service.js');
        await uns.sendWebNotification(idUsuario, titulo, mensaje, 'INFO', idVerificacion, 'VerificacionCaudal');
    } catch (e) {
        logger.warn(`Verificación de caudal: no se pudo avisar al usuario ${idUsuario}: ${e.message}`);
    }
};

/** Avisa a quienes dan el V°B° (permiso GC_CAUDAL_VOBO por su rol). No bloquea la respuesta. */
const avisarVobo = (titulo, mensaje, idVerificacion, excepto = null) => {
    (async () => {
        const pool = await getConnection();
        const r = await pool.request().input('c', sql.VarChar(100), PERMISOS_GC.VOBO_CAUDAL).query(`
            SELECT DISTINCT u.id_usuario
            FROM mae_usuario u
            JOIN rel_usuario_rol ur ON ur.id_usuario = u.id_usuario
            JOIN rel_rol_permiso rp ON rp.id_rol = ur.id_rol
            JOIN mae_permiso pe ON pe.id_permiso = rp.id_permiso
            WHERE pe.codigo = @c AND u.habilitado = 'S'`);
        for (const u of r.recordset) {
            if (excepto && Number(u.id_usuario) === Number(excepto)) continue;
            await notificar(Number(u.id_usuario), titulo, mensaje, idVerificacion);
        }
    })().catch((e) => logger.warn(`Verificación de caudal ${idVerificacion}: no se pudo avisar a Gestión de Calidad: ${e.message}`));
};

// Rechazo de Gestión de Calidad (migrations/add_vobo_calidad_verificaciones.sql). Sin esas columnas no se puede rechazar.
let columnasRechazoExisten = false;
const hayColumnasRechazo = async (pool) => {
    if (columnasRechazoExisten) return true;
    const r = await pool.request().query(`SELECT COL_LENGTH('${TABLA}', 'id_verificacion_origen') AS c`);
    columnasRechazoExisten = !!r.recordset[0]?.c;
    return columnasRechazoExisten;
};
/** Rechazo de esta verificación (motivo, quién y la nueva que la reemplaza) y, si es nueva, el de la rechazada. */
const datosRechazo = async (pool, id) => {
    if (!(await hayColumnasRechazo(pool))) return {};
    const r = (await pool.request().input('id', sql.Int, Number(id)).query(`
        SELECT v.motivo_rechazo, v.nombre_rechazo, v.fecha_rechazo, v.id_verificacion_origen,
               (SELECT TOP 1 n.id_verificacion FROM ${TABLA} n WHERE n.id_verificacion_origen = v.id_verificacion ORDER BY n.id_verificacion DESC) AS id_verificacion_nueva,
               o.motivo_rechazo AS origen_motivo, o.nombre_rechazo AS origen_nombre, o.fecha_rechazo AS origen_fecha
        FROM ${TABLA} v LEFT JOIN ${TABLA} o ON o.id_verificacion = v.id_verificacion_origen
        WHERE v.id_verificacion = @id`)).recordset[0] || {};
    return {
        motivo_rechazo: r.motivo_rechazo || null,
        nombre_rechazo: r.nombre_rechazo || null,
        fecha_rechazo: r.fecha_rechazo || null,
        id_verificacion_nueva: r.id_verificacion_nueva || null,
        rechazo_anterior: r.id_verificacion_origen
            ? { id_verificacion: r.id_verificacion_origen, motivo: r.origen_motivo, nombre: r.origen_nombre, fecha: r.origen_fecha }
            : null,
    };
};

/** Lo mínimo para enviar al V°B° (y para firmarlo). */
const exigirCompleta = (p) => {
    if (!p.equipo_referencia) throw error('Falta el equipo de referencia.');
    if (p.caudal_referencia === null || p.lecturas.length < MIN_LECTURAS) throw error(`Faltan datos: el caudal de referencia y al menos ${MIN_LECTURAS} lecturas de la sonda.`);
};

const exigirTabla = async (pool) => {
    const r = await pool.request().query(`SELECT OBJECT_ID('${TABLA}', 'U') AS t`);
    if (!r.recordset[0].t) throw error('Falta ejecutar la migración add_verificacion_caudal.sql para usar la verificación de caudal.', 503);
};


const auditar = (usuario, evento, v, descripcion) => auditService.log({
    usuario_id: usuario?.id ? Number(usuario.id) : null, area_key: 'calidad', modulo_nombre: 'Verificación Caudal', evento_tipo: evento,
    entidad_nombre: TABLA, entidad_id: v.id_verificacion, descripcion_humana: `${v.codigo_equipo || ''}: ${descripcion}`.slice(0, 500),
});

const COLUMNAS = `v.id_verificacion, v.id_equipo, v.codigo_equipo, v.nombre_equipo, v.sede,
    CONVERT(VARCHAR(10), v.fecha_verificacion, 23) AS fecha_verificacion, CONVERT(VARCHAR(10), v.fecha_proxima, 23) AS fecha_proxima,
    v.id_equipo_referencia, v.equipo_referencia, v.caudal_referencia, v.unidad, v.lecturas, v.caudal_promedio, v.desviacion_pct,
    v.indice, v.grado, v.cumple, v.observacion, v.estado, v.firma_vobo, v.nombre_vobo, v.id_usuario_vobo, v.fecha_firma,
    v.motivo_anulacion, v.id_usuario_crea, v.nombre_crea, v.fecha_creacion`;

// Para la lista: la firma del V°B° (imagen en base64) no viaja, solo si existe (la lista usa solo `firmada`).
// `cargar` sigue trayendo la imagen completa porque el PDF la dibuja.
const COLUMNAS_LISTA = COLUMNAS.replace('v.firma_vobo,', 'CAST(CASE WHEN DATALENGTH(v.firma_vobo) > 0 THEN 1 ELSE 0 END AS BIT) AS firma_vobo,');

const leerLecturas =(j) => { try { return lecturasValidas(JSON.parse(j || '[]')); } catch { return []; } };

const publica = (v) => ({
    id_verificacion: v.id_verificacion,
    id_equipo: Number(v.id_equipo),
    codigo_equipo: v.codigo_equipo,
    nombre_equipo: v.nombre_equipo,
    sede: v.sede,
    fecha_verificacion: v.fecha_verificacion,
    fecha_proxima: v.fecha_proxima,
    id_equipo_referencia: v.id_equipo_referencia ? Number(v.id_equipo_referencia) : null,
    equipo_referencia: v.equipo_referencia,
    caudal_referencia: num(v.caudal_referencia),
    unidad: v.unidad,
    lecturas: leerLecturas(v.lecturas),
    caudal_promedio: num(v.caudal_promedio),
    desviacion_pct: num(v.desviacion_pct),
    indice: num(v.indice),
    grado: v.grado,
    cumple: v.cumple === null || v.cumple === undefined ? null : !!v.cumple,
    observacion: v.observacion,
    estado: v.estado,
    firmada: !!v.firma_vobo,
    nombre_vobo: v.nombre_vobo,
    fecha_firma: v.fecha_firma,
    motivo_anulacion: v.motivo_anulacion,
    nombre_crea: v.nombre_crea,
    fecha_creacion: v.fecha_creacion,
});

const cargar = async (pool, id) => {
    const r = await pool.request().input('id', sql.Int, Number(id)).query(`SELECT ${COLUMNAS} FROM ${TABLA} v WHERE v.id_verificacion = @id`);
    if (!r.recordset[0]) throw error('Verificación no encontrada.', 404);
    return r.recordset[0];
};

const sondaDe = async (pool, idEquipo) => {
    const e = (await pool.request().input('id', sql.Int, Number(idEquipo)).query(`
        SELECT id_equipo, codigo, nombre, tipoequipo, sede, Estado AS estado_equipo, modalidad_control
        FROM mae_equipo WHERE id_equipo = @id`)).recordset[0];
    if (!e) throw error('Equipo no encontrado.', 404);
    if (!/caudal/i.test(`${e.tipoequipo} ${e.nombre}`)) throw error(`${e.codigo} no es una sonda de caudal.`);
    if (/baja/i.test(String(e.estado_equipo || ''))) throw error(`${e.codigo} está dado de baja: no corresponde verificarlo.`, 409);
    return e;
};

/** Datos del formulario con el resultado calculado (para guardar y para la vista previa). */
const armar = async (pool, body, eq) => {
    const fecha = esFecha(body.fecha_verificacion) ? body.fecha_verificacion : '';
    const lecturas = lecturasValidas(body.lecturas);
    const calc = calcularCaudal({ caudal_referencia: body.caudal_referencia, lecturas });
    let referencia = texto(body.equipo_referencia, 200);
    let idRef = null;
    if (body.id_equipo_referencia) {
        const r = (await pool.request().input('id', sql.Int, Number(body.id_equipo_referencia)).query('SELECT id_equipo, codigo, tipoequipo FROM mae_equipo WHERE id_equipo = @id')).recordset[0];
        if (r) { idRef = Number(r.id_equipo); referencia = `${r.tipoequipo} ${r.codigo}`; }
    }
    // Próxima verificación: la que se indicó, o la que da el control de fechas del equipo (semestral por defecto).
    const proxima = esFecha(body.fecha_proxima) ? body.fecha_proxima
        : (fecha ? calcularSiguiente(fecha, eq?.modalidad_control || 'CONTRASTACION_SEMESTRAL') : '');
    return {
        fecha_verificacion: fecha,
        fecha_proxima: proxima || null,
        id_equipo_referencia: idRef,
        equipo_referencia: referencia || null,
        caudal_referencia: num(body.caudal_referencia),
        unidad: UNIDADES.includes(body.unidad) ? body.unidad : 'L/s',
        lecturas,
        caudal_promedio: calc.promedio,
        desviacion_pct: calc.desviacion,
        indice: calc.indice,
        grado: calc.grado,
        cumple: calc.cumple,
        completa: calc.completa,
        observacion: texto(body.observacion, 1000) || null,
    };
};

const verificacionCaudalService = {
    async listar({ estado, q, id_equipo } = {}) {
        const pool = await getConnection();
        await exigirTabla(pool);
        const req = pool.request();
        const where = ['1 = 1'];
        if (estado) { req.input('est', sql.VarChar(15), String(estado)); where.push('v.estado = @est'); }
        if (id_equipo) { req.input('eq', sql.Numeric(10, 0), Number(id_equipo)); where.push('v.id_equipo = @eq'); }
        if (q) { req.input('q', sql.NVarChar(200), `%${String(q).trim()}%`); where.push('(v.codigo_equipo LIKE @q OR v.nombre_equipo LIKE @q OR v.equipo_referencia LIKE @q)'); }
        const r = await req.query(`SELECT ${COLUMNAS_LISTA} FROM ${TABLA} v WHERE ${where.join(' AND ')} ORDER BY v.fecha_verificacion DESC, v.id_verificacion DESC`);
        return r.recordset.map(publica);
    },

    /** Sondas de caudal que se pueden verificar (no las dadas de baja), con su próxima verificación. */
    async elegibles() {
        const pool = await getConnection();
        const r = await pool.request().query(`
            SELECT id_equipo, codigo, nombre, sede, Estado AS estado_equipo, modalidad_control,
                   CONVERT(VARCHAR(10), Ultima_verificacion, 23) AS ultima_verificacion,
                   CONVERT(VARCHAR(10), Siguiente_verificacion, 23) AS siguiente_verificacion
            FROM mae_equipo
            WHERE (tipoequipo LIKE '%caudal%' OR nombre LIKE '%caudal%') AND ISNULL(Estado, '') NOT LIKE '%baja%'
            ORDER BY sede, codigo`);
        return r.recordset;
    },

    /** Equipos de referencia: molinetes (no dados de baja). */
    async referencias() {
        const pool = await getConnection();
        const r = await pool.request().query(`
            SELECT id_equipo, codigo, nombre, tipoequipo, sede FROM mae_equipo
            WHERE (tipoequipo LIKE '%molinete%' OR nombre LIKE '%molinete%') AND ISNULL(Estado, '') NOT LIKE '%baja%'
            ORDER BY codigo`);
        return r.recordset;
    },

    async obtener(id, usuario = null) {
        const pool = await getConnection();
        await exigirTabla(pool);
        const v = publica(await cargar(pool, id));
        // El V°B° se asigna por permiso en Configurar rol / permisos.
        // Flujo: Área Técnica la llena (Borrador) y la envía; Gestión de Calidad da el V°B° firmando (Pendiente V°B° → Firmada)
        // o la rechaza con motivo (Rechazada → se crea otra en borrador para corregirla).
        const vobo = v.estado === 'PENDIENTE_VOBO' && (await puedeGc(pool, usuario?.id, PERMISOS_GC.VOBO_CAUDAL));
        return {
            ...v,
            ...(await datosRechazo(pool, id)),
            puede_enviar: v.estado === 'BORRADOR',
            puede_firmar: vobo,
            puede_rechazar: vobo && (await hayColumnasRechazo(pool)),
        };
    },

    /**
     * Gestión de Calidad rechaza la verificación en vez de dar el V°B°, con motivo: queda RECHAZADA (el equipo no
     * cambia) y se crea otra en borrador con lo mismo, para que el Área Técnica la corrija y la vuelva a enviar.
     * Avisa a quien la creó y al Área Técnica.
     */
    async rechazar(id, motivo, usuario) {
        const pool = await getConnection();
        await exigirTabla(pool);
        if (!(await hayColumnasRechazo(pool))) throw error('Falta ejecutar la migración add_vobo_calidad_verificaciones.sql', 503);
        const v = await cargar(pool, id);
        if (v.estado !== 'PENDIENTE_VOBO') throw error('Solo se puede rechazar una verificación que espera el V°B° de Gestión de Calidad.', 409);
        if (!(await puedeGc(pool, usuario?.id, PERMISOS_GC.VOBO_CAUDAL))) throw error('El rechazo de la verificación de caudal lo hace Gestión de Calidad.', 403);
        const m = texto(motivo, 1000);
        if (!m || m.length < 3) throw error('Indique el motivo del rechazo.');
        const nombre = texto(usuario?.name, 150) || null;

        let idNueva = null;
        const tx = new sql.Transaction(pool);
        try {
            await tx.begin();
            const r = await new sql.Request(tx).input('id', sql.Int, Number(id)).input('m', sql.NVarChar(1000), m)
                .input('u', sql.Numeric(10, 0), Number(usuario.id)).input('n', sql.NVarChar(150), nombre)
                .query(`UPDATE ${TABLA} SET estado = 'RECHAZADA', motivo_rechazo = @m, id_usuario_rechazo = @u, nombre_rechazo = @n,
                            fecha_rechazo = GETDATE(), fecha_modificacion = GETDATE()
                        WHERE id_verificacion = @id AND estado = 'PENDIENTE_VOBO'`);
            if (!r.rowsAffected[0]) throw error('La verificación cambió de estado; ábrala de nuevo.', 409);
            const nueva = await new sql.Request(tx).input('id', sql.Int, Number(id)).query(`
                INSERT INTO ${TABLA} (id_equipo, codigo_equipo, nombre_equipo, sede, fecha_verificacion, fecha_proxima,
                    id_equipo_referencia, equipo_referencia, caudal_referencia, unidad, lecturas, caudal_promedio, desviacion_pct,
                    indice, grado, cumple, observacion, estado, id_usuario_crea, nombre_crea, id_verificacion_origen)
                OUTPUT INSERTED.id_verificacion
                SELECT id_equipo, codigo_equipo, nombre_equipo, sede, fecha_verificacion, fecha_proxima,
                    id_equipo_referencia, equipo_referencia, caudal_referencia, unidad, lecturas, caudal_promedio, desviacion_pct,
                    indice, grado, cumple, observacion, 'BORRADOR', id_usuario_crea, nombre_crea, id_verificacion
                FROM ${TABLA} WHERE id_verificacion = @id`);
            idNueva = nueva.recordset[0].id_verificacion;
            await tx.commit();
        } catch (e) {
            try { await tx.rollback(); } catch { /* ya revertida */ }
            throw e;
        }

        auditar(usuario, 'RECHAZO', v, `Rechazada por ${nombre || 'Gestión de Calidad'}: ${m}. Nueva N° ${idNueva} en borrador.`);
        const msg = `${nombre || 'Gestión de Calidad'} rechazó la verificación de caudal de ${v.codigo_equipo || v.nombre_equipo}. `
            + `Motivo: ${m.slice(0, 300)}. Se creó la N° ${idNueva} en borrador para corregirla.`;
        avisarUsuario(v.id_usuario_crea, 'Verificación de caudal rechazada', msg, idNueva, 'VerificacionCaudal', usuario?.id);
        avisarPermiso(PERMISO_AREA_TECNICA, 'Verificación de caudal rechazada', msg, idNueva, 'VerificacionCaudal', { excepto: usuario?.id });
        return { id_verificacion: Number(id), id_verificacion_nueva: idNueva };
    },

    /** Área Técnica envía la verificación completa al V°B° de Gestión de Calidad: deja de poder editarse y Calidad recibe el aviso. */
    async enviarAVobo(id, usuario) {
        const pool = await getConnection();
        await exigirTabla(pool);
        const v = await cargar(pool, id);
        if (v.estado !== 'BORRADOR') throw error(v.estado === 'PENDIENTE_VOBO' ? 'Ya está enviada al V°B° de Gestión de Calidad.' : 'La verificación ya está firmada o anulada.', 409);
        exigirCompleta(publica(v));
        const upd = await pool.request().input('id', sql.Int, Number(id))
            .query(`UPDATE ${TABLA} SET estado = 'PENDIENTE_VOBO', fecha_modificacion = GETDATE() WHERE id_verificacion = @id AND estado = 'BORRADOR'`);
        if (!upd.rowsAffected[0]) throw error('La verificación cambió mientras la enviaba; ábrala de nuevo.', 409);
        auditar(usuario, 'ENVIO_VOBO', v, `Enviada al V°B° de Gestión de Calidad por ${usuario?.name || ''}`);
        avisarVobo('Verificación de caudal por firmar',
            `${texto(usuario?.name, 150) || 'Alguien'} envió la verificación de caudal de ${v.codigo_equipo || v.nombre_equipo} (${dmy(v.fecha_verificacion)}) para su V°B°.`,
            Number(id), usuario?.id);
        return this.obtener(id, usuario);
    },

    async crear(body = {}, usuario) {
        const pool = await getConnection();
        await exigirTabla(pool);
        const eq = await sondaDe(pool, body.id_equipo);
        const d = await armar(pool, body, eq);
        if (!d.fecha_verificacion) throw error('Indique la fecha de la verificación.');
        if (d.fecha_verificacion > hoyYmd()) throw error('La fecha de la verificación no puede ser futura.');
        const r = await this._guardar(pool, null, { ...d, eq }, usuario);
        auditar(usuario, 'CREACION', { id_verificacion: r, codigo_equipo: eq.codigo }, `Verificación de caudal registrada (${dmy(d.fecha_verificacion)})`);
        return this.obtener(r, usuario);
    },

    async actualizar(id, body = {}, usuario) {
        const pool = await getConnection();
        await exigirTabla(pool);
        const v = await cargar(pool, id);
        if (v.estado !== 'BORRADOR') throw error('Solo se puede editar una verificación en borrador.', 409);
        const eq = await sondaDe(pool, v.id_equipo);
        const d = await armar(pool, body, eq);
        if (!d.fecha_verificacion || d.fecha_verificacion > hoyYmd()) throw error('La fecha de la verificación no es válida.');
        await this._guardar(pool, Number(id), { ...d, eq }, usuario);
        return this.obtener(id, usuario);
    },

    async _guardar(pool, id, d, usuario) {
        const req = pool.request()
            .input('fv', sql.Date, d.fecha_verificacion)
            .input('fp', sql.Date, d.fecha_proxima)
            .input('ir', sql.Numeric(10, 0), d.id_equipo_referencia)
            .input('er', sql.NVarChar(200), d.equipo_referencia)
            .input('cr', sql.Decimal(12, 4), d.caudal_referencia)
            .input('un', sql.VarChar(20), d.unidad)
            .input('lec', sql.NVarChar(500), JSON.stringify(d.lecturas))
            .input('cp', sql.Decimal(12, 4), d.caudal_promedio)
            .input('dp', sql.Decimal(8, 2), d.desviacion_pct)
            .input('ix', sql.Decimal(6, 3), d.indice)
            .input('gr', sql.VarChar(20), d.grado)
            .input('cu', sql.Bit, d.cumple === null ? null : d.cumple ? 1 : 0)
            .input('ob', sql.NVarChar(1000), d.observacion);
        if (id) {
            await req.input('id', sql.Int, id).query(`UPDATE ${TABLA} SET fecha_verificacion = @fv, fecha_proxima = @fp, id_equipo_referencia = @ir,
                equipo_referencia = @er, caudal_referencia = @cr, unidad = @un, lecturas = @lec, caudal_promedio = @cp, desviacion_pct = @dp,
                indice = @ix, grado = @gr, cumple = @cu, observacion = @ob, fecha_modificacion = GETDATE() WHERE id_verificacion = @id AND estado = 'BORRADOR'`);
            return id;
        }
        const r = await req
            .input('eq', sql.Numeric(10, 0), Number(d.eq.id_equipo))
            .input('cod', sql.VarChar(100), texto(d.eq.codigo, 100))
            .input('nom', sql.NVarChar(200), texto(d.eq.nombre, 200))
            .input('sede', sql.VarChar(10), texto(d.eq.sede, 10) || null)
            .input('u', sql.Numeric(10, 0), Number(usuario.id))
            .input('unom', sql.NVarChar(150), texto(usuario.name, 150) || null)
            .query(`INSERT INTO ${TABLA} (id_equipo, codigo_equipo, nombre_equipo, sede, fecha_verificacion, fecha_proxima, id_equipo_referencia,
                        equipo_referencia, caudal_referencia, unidad, lecturas, caudal_promedio, desviacion_pct, indice, grado, cumple, observacion,
                        id_usuario_crea, nombre_crea)
                    OUTPUT INSERTED.id_verificacion
                    VALUES (@eq, @cod, @nom, @sede, @fv, @fp, @ir, @er, @cr, @un, @lec, @cp, @dp, @ix, @gr, @cu, @ob, @u, @unom)`);
        return r.recordset[0].id_verificacion;
    },

    /**
     * V°B°: firma quien tiene el rol de Gestión de Calidad o de Medio Ambiente (Técnica, Coordinación, Gerencia Técnica).
     * Exige la verificación completa; la aplica al equipo y guarda el PDF firmado en el Archivo de Fichas.
     */
    async firmar(id, body = {}, usuario) {
        const pool = await getConnection();
        await exigirTabla(pool);
        const v = await cargar(pool, id);
        if (v.estado === 'BORRADOR') throw error('Primero Área Técnica debe enviarla al V°B° de Gestión de Calidad.', 409);
        if (v.estado !== 'PENDIENTE_VOBO') throw error('La verificación ya está firmada o anulada.', 409);
        if (!(await puedeGc(pool, usuario?.id, PERMISOS_GC.VOBO_CAUDAL))) throw error('El V°B° de la verificación de caudal lo da Gestión de Calidad.', 403);
        const p = publica(v);
        exigirCompleta(p);
        let imagen = '';
        if (body.usar_registrada) imagen = (await firmaDigitalService.vigente('USUARIO', usuario.id))?.imagen || '';
        else if (esImagen(body.imagen)) imagen = body.imagen;
        if (!imagen) throw error(body.usar_registrada ? 'No tiene una firma registrada en su perfil.' : 'Firme para dar el V°B°.');

        const upd = await pool.request().input('id', sql.Int, Number(id)).input('f', sql.NVarChar(sql.MAX), imagen)
            .input('n', sql.NVarChar(150), texto(usuario.name, 150) || null).input('u', sql.Numeric(10, 0), Number(usuario.id))
            .query(`UPDATE ${TABLA} SET estado = 'FIRMADA', firma_vobo = @f, nombre_vobo = @n, id_usuario_vobo = @u, fecha_firma = GETDATE(),
                        fecha_modificacion = GETDATE() WHERE id_verificacion = @id AND estado = 'PENDIENTE_VOBO'`);
        if (!upd.rowsAffected[0]) throw error('La verificación cambió mientras firmaba; ábrala de nuevo.', 409);
        auditar(usuario, 'FIRMA', v, `V°B° de ${usuario.name || ''}: ${p.cumple ? 'cumple' : 'no cumple'}`);
        if (v.id_usuario_crea && Number(v.id_usuario_crea) !== Number(usuario.id)) {
            await notificar(Number(v.id_usuario_crea), 'Verificación de caudal con V°B°',
                `${usuario.name || 'Gestión de Calidad'} dio el V°B° a la verificación de caudal de ${v.codigo_equipo || v.nombre_equipo}: ${p.cumple ? 'cumple' : 'no cumple'}.`, Number(id));
        }

        // Aplicar al equipo.
        try {
            const eq = (await pool.request().input('id', sql.Int, Number(v.id_equipo)).query('SELECT Estado FROM mae_equipo WHERE id_equipo = @id')).recordset[0];
            const payload = { ultima_verificacion: p.fecha_verificacion, observacion_agregada: lineaHistorialCaudal(p) };
            if (p.cumple) {
                if (p.fecha_proxima) {
                    payload.siguiente_verificacion = p.fecha_proxima;
                    if (p.fecha_proxima >= hoyYmd()) payload.vigencia = p.fecha_proxima;
                }
            } else if (!/baja/i.test(String(eq?.Estado || ''))) {
                payload.estado_equipo = 'Fuera de Servicio';
            }
            await equipoService.updateEquipo(Number(v.id_equipo), payload, Number(usuario.id));
        } catch (e) {
            logger.error(`Verificación de caudal ${id} firmada, pero no se pudo aplicar al equipo:`, e);
        }
        // PDF firmado al Archivo de Fichas.
        try {
            const pdf = await this.pdf(id);
            const eq = (await pool.request().input('id', sql.Int, Number(v.id_equipo)).query('SELECT id_equipo, codigo, nombre, sede FROM mae_equipo WHERE id_equipo = @id')).recordset[0];
            await gcDocumentosService.guardarFichaEquipo({
                tipo: 'caudal', equipo: eq || { id_equipo: v.id_equipo, codigo: v.codigo_equipo, nombre: v.nombre_equipo, sede: v.sede },
                anio: Number(p.fecha_verificacion.slice(0, 4)), ...pdf,
                datos: { origen: 'VERIFICACION_CAUDAL', id_verificacion: Number(id) }, usuario,
                firmas: [{ rol: 'VALIDA', tipo_firmante: 'USUARIO', id_firmante: Number(usuario.id), nombre_firmante: usuario.name || null, cargo: 'V°B°', modo: body.usar_registrada ? 'GUARDADA' : 'EN_EL_MOMENTO', id_firma: null }],
            });
        } catch (e) {
            logger.error(`Verificación de caudal ${id} firmada, pero no se pudo guardar en el Archivo de Fichas:`, e);
        }
        return this.obtener(id, usuario);
    },

    async anular(id, motivo, usuario) {
        const pool = await getConnection();
        await exigirTabla(pool);
        const v = await cargar(pool, id);
        if (!['BORRADOR', 'PENDIENTE_VOBO'].includes(v.estado)) throw error('Solo se puede anular una verificación sin V°B° (la firmada ya se aplicó al equipo).', 409);
        const m = texto(motivo, 300);
        if (!m) throw error('Indique el motivo de la anulación.');
        await pool.request().input('id', sql.Int, Number(id)).input('m', sql.NVarChar(300), m)
            .query(`UPDATE ${TABLA} SET estado = 'ANULADA', motivo_anulacion = @m, fecha_modificacion = GETDATE() WHERE id_verificacion = @id`);
        auditar(usuario, 'ANULACION', v, `Anulada: ${m}`);
        return this.obtener(id, usuario);
    },

    /**
     * Firmada: el PDF que se guardó en el Archivo al firmarla, para que no cambie si después se actualiza el encabezado
     * en Revisión documental; si no hay copia, se arma con el encabezado que regía el día de la firma.
     */
    async pdf(id) {
        const pool = await getConnection();
        await exigirTabla(pool);
        const v = await cargar(pool, id);
        let fechaEncabezado = null;
        if (v.estado === 'FIRMADA') {
            const guardado = await gcDocumentosService.pdfDeOrigen('VERIFICACION_CAUDAL', 'id_verificacion', Number(id)).catch(() => null);
            if (guardado) return guardado;
            fechaEncabezado = v.fecha_firma ? new Date(v.fecha_firma).toISOString().slice(0, 10) : null;
        }
        const buffer = await pdfCaudal({
            ...publica(v), codigo: v.codigo_equipo, nombre: v.nombre_equipo, firma_vobo: v.firma_vobo,
            encabezado: await revisionDocumentalService.encabezado('OI-FoGe-30', { fecha: fechaEncabezado }),
        });
        return { buffer, nombre: `OI-FoGe-30 ${String(v.codigo_equipo || v.id_verificacion).replace(/[\\/:*?"<>|]+/g, '-')}.pdf` };
    },

    /** El formulario como quedaría con lo que se lleva llenado (no guarda nada). */
    async vistaPrevia(body = {}) {
        const pool = await getConnection();
        let eq = null;
        if (body.id_equipo) {
            eq = (await pool.request().input('id', sql.Int, Number(body.id_equipo)).query('SELECT codigo, nombre, sede, modalidad_control FROM mae_equipo WHERE id_equipo = @id')).recordset[0] || null;
        }
        const d = await armar(pool, body, eq);
        const buffer = await pdfCaudal({ ...d, codigo: eq?.codigo || '', nombre: eq?.nombre || '', sede: eq?.sede || '', encabezado: await revisionDocumentalService.encabezado('OI-FoGe-30') });
        return { buffer };
    },
};

export default verificacionCaudalService;
