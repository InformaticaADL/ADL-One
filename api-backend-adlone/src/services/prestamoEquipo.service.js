import sql from 'mssql';
import { getConnection } from '../config/database.js';
import logger from '../utils/logger.js';
import { equipoService } from './equipo.service.js';
import puestaMarchaService from './puestaMarcha.service.js';
import sedeMuestreadorService from './sedeMuestreador.service.js';

// Préstamo temporal de equipos (Medio Ambiente) — migración add_equipo_prestamo.sql.
//
//   1. Área Técnica pide el préstamo con la solicitud «Préstamo temporal de equipo» (equipo, muestreador que lo recibe,
//      días y motivo). Se revisa al crearla: equipo prestable, días dentro del máximo y sedes conocidas.
//   2. Gestión de Calidad la aprueba (ACEPTADA): recién ahí empieza el préstamo y el equipo pasa a quien lo recibe (deja de
//      aparecerle a su encargado). El plazo corre desde la aprobación.
//        · Misma sede: el equipo sigue como estaba (si estaba Operativo, se puede usar de inmediato).
//        · Sedes distintas: puesta en marcha obligatoria de quien lo recibe; el equipo queda Fuera de Servicio hasta que
//          él la rellene, Área Técnica la firme y Calidad dé el visto bueno.
//   3. Devolución: Área Técnica antes del plazo, o sola al vencer (scheduler). El equipo vuelve a su encargado original.
//        · Sedes distintas: puesta en marcha del encargado original; Fuera de Servicio hasta aprobarla.
//        · Misma sede: vuelve directo.
//      Si quien lo recibió no alcanzó a completar su puesta en marcha, esa se anula.
//
// El estado guardado es ACTIVO o DEVUELTO; lo que se muestra (en puesta en marcha, en préstamo, por cerrar…) se calcula con
// el estado de sus puestas en marcha (estadoVisible).

const T = 'mae_equipo_prestamo';
const CFG = 'cfg_equipo_prestamo';
// Máximo de días propio de cada tipo de equipo (migración add_equipo_prestamo_dias_por_tipo.sql).
const TIPO_CFG = 'cfg_equipo_prestamo_tipo';
/** Clave de un tipo de equipo: sin espacios de más y sin distinguir mayúsculas («Medidor de pH» = «MEDIDOR DE PH»). */
const claveTipo = (t) => String(t ?? '').trim().toUpperCase();
const tablaTipoExiste = async (pool) => !!(await pool.request().query(`SELECT OBJECT_ID('${TIPO_CFG}', 'U') AS t`)).recordset[0].t;
const TPM = 'mae_puesta_marcha';
const DIAS_POR_DEFECTO = 5;
export const FORM_TYPE = 'PRESTAMO_EQUIPO';

const error = (mensaje, statusCode = 400) => Object.assign(new Error(mensaje), { statusCode });
const texto = (v, max) => String(v ?? '').trim().slice(0, max);
const fechaCorta = (d = new Date()) => d.toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Santiago' });

const tablasExisten = async (pool) => {
    const r = (await pool.request().query(`SELECT OBJECT_ID('${T}', 'U') AS t, OBJECT_ID('${CFG}', 'U') AS c`)).recordset[0];
    return !!r.t && !!r.c;
};
const exigirTablas = async (pool) => {
    if (!(await tablasExisten(pool))) throw error('Falta ejecutar la migración add_equipo_prestamo.sql para usar los préstamos de equipos.', 503);
};

/** ¿Es una solicitud de préstamo? (por el formulario con que se creó). */
export const esSolicitudPrestamo = (datos) => (datos?._form_type || '') === FORM_TYPE;

/**
 * Lo que se muestra de un préstamo según su estado y el de sus puestas en marcha:
 *   EN_PUESTA_MARCHA   activo, entre sedes, con la puesta en marcha de quien lo recibe sin aprobar;
 *   EN_PRESTAMO        activo y habilitado para quien lo recibe;
 *   DEVUELTO_PM        devuelto entre sedes, esperando la puesta en marcha del encargado original;
 *   FINALIZADO         devuelto y cerrado.
 */
export const estadoVisible = (p) => {
    if (p.estado === 'ACTIVO') return p.entre_sedes && p.estado_pm_inicio !== 'APROBADA' ? 'EN_PUESTA_MARCHA' : 'EN_PRESTAMO';
    return p.entre_sedes && p.id_pm_devolucion && p.estado_pm_devolucion !== 'APROBADA' ? 'DEVUELTO_PM' : 'FINALIZADO';
};

/** Fecha de vencimiento: `dias` días después de `inicio`. */
export const vencimiento = (inicio, dias) => new Date(new Date(inicio).getTime() + Number(dias) * 24 * 60 * 60 * 1000);

/** Días de préstamo válidos (entero de 1 al máximo) o error. */
export const validarDias = (dias, maximo) => {
    const n = Number(dias);
    if (!Number.isInteger(n) || n < 1) throw error('Indique por cuántos días se presta el equipo (al menos 1).');
    if (n > maximo) throw error(`El préstamo puede ser de hasta ${maximo} día${maximo === 1 ? '' : 's'}.`);
    return n;
};

const equipoDe = async (pool, idEquipo) => (await pool.request().input('id', sql.Numeric(10, 0), Number(idEquipo) || 0).query(`
    SELECT e.id_equipo, RTRIM(e.codigo) AS codigo, e.nombre, RTRIM(e.sede) AS sede, e.Estado AS estado_equipo, e.id_muestreador, e.tipoequipo,
           m.nombre_muestreador AS responsable
    FROM mae_equipo e LEFT JOIN mae_muestreador m ON m.id_muestreador = e.id_muestreador
    WHERE e.id_equipo = @id`)).recordset[0] || null;

const muestreadorDe = async (pool, id) => (await pool.request().input('id', sql.Numeric(10, 0), Number(id) || 0)
    .query('SELECT id_muestreador, nombre_muestreador, habilitado FROM mae_muestreador WHERE id_muestreador = @id')).recordset[0] || null;

const activoDe = async (pool, idEquipo) => (await pool.request().input('id', sql.Numeric(10, 0), Number(idEquipo))
    .query(`SELECT TOP 1 id_prestamo, nombre_destino, CONVERT(VARCHAR(16), fecha_vencimiento, 120) AS fecha_vencimiento FROM ${T} WHERE id_equipo = @id AND estado = 'ACTIVO'`)).recordset[0] || null;

const SELECT_PRESTAMO = `
    SELECT p.*, CONVERT(VARCHAR(16), p.fecha_inicio, 120) AS f_inicio, CONVERT(VARCHAR(16), p.fecha_vencimiento, 120) AS f_vencimiento,
           CONVERT(VARCHAR(16), p.fecha_devolucion, 120) AS f_devolucion, pi.estado AS estado_pm_inicio, pd.estado AS estado_pm_devolucion,
           ua.usuario AS aprobado_por, us.usuario AS solicitado_por, ud.usuario AS devuelto_por,
           e.Estado AS estado_equipo_actual, RTRIM(e.codigo) AS codigo_actual
    FROM ${T} p
    LEFT JOIN ${TPM} pi ON pi.id_puesta_marcha = p.id_pm_inicio
    LEFT JOIN ${TPM} pd ON pd.id_puesta_marcha = p.id_pm_devolucion
    LEFT JOIN mae_usuario ua ON ua.id_usuario = p.id_usuario_aprueba
    LEFT JOIN mae_usuario us ON us.id_usuario = p.id_usuario_solicita
    LEFT JOIN mae_usuario ud ON ud.id_usuario = p.id_usuario_devuelve
    LEFT JOIN mae_equipo e ON e.id_equipo = p.id_equipo`;

// Fechas como texto «aaaa-mm-dd hh:mi» en hora del servidor de la base (con useUTC el Date se correría de zona).
const publico = ({ f_inicio, f_vencimiento, f_devolucion, fecha_creacion, ...p }) => ({
    ...p, fecha_inicio: f_inicio, fecha_vencimiento: f_vencimiento, fecha_devolucion: f_devolucion,
    entre_sedes: !!p.entre_sedes, estado_visible: estadoVisible({ ...p, entre_sedes: !!p.entre_sedes }),
});

const prestamoEquipoService = {
    tablasExisten: async () => tablasExisten(await getConnection()),

    /** Máximo de días por defecto (para los tipos de equipo que no tienen uno propio). */
    async diasMaximo(pool = null) {
        const p = pool || await getConnection();
        if (!(await tablasExisten(p))) return DIAS_POR_DEFECTO;
        return (await p.request().query(`SELECT dias_maximo FROM ${CFG} WHERE id = 1`)).recordset[0]?.dias_maximo ?? DIAS_POR_DEFECTO;
    },

    /** Máximo de días para un tipo de equipo: el propio del tipo o, si no tiene, el por defecto. */
    async diasMaximoDe(pool, tipo) {
        const p = pool || await getConnection();
        const base = await this.diasMaximo(p);
        const clave = claveTipo(tipo);
        if (!clave || !(await tablaTipoExiste(p))) return base;
        const r = (await p.request().input('t', sql.VarChar(50), clave)
            .query(`SELECT dias_maximo FROM ${TIPO_CFG} WHERE tipo_clave = @t`)).recordset[0];
        return r?.dias_maximo ?? base;
    },

    /** Tipos de equipo con sus equipos y su máximo de días (propio o por defecto), para configurarlos. */
    async tiposConMaximo(pool = null) {
        const p = pool || await getConnection();
        const base = await this.diasMaximo(p);
        const filas = (await p.request().query(`
            SELECT UPPER(LTRIM(RTRIM(e.tipoequipo))) AS tipo, COUNT(*) AS equipos
            FROM mae_equipo e
            WHERE ISNULL(LTRIM(RTRIM(e.tipoequipo)), '') <> '' AND ISNULL(e.Estado, '') NOT LIKE '%baja%'
            GROUP BY UPPER(LTRIM(RTRIM(e.tipoequipo)))
            ORDER BY UPPER(LTRIM(RTRIM(e.tipoequipo)))`)).recordset;
        const propios = (await tablaTipoExiste(p))
            ? (await p.request().query(`SELECT tipo_clave, dias_maximo FROM ${TIPO_CFG}`)).recordset : [];
        const mapa = new Map(propios.map((c) => [c.tipo_clave, c.dias_maximo]));
        // Prefijos de código de los equipos de cada tipo (MPA, PHP…), para buscar por código: MPA.02/MA.PM → MPA.
        const codigos = (await p.request().query(`
            SELECT UPPER(LTRIM(RTRIM(e.tipoequipo))) AS tipo, UPPER(LTRIM(RTRIM(e.codigo))) AS codigo
            FROM mae_equipo e
            WHERE ISNULL(LTRIM(RTRIM(e.tipoequipo)), '') <> '' AND ISNULL(e.Estado, '') NOT LIKE '%baja%'`)).recordset;
        const prefijosDe = new Map();
        for (const c of codigos) {
            const m = /^([^./s]+)/.exec(String(c.codigo || ''));
            if (!m) continue;
            if (!prefijosDe.has(c.tipo)) prefijosDe.set(c.tipo, new Set());
            prefijosDe.get(c.tipo).add(m[1]);
        }
        return filas.map((f) => ({
            tipo: f.tipo, equipos: f.equipos, dias_maximo: mapa.get(f.tipo) ?? base, propio: mapa.has(f.tipo),
            prefijos: [...(prefijosDe.get(f.tipo) || [])].sort(),
        }));
    },

    /**
     * Gestión de Calidad cambia el máximo de días de un tipo de equipo (1 a 60). Sin `tipo`, cambia el por defecto.
     * Los préstamos ya aprobados mantienen sus días.
     */
    async guardarDiasMaximo(tipo, dias, idUsuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const n = Number(dias);
        if (!Number.isInteger(n) || n < 1 || n > 60) throw error('El máximo debe ser un número de días entre 1 y 60.');
        const clave = claveTipo(tipo);
        if (!clave) {
            await pool.request().input('d', sql.Int, n).input('u', sql.Numeric(10, 0), idUsuario || null).query(`
                IF EXISTS (SELECT 1 FROM ${CFG} WHERE id = 1)
                    UPDATE ${CFG} SET dias_maximo = @d, id_usuario = @u, fecha_modificacion = GETDATE() WHERE id = 1
                ELSE INSERT INTO ${CFG} (id, dias_maximo, id_usuario) VALUES (1, @d, @u)`);
            return { dias_maximo: n, tipo: null };
        }
        if (!(await tablaTipoExiste(pool))) {
            throw error('Falta ejecutar la migración add_equipo_prestamo_dias_por_tipo.sql para tener un máximo por tipo de equipo.', 503);
        }
        const existe = (await pool.request().input('t', sql.VarChar(50), clave).query(`
            SELECT TOP 1 1 AS x FROM mae_equipo WHERE UPPER(LTRIM(RTRIM(tipoequipo))) = @t`)).recordset.length;
        if (!existe) throw error('Ese tipo de equipo no existe.', 404);
        await pool.request().input('t', sql.VarChar(50), clave).input('d', sql.Int, n).input('u', sql.Numeric(10, 0), idUsuario || null).query(`
            IF EXISTS (SELECT 1 FROM ${TIPO_CFG} WHERE tipo_clave = @t)
                UPDATE ${TIPO_CFG} SET dias_maximo = @d, id_usuario = @u, fecha_modificacion = GETDATE() WHERE tipo_clave = @t
            ELSE INSERT INTO ${TIPO_CFG} (tipo_clave, dias_maximo, id_usuario) VALUES (@t, @d, @u)`);
        return { dias_maximo: n, tipo: clave };
    },

    /**
     * Lo que muestra el formulario al elegir equipo y muestreador: sede y encargado del equipo, sede de quien lo recibe, si
     * es entre sedes (pide puesta en marcha) y el máximo de días. `idDestino` es opcional.
     */
    async revisar(idEquipo, idDestino = null) {
        const pool = await getConnection();
        const eq = idEquipo ? await equipoDe(pool, idEquipo) : null;
        if (idEquipo && !eq) throw error('Equipo no encontrado.', 404);
        const nombres = await sedeMuestreadorService.nombres(pool);
        const destino = idDestino ? await sedeMuestreadorService.deMuestreador(idDestino) : null;
        const activo = eq && (await tablasExisten(pool)) ? await activoDe(pool, eq.id_equipo) : null;
        const sedeEq = eq?.sede || null;
        return {
            dias_maximo: await this.diasMaximoDe(pool, eq?.tipoequipo),
            equipo: eq && {
                id_equipo: eq.id_equipo, codigo: eq.codigo, nombre: eq.nombre, estado_equipo: eq.estado_equipo,
                sede: sedeEq, sede_nombre: sedeEq ? (nombres.get(sedeEq) || sedeEq) : null,
                id_responsable: eq.id_muestreador || null, responsable: eq.responsable || null, tipo: eq.tipoequipo || null,
                prestamo_activo: activo ? { id_prestamo: activo.id_prestamo, a: activo.nombre_destino, vence: activo.fecha_vencimiento } : null,
            },
            destino: destino && { sede: destino.sede, sede_nombre: destino.sede_nombre, sede_origen: destino.sede_origen },
            entre_sedes: !!(sedeEq && destino?.sede && sedeEq !== destino.sede),
        };
    },

    /** Revisa una solicitud de préstamo (al crearla y al aprobarla). Devuelve lo necesario para iniciarlo. */
    async validarSolicitud(datos) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const idEquipo = Number(datos?.id_equipo) || null;
        const idDestino = Number(datos?.id_muestreador_destino) || null;
        if (!idEquipo) throw error('Elija el equipo que se presta.');
        if (!idDestino) throw error('Elija el muestreador que recibe el equipo.');
        if (String(datos?.motivo ?? '').trim().length < 15) throw error('El motivo debe tener al menos 15 letras.');
        const eq = await equipoDe(pool, idEquipo);
        if (!eq) throw error('El equipo no existe.', 404);
        if (/baja/i.test(eq.estado_equipo || '')) throw error(`El equipo ${eq.codigo} está dado de baja.`);
        const activo = await activoDe(pool, idEquipo);
        if (activo) throw error(`El equipo ${eq.codigo} ya está prestado a ${activo.nombre_destino} (préstamo N° ${activo.id_prestamo}).`, 409);
        if (Number(eq.id_muestreador) === idDestino) throw error(`El equipo ${eq.codigo} ya está a cargo de ese muestreador.`);
        const dest = await muestreadorDe(pool, idDestino);
        if (!dest) throw error('El muestreador que recibe no existe.', 404);
        if (dest.habilitado === 'N') throw error(`${dest.nombre_muestreador} está deshabilitado.`);
        const dias = validarDias(datos?.dias, await this.diasMaximoDe(pool, eq.tipoequipo));
        if (!eq.sede) throw error(`El equipo ${eq.codigo} no tiene sede registrada: asígnela en el inventario antes de prestarlo.`);
        const sedeDest = await sedeMuestreadorService.deMuestreador(idDestino);
        if (!sedeDest.sede) throw error(`${dest.nombre_muestreador} no tiene sede: asígnela en Técnicos (Asignar sede) para saber si el préstamo pide puesta en marcha.`);
        const original = eq.id_muestreador ? await sedeMuestreadorService.deMuestreador(eq.id_muestreador).catch(() => null) : null;
        return { eq, dest, dias, sedeDestino: sedeDest.sede, sedeOriginal: original?.sede || null, entreSedes: eq.sede !== sedeDest.sede };
    },

    /**
     * Gestión de Calidad aprobó la solicitud: empieza el préstamo. Se llama ANTES de marcarla aceptada; si falla, la
     * solicitud no cambia. `usuario`: { id, name }. Devuelve el préstamo.
     */
    async iniciarDesdeSolicitud(idSolicitud, usuario, observacion = '') {
        const pool = await getConnection();
        await exigirTablas(pool);
        const s = (await pool.request().input('id', sql.Numeric(10, 0), Number(idSolicitud)).query(`
            SELECT id_solicitud, id_solicitante, datos_json, observaciones FROM mae_solicitud WHERE id_solicitud = @id`)).recordset[0];
        if (!s) throw error('Solicitud no encontrada.', 404);
        let datos = {};
        try { datos = JSON.parse(s.datos_json || '{}'); } catch { datos = {}; }
        if (!esSolicitudPrestamo(datos)) throw error('La solicitud no es un préstamo de equipo.');
        const ya = (await pool.request().input('s', sql.Numeric(10, 0), Number(idSolicitud))
            .query(`SELECT TOP 1 id_prestamo FROM ${T} WHERE id_solicitud = @s`)).recordset[0];
        if (ya) return this.obtener(ya.id_prestamo);

        const v = await this.validarSolicitud(datos);
        const inicio = new Date();
        const vence = vencimiento(inicio, v.dias);
        const motivo = texto(datos.motivo || s.observaciones, 1000) || null;
        const r = await pool.request()
            .input('sol', sql.Numeric(10, 0), Number(idSolicitud))
            .input('eq', sql.Numeric(10, 0), v.eq.id_equipo)
            .input('cod', sql.VarChar(100), texto(v.eq.codigo, 100))
            .input('nom', sql.NVarChar(200), texto(v.eq.nombre, 200))
            .input('sedeEq', sql.VarChar(10), v.eq.sede)
            .input('estPrev', sql.VarChar(50), texto(v.eq.estado_equipo, 50) || null)
            .input('orig', sql.Numeric(10, 0), v.eq.id_muestreador || null)
            .input('nomOrig', sql.NVarChar(150), texto(v.eq.responsable, 150) || null)
            .input('sedeOrig', sql.VarChar(10), v.sedeOriginal)
            .input('dest', sql.Numeric(10, 0), v.dest.id_muestreador)
            .input('nomDest', sql.NVarChar(150), texto(v.dest.nombre_muestreador, 150))
            .input('sedeDest', sql.VarChar(10), v.sedeDestino)
            .input('entre', sql.Bit, v.entreSedes ? 1 : 0)
            .input('dias', sql.Int, v.dias)
            .input('mot', sql.NVarChar(1000), motivo)
            .input('obsA', sql.NVarChar(1000), texto(observacion, 1000) || null)
            .input('uSol', sql.Numeric(10, 0), s.id_solicitante || null)
            .input('uApr', sql.Numeric(10, 0), usuario?.id || null)
            .query(`INSERT INTO ${T} (id_solicitud, id_equipo, codigo_equipo, nombre_equipo, sede_equipo, estado_equipo_previo,
                        id_muestreador_original, nombre_original, sede_original, id_muestreador_destino, nombre_destino, sede_destino,
                        entre_sedes, dias, motivo, observacion_aprobacion, estado, fecha_inicio, fecha_vencimiento, id_usuario_solicita, id_usuario_aprueba)
                    OUTPUT INSERTED.id_prestamo
                    VALUES (@sol, @eq, @cod, @nom, @sedeEq, @estPrev, @orig, @nomOrig, @sedeOrig, @dest, @nomDest, @sedeDest,
                        @entre, @dias, @mot, @obsA, 'ACTIVO', GETDATE(), DATEADD(DAY, @dias, GETDATE()), @uSol, @uApr)`);
        const id = r.recordset[0].id_prestamo;

        // El equipo pasa a quien lo recibe (a su encargado deja de aparecerle). Queda en el historial del equipo.
        const nota = `${fechaCorta(inicio)} Préstamo temporal N° ${id} (solicitud #${idSolicitud}): de ${v.eq.responsable || 'sin encargado'} a ${v.dest.nombre_muestreador} por ${v.dias} día${v.dias === 1 ? '' : 's'}, hasta el ${fechaCorta(vence)}.${v.entreSedes ? ` Entre sedes (${v.eq.sede} → ${v.sedeDestino}): requiere puesta en marcha.` : ''}${motivo ? ` Motivo: ${motivo}` : ''}`;
        try {
            await equipoService.updateEquipo(v.eq.id_equipo, { id_muestreador: v.dest.id_muestreador, observacion_agregada: nota }, usuario?.id || null);
            if (v.entreSedes) {
                const idPm = await puestaMarchaService.crearPorTraspaso({
                    idEquipo: v.eq.id_equipo, muestreador: v.dest.nombre_muestreador, idMuestreador: v.dest.id_muestreador,
                    creador: { id: usuario?.id, name: usuario?.name }, detalle: `préstamo temporal N° ${id}`,
                });
                if (idPm) await pool.request().input('id', sql.Int, id).input('pm', sql.Int, idPm).query(`UPDATE ${T} SET id_pm_inicio = @pm WHERE id_prestamo = @id`);
            }
        } catch (e) {
            // Sin el equipo movido el préstamo no existe: se borra y la solicitud queda como estaba.
            logger.error(`Préstamo ${id}: no se pudo mover el equipo ${v.eq.codigo}:`, e);
            await pool.request().input('id', sql.Int, id).query(`DELETE FROM ${T} WHERE id_prestamo = @id`).catch(() => {});
            throw error(`No se pudo iniciar el préstamo: ${e.message}`, e.statusCode || 500);
        }
        logger.info(`Préstamo ${id}: ${v.eq.codigo} de ${v.eq.responsable} a ${v.dest.nombre_muestreador} por ${v.dias} días${v.entreSedes ? ' (entre sedes, con puesta en marcha)' : ''}.`);
        return this.obtener(id);
    },

    /**
     * Devolución: el equipo vuelve a su encargado original. `automatica` = venció el plazo (sin usuario). Entre sedes, se
     * pide la puesta en marcha del encargado original; si quien lo recibió no completó la suya, se anula.
     */
    async devolver(idPrestamo, { observacion = '', automatica = false } = {}, usuario = null) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const p = (await pool.request().input('id', sql.Int, Number(idPrestamo) || 0).query(`${SELECT_PRESTAMO} WHERE p.id_prestamo = @id`)).recordset[0];
        if (!p) throw error('Préstamo no encontrado.', 404);
        if (p.estado !== 'ACTIVO') throw error('Este préstamo ya fue devuelto.', 409);
        const obs = texto(observacion, 1000);
        if (!automatica && obs.length < 3) throw error('Escriba una observación de la devolución.');
        const ahora = new Date();
        // Se marca primero (solo si sigue activo): así dos devoluciones a la vez no mueven el equipo dos veces.
        const upd = await pool.request()
            .input('id', sql.Int, p.id_prestamo)
            .input('t', sql.VarChar(12), automatica ? 'AUTOMATICA' : 'ANTICIPADA')
            .input('o', sql.NVarChar(1000), obs || (automatica ? `Devolución automática: se cumplieron los ${p.dias} días del préstamo.` : null))
            .input('u', sql.Numeric(10, 0), automatica ? null : (usuario?.id || null))
            .query(`UPDATE ${T} SET estado = 'DEVUELTO', fecha_devolucion = GETDATE(), tipo_devolucion = @t, observacion_devolucion = @o, id_usuario_devuelve = @u
                    WHERE id_prestamo = @id AND estado = 'ACTIVO'`);
        if (!upd.rowsAffected[0]) throw error('Este préstamo ya fue devuelto.', 409);

        const quien = automatica ? { id: p.id_usuario_aprueba, name: 'ADL One (devolución automática)' } : usuario;
        const motivoPm = `Préstamo temporal N° ${p.id_prestamo} devuelto${automatica ? ' automáticamente al vencer' : ''} antes de completar la puesta en marcha.`;
        if (p.id_pm_inicio && p.estado_pm_inicio !== 'APROBADA') await puestaMarchaService.anularPorPrestamo(p.id_pm_inicio, motivoPm, quien).catch((e) => logger.warn(`Préstamo ${p.id_prestamo}: ${e.message}`));

        const nota = `${fechaCorta(ahora)} Fin del préstamo temporal N° ${p.id_prestamo}: ${automatica ? `devolución automática al cumplirse ${p.dias} día${p.dias === 1 ? '' : 's'}` : 'devuelto antes del plazo'}; el equipo vuelve a ${p.nombre_original || 'su encargado'}.${p.entre_sedes ? ' Entre sedes: requiere puesta en marcha de su encargado.' : ''}${obs ? ` ${obs}` : ''}`;
        try {
            await equipoService.updateEquipo(Number(p.id_equipo), { id_muestreador: p.id_muestreador_original || 0, observacion_agregada: nota }, quien?.id || null);
            if (p.entre_sedes) {
                const idPm = await puestaMarchaService.crearPorTraspaso({
                    idEquipo: p.id_equipo, muestreador: p.nombre_original, idMuestreador: p.id_muestreador_original,
                    creador: { id: quien?.id, name: quien?.name }, detalle: `vuelve del préstamo temporal N° ${p.id_prestamo}`,
                });
                if (idPm) await pool.request().input('id', sql.Int, p.id_prestamo).input('pm', sql.Int, idPm).query(`UPDATE ${T} SET id_pm_devolucion = @pm WHERE id_prestamo = @id`);
            }
        } catch (e) {
            // El préstamo queda devuelto (ya venció o lo pidió Área Técnica); lo que falló se ve en el log para corregirlo a mano.
            logger.error(`Préstamo ${p.id_prestamo}: devuelto, pero no se pudo actualizar el equipo ${p.codigo_equipo}:`, e);
            throw error(`El préstamo quedó devuelto, pero no se pudo actualizar el equipo: ${e.message}. Revíselo en el inventario.`, 500);
        }
        logger.info(`Préstamo ${p.id_prestamo} devuelto (${automatica ? 'automático' : 'anticipado'}): ${p.codigo_equipo} vuelve a ${p.nombre_original}.`);
        return this.obtener(p.id_prestamo);
    },

    /** Devuelve solos los préstamos vencidos (scheduler). Devuelve cuántos devolvió. */
    async devolverVencidos() {
        const pool = await getConnection();
        if (!(await tablasExisten(pool))) return 0;
        const vencidos = (await pool.request().query(`SELECT id_prestamo FROM ${T} WHERE estado = 'ACTIVO' AND fecha_vencimiento <= GETDATE()`)).recordset;
        let n = 0;
        for (const v of vencidos) {
            try { await this.devolver(v.id_prestamo, { automatica: true }); n++; }
            catch (e) { logger.error(`Préstamo ${v.id_prestamo}: no se pudo devolver al vencer: ${e.message}`); }
        }
        return n;
    },

    async obtener(id) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const p = (await pool.request().input('id', sql.Int, Number(id) || 0).query(`${SELECT_PRESTAMO} WHERE p.id_prestamo = @id`)).recordset[0];
        if (!p) throw error('Préstamo no encontrado.', 404);
        return publico(p);
    },

    /** Registro de préstamos (más recientes primero), con el máximo de días configurado. */
    async listar() {
        const pool = await getConnection();
        if (!(await tablasExisten(pool))) return { disponible: false, dias_maximo: DIAS_POR_DEFECTO, tipos: [], prestamos: [] };
        const filas = (await pool.request().query(`${SELECT_PRESTAMO} ORDER BY p.fecha_inicio DESC, p.id_prestamo DESC`)).recordset;
        return { disponible: true, dias_maximo: await this.diasMaximo(pool), tipos: await this.tiposConMaximo(pool), prestamos: filas.map(publico) };
    },
};

export default prestamoEquipoService;
