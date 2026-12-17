import sql from 'mssql';
import { getConnection } from '../config/database.js';
import auditService from './audit.service.js';
import { limpiarCacheAlcance } from '../utils/alcanceEquipos.js';

// Administración del alcance de equipos por usuario (rel_usuario_alcance_equipo, utils/alcanceEquipos.js).
// Un usuario sin filas ve todos los equipos; con filas, solo los de ese alcance:
//   SEDE         sigla de la sede (AY, VI…): todos los equipos de esa sede.
//   RESPONSABLE  id_muestreador: los equipos a cargo de ese muestreador (p. ej. Base / Sede Villarrica).
//   MUESTREADOR  id_muestreador del propio usuario: sus equipos y, además, con quién firma (es él). Uno por usuario.

const TABLA = 'rel_usuario_alcance_equipo';
const TIPOS = ['SEDE', 'RESPONSABLE', 'MUESTREADOR'];

const error = (mensaje, statusCode = 400) => Object.assign(new Error(mensaje), { statusCode });

const exigirTabla = async (pool) => {
    const r = await pool.request().query(`SELECT OBJECT_ID('${TABLA}', 'U') AS id`);
    if (!r.recordset[0]?.id) throw error('Falta la tabla del alcance: ejecute migrations/add_alcance_equipos_usuario.sql.', 409);
};

const usuarioDe = async (pool, idUsuario) => {
    const id = Number(idUsuario);
    if (!Number.isInteger(id) || id <= 0) throw error('Usuario no válido');
    const r = await pool.request().input('u', sql.Numeric(10, 0), id)
        .query('SELECT id_usuario, nombre_usuario, usuario FROM mae_usuario WHERE id_usuario = @u');
    if (!r.recordset[0]) throw error('El usuario no existe', 404);
    return r.recordset[0];
};

const filasDe = async (pool, idUsuario) => (await pool.request().input('u', sql.Numeric(10, 0), Number(idUsuario)).query(`
    SELECT a.tipo, a.valor, m.nombre_muestreador
    FROM ${TABLA} a
    LEFT JOIN mae_muestreador m ON a.tipo IN ('RESPONSABLE', 'MUESTREADOR') AND TRY_CONVERT(NUMERIC(10, 0), a.valor) = m.id_muestreador
    WHERE a.id_usuario = @u
    ORDER BY a.tipo, a.valor`)).recordset.map((x) => ({ tipo: x.tipo, valor: String(x.valor), nombre: x.nombre_muestreador ?? null }));

const alcanceUsuarioService = {
    /** Alcance del usuario y las opciones para elegir (sedes con equipos y muestreadores). */
    async obtener(idUsuario) {
        const pool = await getConnection();
        await exigirTabla(pool);
        const usuario = await usuarioDe(pool, idUsuario);
        const sedes = (await pool.request().query(`
            SELECT UPPER(LTRIM(RTRIM(sede))) AS sede, COUNT(*) AS equipos
            FROM mae_equipo WHERE sede IS NOT NULL AND LEN(LTRIM(RTRIM(sede))) > 0
            GROUP BY UPPER(LTRIM(RTRIM(sede))) ORDER BY 1`)).recordset;
        const muestreadores = (await pool.request().query(`
            SELECT id_muestreador, nombre_muestreador, sede, habilitado
            FROM mae_muestreador ORDER BY nombre_muestreador`)).recordset
            .map((m) => ({ id: Number(m.id_muestreador), nombre: m.nombre_muestreador, sede: m.sede ?? null, habilitado: m.habilitado }));
        return {
            usuario: { id: Number(usuario.id_usuario), nombre_usuario: usuario.nombre_usuario, nombre: usuario.usuario },
            filas: await filasDe(pool, idUsuario),
            opciones: { sedes, muestreadores },
        };
    },

    /** Reemplaza el alcance del usuario. Sin filas, el usuario vuelve a ver todos los equipos. */
    async guardar(idUsuario, filas, actor) {
        const pool = await getConnection();
        await exigirTabla(pool);
        const usuario = await usuarioDe(pool, idUsuario);
        if (!Array.isArray(filas)) throw error('Envíe la lista del alcance');
        const limpias = [];
        for (const f of filas) {
            const tipo = String(f?.tipo || '').trim().toUpperCase();
            const valor = String(f?.valor ?? '').trim().toUpperCase();
            if (!TIPOS.includes(tipo)) throw error(`Tipo de alcance no válido: ${f?.tipo}`);
            if (!valor || valor.length > 20) throw error('Falta el valor de una fila del alcance');
            if (tipo !== 'SEDE' && !/^\d+$/.test(valor)) throw error('El responsable y el muestreador se eligen de la lista');
            if (!limpias.some((x) => x.tipo === tipo && x.valor === valor)) limpias.push({ tipo, valor });
        }
        if (limpias.filter((x) => x.tipo === 'MUESTREADOR').length > 1) throw error('Solo puede haber un muestreador propio por usuario');

        const antes = await filasDe(pool, idUsuario);
        const tx = new sql.Transaction(pool);
        await tx.begin();
        try {
            await new sql.Request(tx).input('u', sql.Numeric(10, 0), Number(idUsuario)).query(`DELETE FROM ${TABLA} WHERE id_usuario = @u`);
            for (const f of limpias) {
                await new sql.Request(tx)
                    .input('u', sql.Numeric(10, 0), Number(idUsuario))
                    .input('t', sql.VarChar(15), f.tipo)
                    .input('v', sql.VarChar(20), f.valor)
                    .query(`INSERT INTO ${TABLA} (id_usuario, tipo, valor) VALUES (@u, @t, @v)`);
            }
            await tx.commit();
        } catch (e) {
            await tx.rollback();
            throw e;
        }
        limpiarCacheAlcance(idUsuario);
        auditService.log({
            usuario_id: actor?.id ? Number(actor.id) : null,
            area_key: 'it',
            modulo_nombre: 'Usuarios',
            evento_tipo: 'ALCANCE_EQUIPOS',
            entidad_nombre: 'mae_usuario',
            entidad_id: Number(idUsuario),
            descripcion_humana: `${actor?.name || 'Usuario'} cambió el alcance de equipos de ${usuario.usuario || usuario.nombre_usuario}`
                + (limpias.length ? ` (${limpias.length} fila${limpias.length === 1 ? '' : 's'})` : ' (sin restricción: ve todos los equipos)'),
            datos_anteriores: antes.map(({ tipo, valor }) => ({ tipo, valor })),
            datos_nuevos: limpias,
            severidad: 2,
        });
        return { filas: await filasDe(pool, idUsuario) };
    },
};

export default alcanceUsuarioService;
