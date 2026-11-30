import sql from 'mssql';
import logger from './logger.js';

// «Visible para muestreadores» (mae_equipo.visible_muestreador): qué equipos puede elegir un muestreador en
// ADL SAMPLING. Depende sólo del tipo de equipo y se define una vez por tipo en el catálogo
// (mae_equipo_catalogo.visible_muestreador, migrations/add_visible_muestreador_catalogo.sql). Cada vez que se crea
// o se edita un equipo, o se sube el Excel de actualización (que no trae esa columna), se toma de su tipo: no la
// marca nadie a mano.

let columnaExiste = null;
const hayColumna = async (req) => {
    if (columnaExiste !== null) return columnaExiste;
    const r = await req().query("SELECT COL_LENGTH('mae_equipo_catalogo', 'visible_muestreador') AS c");
    columnaExiste = !!r.recordset[0].c;
    if (!columnaExiste) logger.warn('Falta migrations/add_visible_muestreador_catalogo.sql: «Visible para muestreadores» sigue sin derivarse del tipo.');
    return columnaExiste;
};

const limpio = (v) => String(v ?? '').trim();

/** La sigla del código (pHp.71/MA.PM → pHp), cuando el equipo no la trae aparte. */
export const siglaDeCodigo = (codigo) => limpio(codigo).split('.')[0];

/**
 * 'S' o 'N' según el tipo del equipo, o null si el tipo no está en el catálogo (o falta la migración).
 * Busca por sigla, luego por tipo y luego por nombre: el catálogo agrupa varios nombres en un mismo tipo.
 * @param poolOTx  pool o transacción de mssql
 * @param equipo   { codigo, sigla, tipoequipo | tipo, nombre }
 */
export const visibilidadSegunTipo = async (poolOTx, equipo = {}) => {
    const req = () => (poolOTx.request ? poolOTx.request() : new sql.Request(poolOTx));
    try {
        if (!(await hayColumna(req))) return null;
        const sigla = limpio(equipo.sigla) || siglaDeCodigo(equipo.codigo);
        const tipo = limpio(equipo.tipoequipo ?? equipo.tipo);
        const nombre = limpio(equipo.nombre);
        const r = await req()
            .input('sigla', sql.NVarChar(30), sigla)
            .input('tipo', sql.NVarChar(200), tipo)
            .input('nombre', sql.NVarChar(200), nombre)
            .query(`
                SELECT TOP 1 visible_muestreador AS v
                FROM mae_equipo_catalogo
                WHERE visible_muestreador IN ('S', 'N')
                  AND ((@sigla <> '' AND UPPER(LTRIM(RTRIM(sigla))) = UPPER(@sigla))
                    OR (@tipo <> '' AND UPPER(LTRIM(RTRIM(tipo_equipo))) = UPPER(@tipo))
                    OR (@nombre <> '' AND UPPER(LTRIM(RTRIM(nombre))) = UPPER(@nombre)))
                ORDER BY CASE WHEN @sigla <> '' AND UPPER(LTRIM(RTRIM(sigla))) = UPPER(@sigla) THEN 0
                              WHEN @tipo <> '' AND UPPER(LTRIM(RTRIM(tipo_equipo))) = UPPER(@tipo) THEN 1 ELSE 2 END`);
        return r.recordset[0]?.v || null;
    } catch (e) {
        logger.warn(`No se pudo derivar «Visible para muestreadores» de ${equipo.codigo || equipo.nombre || 'un equipo'}: ${e.message}`);
        return null;
    }
};

/**
 * El valor que debe quedar guardado: el de su tipo; si el tipo no está en el catálogo, lo que ya tenía el equipo
 * (o N para uno nuevo), y se deja aviso en el log para agregar ese tipo al catálogo.
 */
export const visibilidadParaGuardar = async (poolOTx, equipo = {}, actual = null) => {
    const v = await visibilidadSegunTipo(poolOTx, equipo);
    if (v) return v;
    if (columnaExiste) logger.warn(`El tipo de ${equipo.codigo || equipo.nombre || 'un equipo'} no está en el catálogo: «Visible para muestreadores» queda en ${actual === 'S' ? 'S' : 'N'}.`);
    return actual === 'S' ? 'S' : 'N';
};

export default { visibilidadSegunTipo, visibilidadParaGuardar, siglaDeCodigo };
