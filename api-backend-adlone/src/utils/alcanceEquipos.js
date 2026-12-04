import sql from 'mssql';
import { getConnection } from '../config/database.js';
import logger from './logger.js';

// Alcance de equipos por usuario (migrations/add_alcance_equipos_usuario.sql).
//
// Un usuario con filas en rel_usuario_alcance_equipo solo ve y trabaja con los equipos de ese alcance; sin filas
// (el resto de la gente) no cambia nada. Cada fila es una de estas:
//   SEDE         valor = sigla de la sede (AY, VI…): todos los equipos de esa sede.
//   RESPONSABLE  valor = id_muestreador: los equipos a cargo de ese muestreador (p. ej. Base / Sede Villarrica).
//   MUESTREADOR  valor = id_muestreador del propio usuario: sus equipos y, además, con quién firma (es él).
//
// Un equipo entra si cumple cualquiera de las filas.

const TABLA = 'rel_usuario_alcance_equipo';
const TTL_MS = 60_000;

let tablaExiste = false;
let avisado = false;
const hayTabla = async (pool) => {
    if (tablaExiste) return true;
    const r = await pool.request().query(`SELECT OBJECT_ID('${TABLA}', 'U') AS id`);
    tablaExiste = !!r.recordset[0]?.id;
    if (!tablaExiste && !avisado) {
        avisado = true;
        logger.warn(`Falta ${TABLA} — ejecute migrations/add_alcance_equipos_usuario.sql`);
    }
    return tablaExiste;
};

const cache = new Map();
export const limpiarCacheAlcance = (idUsuario = null) => (idUsuario ? cache.delete(Number(idUsuario)) : cache.clear());

/** Arma el alcance a partir de las filas { tipo, valor }. Sin filas → null (sin restricción). */
export const alcanceDeFilas = (filas = []) => {
    if (!filas.length) return null;
    const sedes = new Set();
    const responsables = new Set();
    let muestreador = null;
    for (const f of filas) {
        const tipo = String(f.tipo || '').trim().toUpperCase();
        const valor = String(f.valor ?? '').trim();
        if (!valor) continue;
        if (tipo === 'SEDE') sedes.add(valor.toUpperCase());
        else if (tipo === 'RESPONSABLE' || tipo === 'MUESTREADOR') {
            const n = Number(valor);
            if (!Number.isInteger(n)) continue;
            responsables.add(n);
            if (tipo === 'MUESTREADOR') muestreador = n;
        }
    }
    return { sedes: [...sedes], responsables: [...responsables], muestreador };
};

/**
 * Alcance del usuario: null si ve todo; si no, { sedes, responsables, muestreador }.
 * Un usuario restringido sin ninguna fila válida queda con alcance vacío (no ve ningún equipo).
 */
export const alcanceDe = async (idUsuario) => {
    const id = Number(idUsuario);
    if (!id || id < 0) return null;
    const enCache = cache.get(id);
    if (enCache && Date.now() - enCache.t < TTL_MS) return enCache.alcance;
    const pool = await getConnection();
    if (!(await hayTabla(pool))) return null;
    const r = await pool.request().input('u', sql.Numeric(10, 0), id)
        .query(`SELECT tipo, valor FROM ${TABLA} WHERE id_usuario = @u`);
    const alcance = alcanceDeFilas(r.recordset);
    cache.set(id, { t: Date.now(), alcance });
    return alcance;
};

/** ¿El equipo ({ sede, id_muestreador }) está dentro del alcance? Sin alcance, siempre. */
export const equipoDentro = (alcance, equipo) => {
    if (!alcance) return true;
    if (!equipo) return false;
    const sede = String(equipo.sede ?? equipo.ubicacion ?? '').trim().toUpperCase();
    if (sede && alcance.sedes.includes(sede)) return true;
    return equipo.id_muestreador != null && alcance.responsables.includes(Number(equipo.id_muestreador));
};

/**
 * Condición SQL del alcance para el alias del equipo (agrega sus parámetros al request).
 * Sin alcance devuelve '1 = 1'; con alcance vacío, '1 = 0'.
 */
export const condicionAlcance = (alcance, request, alias = 'e', prefijo = 'alc') => {
    if (!alcance) return '1 = 1';
    const partes = [];
    if (alcance.sedes.length) {
        const marcas = alcance.sedes.map((s, i) => { request.input(`${prefijo}_s${i}`, sql.VarChar(10), s); return `@${prefijo}_s${i}`; });
        partes.push(`UPPER(LTRIM(RTRIM(${alias}.sede))) IN (${marcas.join(', ')})`);
    }
    if (alcance.responsables.length) {
        const marcas = alcance.responsables.map((m, i) => { request.input(`${prefijo}_r${i}`, sql.Numeric(10, 0), m); return `@${prefijo}_r${i}`; });
        partes.push(`${alias}.id_muestreador IN (${marcas.join(', ')})`);
    }
    return partes.length ? `(${partes.join(' OR ')})` : '1 = 0';
};

/** Para la pantalla: si el usuario está restringido y las sedes de los equipos de su alcance (para sus filtros). */
export const resumenAlcance = async (idUsuario) => {
    const alcance = await alcanceDe(idUsuario);
    if (!alcance) return { restringido: false, sedes: [], muestreador: null };
    const pool = await getConnection();
    const req = pool.request();
    const r = await req.query(`SELECT DISTINCT UPPER(LTRIM(RTRIM(e.sede))) AS sede FROM mae_equipo e
        WHERE e.sede IS NOT NULL AND LEN(LTRIM(RTRIM(e.sede))) > 0 AND ${condicionAlcance(alcance, req, 'e')}`);
    return { restringido: true, sedes: r.recordset.map((x) => x.sede).sort(), muestreador: alcance.muestreador };
};

export const errorFueraDeAlcance = (que = 'Este equipo') =>
    Object.assign(new Error(`${que} no está entre los equipos que tienes asignados`), { statusCode: 403, status: 403 });

/** Lanza 403 si el usuario tiene alcance y el equipo queda fuera (o no existe). */
export const exigirEquipoEnAlcance = async (idUsuario, idEquipo) => {
    const alcance = await alcanceDe(idUsuario);
    if (!alcance) return;
    const pool = await getConnection();
    const eq = (await pool.request().input('id', sql.Numeric(10, 0), Number(idEquipo))
        .query('SELECT sede, id_muestreador FROM mae_equipo WHERE id_equipo = @id')).recordset[0];
    if (!equipoDentro(alcance, eq)) throw errorFueraDeAlcance();
};
