import sql from 'mssql';
import { getConnection } from '../config/database.js';

// Sede de cada muestreador (Técnicos). mae_muestreador no la tenía: se calcula con sus equipos — la sede donde tiene más
// equipos a cargo — y Gestión de Calidad puede asignarla a mano (columna mae_muestreador.sede, migración
// add_muestreador_sede.sql), por ejemplo a quien no tiene equipos o cuando la calculada no corresponde. La asignada manda.
// Se usa para saber si un préstamo de equipo es entre sedes distintas.

const error = (mensaje, statusCode = 400) => Object.assign(new Error(mensaje), { statusCode });

/**
 * Sede según los equipos: la que tiene más equipos. Empate entre las primeras → null (no se puede decidir; se asigna a
 * mano). `conteos`: [{ sede: 'PM', n: 37 }, …].
 */
export const sedeSegunEquipos = (conteos = []) => {
    const lista = conteos.filter((c) => c?.sede && Number(c.n) > 0).sort((a, b) => Number(b.n) - Number(a.n));
    if (!lista.length) return null;
    if (lista[1] && Number(lista[1].n) === Number(lista[0].n)) return null;
    return String(lista[0].sede).trim().toUpperCase();
};

/** Sede que rige: la asignada o, si no hay, la de sus equipos. { sede, origen: 'ASIGNADA' | 'EQUIPOS' | null }. */
export const sedeEfectiva = (asignada, conteos) => {
    if (asignada) return { sede: String(asignada).trim().toUpperCase(), origen: 'ASIGNADA' };
    const calc = sedeSegunEquipos(conteos);
    return { sede: calc, origen: calc ? 'EQUIPOS' : null };
};

const columnaExiste = async (pool) => !!(await pool.request().query("SELECT COL_LENGTH('mae_muestreador', 'sede') AS c")).recordset[0].c;

/** Sedes válidas (mae_lugaranalisis habilitadas, sin «EXTERNO»): [{ sigla, nombre }]. */
export const sedesValidas = async (pool) => (await pool.request().query(`
    SELECT RTRIM(sigla) AS sigla, nombre_lugaranalisis AS nombre FROM mae_lugaranalisis
    WHERE habilitado = 'S' AND sigla IS NOT NULL AND RTRIM(sigla) <> 'EX' ORDER BY id_lugaranalisis`)).recordset;

/** SQL (subconsulta JSON) con cuántos equipos tiene un muestreador en cada sede. `alias`: la tabla de muestreadores. */
export const sqlEquiposPorSede = (alias = 'mae_muestreador') => `(
    SELECT RTRIM(e.sede) AS sede, COUNT(*) AS n FROM mae_equipo e
    WHERE e.id_muestreador = ${alias}.id_muestreador AND e.sede IS NOT NULL AND RTRIM(e.sede) <> ''
    GROUP BY RTRIM(e.sede) FOR JSON PATH)`;

const parse = (json) => { try { return JSON.parse(json || '[]'); } catch { return []; } };

/** Completa filas de muestreadores que traen `equipos_por_sede_json` y `sede_asignada`: { sede, sede_origen, equipos_por_sede }. */
export const conSede = (fila, nombres = new Map()) => {
    const equipos = parse(fila.equipos_por_sede_json).map((c) => ({ sede: c.sede, n: Number(c.n) }));
    const { sede, origen } = sedeEfectiva(fila.sede_asignada, equipos);
    const { equipos_por_sede_json, ...resto } = fila;
    return { ...resto, sede, sede_nombre: sede ? (nombres.get(sede) || sede) : null, sede_origen: origen, equipos_por_sede: equipos };
};

const sedeMuestreadorService = {
    columnaExiste: async () => columnaExiste(await getConnection()),

    /** Nombres de las sedes por sigla (para mostrar «Puerto Montt» en vez de «PM»). */
    async nombres(pool) {
        return new Map((await sedesValidas(pool)).map((s) => [s.sigla, s.nombre]));
    },

    /** Sede de un muestreador: { sede, sede_nombre, sede_origen, equipos_por_sede }. */
    async deMuestreador(idMuestreador) {
        const pool = await getConnection();
        const col = await columnaExiste(pool);
        const fila = (await pool.request().input('id', sql.Numeric(10, 0), Number(idMuestreador) || 0).query(`
            SELECT id_muestreador, ${col ? 'sede' : 'NULL'} AS sede_asignada, ${sqlEquiposPorSede()} AS equipos_por_sede_json
            FROM mae_muestreador WHERE id_muestreador = @id`)).recordset[0];
        if (!fila) throw error('Muestreador no encontrado.', 404);
        return conSede(fila, await this.nombres(pool));
    },

    /** Asigna la sede a mano (`sede` = sigla) o vuelve a la automática según sus equipos (`sede` = null). */
    async asignar(idMuestreador, sede) {
        const pool = await getConnection();
        if (!(await columnaExiste(pool))) throw error('Falta ejecutar la migración add_muestreador_sede.sql para poder asignar sedes.', 503);
        let sigla = null;
        if (sede) {
            sigla = String(sede).trim().toUpperCase();
            if (!(await sedesValidas(pool)).some((s) => s.sigla === sigla)) throw error('La sede no es válida.');
        }
        const r = await pool.request().input('id', sql.Numeric(10, 0), Number(idMuestreador) || 0).input('s', sql.VarChar(2), sigla)
            .query('UPDATE mae_muestreador SET sede = @s WHERE id_muestreador = @id');
        if (!r.rowsAffected[0]) throw error('Muestreador no encontrado.', 404);
        return this.deMuestreador(idMuestreador);
    },
};

export default sedeMuestreadorService;
