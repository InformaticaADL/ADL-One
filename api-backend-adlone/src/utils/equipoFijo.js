import sql from 'mssql';
import logger from './logger.js';

// Equipos «fijos»: los que quedan instalados en el punto durante una compuesta (ocupados hasta el retiro). Los portátiles
// se pueden usar en varios puntos de la misma visita en ADL SAMPLING. Se define por TIPO en el catálogo
// (mae_equipo_catalogo.es_fijo, migrations/2026-12-14-es-fijo-por-tipo.sql) y se copia a cada equipo (mae_equipo.es_fijo)
// al crearlo, al editarlo y al cambiar el tipo en el catálogo: en el equipo no se marca a mano.
// mae_equipo.es_fijo vale 1 por defecto, así que nunca se debe insertar un equipo sin este dato.

// Respaldo si el tipo no está en el catálogo o aún no corre la migración.
const TIPOS_FIJOS = ['MUESTREADOR AUTOMATICO', 'SONDA CAUDAL', 'SONDA PH/TEMPERATURA', 'BATERIA', 'POWER PACK', 'FILTRO', 'PEDESTAL'];
const normalizar = (s) => String(s ?? '').trim().toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
export const esTipoFijo = (tipo) => TIPOS_FIJOS.includes(normalizar(tipo));

let columnaExiste = null;
export const hayFijoEnCatalogo = async (req) => {
    if (columnaExiste) return true;
    const r = await req().query("SELECT COL_LENGTH('mae_equipo_catalogo', 'es_fijo') AS c");
    columnaExiste = !!r.recordset[0].c;
    if (!columnaExiste) logger.warn('Falta migrations/2026-12-14-es-fijo-por-tipo.sql: «Fijo / Portátil» se decide con la lista fija de tipos.');
    return columnaExiste;
};

const limpio = (v) => String(v ?? '').trim();

/**
 * true (fijo) o false (portátil) según el tipo del equipo en el catálogo. Busca por sigla, luego por tipo y luego por nombre,
 * igual que «Visible para muestreadores»; si no está, usa la lista de respaldo.
 * @param poolOTx  pool o transacción de mssql
 * @param equipo   { codigo, sigla, tipoequipo | tipo, nombre }
 */
export const fijoSegunTipo = async (poolOTx, equipo = {}) => {
    const tipo = limpio(equipo.tipoequipo ?? equipo.tipo);
    const respaldo = esTipoFijo(tipo) || esTipoFijo(equipo.nombre);
    const req = () => (poolOTx.request ? poolOTx.request() : new sql.Request(poolOTx));
    try {
        if (!(await hayFijoEnCatalogo(req))) return respaldo;
        const sigla = limpio(equipo.sigla) || limpio(equipo.codigo).split('.')[0];
        const r = await req()
            .input('sigla', sql.NVarChar(30), sigla)
            .input('tipo', sql.NVarChar(200), tipo)
            .input('nombre', sql.NVarChar(200), limpio(equipo.nombre))
            .query(`
                SELECT TOP 1 CAST(es_fijo AS INT) AS f
                FROM mae_equipo_catalogo
                WHERE es_fijo IS NOT NULL
                  AND ((@sigla <> '' AND UPPER(LTRIM(RTRIM(sigla))) = UPPER(@sigla))
                    OR (@tipo <> '' AND UPPER(LTRIM(RTRIM(tipo_equipo))) = UPPER(@tipo))
                    OR (@nombre <> '' AND UPPER(LTRIM(RTRIM(nombre))) = UPPER(@nombre)))
                ORDER BY CASE WHEN @sigla <> '' AND UPPER(LTRIM(RTRIM(sigla))) = UPPER(@sigla) THEN 0
                              WHEN @tipo <> '' AND UPPER(LTRIM(RTRIM(tipo_equipo))) = UPPER(@tipo) THEN 1 ELSE 2 END`);
        const f = r.recordset[0]?.f;
        return f === undefined || f === null ? respaldo : f === 1;
    } catch (e) {
        logger.warn(`No se pudo leer «Fijo / Portátil» del tipo de ${equipo.codigo || equipo.nombre || 'un equipo'}: ${e.message}`);
        return respaldo;
    }
};
