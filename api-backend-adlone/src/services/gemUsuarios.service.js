import { getConnection } from '../config/database.js';
import sql from 'mssql';
import logger from '../utils/logger.js';
import { llamarWeb } from './webEquipo.client.js';
import { empresasFueraDeAlcance } from '../utils/alcanceEmpresasGem.js';

const ROL_GEM = 20;
class GemUsuariosService {
    _cacheVisibles = new Map();
    _cacheGem = new Map(); // userId -> { en, valor }: si es del rol GEM (se consulta en casi cada petición)

    async isGemUser(userId) {
        const ahora = Date.now();
        const guardado = this._cacheGem.get(Number(userId));
        if (guardado && ahora - guardado.en < 30 * 1000) return guardado.valor;
        const pool = await getConnection();
        const result = await pool.request()
            .input('userId', sql.Numeric(10, 0), userId)
            .input('rolGem', sql.Numeric(10, 0), ROL_GEM)
            .query('SELECT 1 FROM rel_usuario_rol WHERE id_usuario = @userId AND id_rol = @rolGem');
        const valor = result.recordset.length > 0;
        this._cacheGem.set(Number(userId), { en: ahora, valor });
        return valor;
    }

    async getGemUsuarios() {
        try {
            const pool = await getConnection();
            const result = await pool.request()
                .input('rolGem', sql.Numeric(10, 0), ROL_GEM)
                .query(`
                    SELECT
                        u.id_usuario,
                        u.nombre_usuario,
                        u.usuario as nombre_real,
                        u.correo_electronico,
                        u.id_cargo,
                        c.nombre_cargo,
                        u.habilitado,
                        (
                            SELECT TOP 1 CONVERT(VARCHAR(19), al.fecha_registro, 120)
                            FROM App_Audit_Log al
                            WHERE al.usuario_id = u.id_usuario AND al.evento_tipo = 'LOGIN_SUCCESS'
                            ORDER BY al.fecha_registro DESC
                        ) AS ultimo_acceso
                    FROM mae_usuario u
                    LEFT JOIN mae_cargo c ON u.id_cargo = c.id_cargo
                    WHERE EXISTS (
                        SELECT 1 FROM rel_usuario_rol x WHERE x.id_usuario = u.id_usuario AND x.id_rol = @rolGem
                    )
                    ORDER BY u.nombre_usuario
                `);
            // Cuántas empresas ve cada persona activa, para detectar de un vistazo a quien no ve ninguna.
            const usuarios = result.recordset;
            const { todas, porUsuario } = await this._resumenEmpresas(pool);
            for (const u of usuarios) {
                if (u.habilitado !== 'S') { u.empresas = { estado: 'inactivo' }; continue; }
                const n = porUsuario.get(Number(u.id_usuario)) || 0;
                u.empresas = todas.has(Number(u.id_usuario)) ? { estado: 'todas' } : n ? { estado: 'algunas', n } : { estado: 'ninguna', motivo: 'sin_asignaciones' };
            }
            return usuarios;
        } catch (error) {
            logger.error('Error getting GEM users:', error);
            throw error;
        }
    }

    async _resumenEmpresas(pool) {
        const [t, e] = await Promise.all([
            pool.request().query('SELECT id_usuario FROM cfg_gem_ve_todas'),
            pool.request().query('SELECT id_usuario, COUNT(*) AS n FROM rel_gem_usuario_empresa GROUP BY id_usuario'),
        ]);
        return { todas: new Set(t.recordset.map((r) => Number(r.id_usuario))), porUsuario: new Map(e.recordset.map((r) => [Number(r.id_usuario), Number(r.n)])) };
    }

    /**
     * Empresas del laboratorio que puede ver un usuario GEM (p. ej. en Muestreos completados).
     * La fuente es ADL ONE (Usuarios GEM → Empresas que ve): sus empresas asignadas o la casilla «Ve todas».
     * Devuelve { restringido: boolean, ids: number[] }. Sin asignaciones queda restringido con lista vacía (no ve ninguna).
     */
    async getEmpresasVisibles(userId) {
        const ahora = Date.now();
        const guardado = this._cacheVisibles.get(Number(userId));
        if (guardado && ahora - guardado.en < 60 * 1000) return guardado.valor;
        const pool = await getConnection();
        const r = await pool.request().input('u', sql.Numeric(10, 0), userId).query(`
            SELECT CASE WHEN EXISTS (SELECT 1 FROM cfg_gem_ve_todas WHERE id_usuario = @u) THEN 1 ELSE 0 END AS todas;
            SELECT id_empresa FROM rel_gem_usuario_empresa WHERE id_usuario = @u;`);
        const valor = r.recordsets[0][0].todas
            ? { restringido: false, ids: [], motivo: 've_todas' }
            : { restringido: true, ids: r.recordsets[1].map((x) => Number(x.id_empresa)), motivo: r.recordsets[1].length ? 'asignadas' : 'sin_asignaciones' };
        this._cacheVisibles.set(Number(userId), { en: ahora, valor });
        return valor;
    }

    /** Si el usuario es GEM, lanza 403 cuando alguna de esas empresas no es de su lista. Los demás usuarios pasan. */
    async exigirEmpresas(user, idsEmpresa) {
        if (!user?.id || !(await this.isGemUser(user.id))) return;
        const visibles = await this.getEmpresasVisibles(user.id);
        if (empresasFueraDeAlcance(visibles, idsEmpresa).length) {
            throw Object.assign(new Error('No tiene acceso a los muestreos de esta empresa.'), { statusCode: 403 });
        }
    }

    /** Lo mismo, partiendo de fichas (id_fichaingresoservicio). Una ficha que no existe se deja pasar: el servicio responde 404 por su cuenta. */
    async exigirFichas(user, idsFicha) {
        if (!user?.id || !(await this.isGemUser(user.id))) return;
        const ids = [...new Set((idsFicha || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
        if (!ids.length) return;
        const pool = await getConnection();
        const r = await pool.request().query(`SELECT DISTINCT id_empresa FROM App_Ma_FichaIngresoServicio_ENC WHERE id_fichaingresoservicio IN (${ids.join(',')})`);
        await this.exigirEmpresas(user, r.recordset.map((x) => x.id_empresa));
    }

    /** Lo mismo, partiendo de agendas (id_agendamam). */
    async exigirAgendas(user, idsAgenda) {
        if (!user?.id || !(await this.isGemUser(user.id))) return;
        const ids = [...new Set((idsAgenda || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
        if (!ids.length) return;
        const pool = await getConnection();
        const r = await pool.request().query(`SELECT DISTINCT f.id_empresa FROM App_Ma_Agenda_MUESTREOS a
            JOIN App_Ma_FichaIngresoServicio_ENC f ON f.id_fichaingresoservicio = a.id_fichaingresoservicio WHERE a.id_agendamam IN (${ids.join(',')})`);
        await this.exigirEmpresas(user, r.recordset.map((x) => x.id_empresa));
    }

    /** Lo que necesita la pantalla «Empresas que ve»: si ve todas, sus empresas asignadas y el catálogo completo de empresas. */
    async getAsignacion(userId) {
        const pool = await getConnection();
        const [v, cat] = await Promise.all([
            this.getEmpresasVisibles(userId),
            pool.request().query(`SELECT id_empresa, nombre_empresa, rut_empresa FROM mae_empresa ORDER BY nombre_empresa`),
        ]);
        return {
            ve_todas: !v.restringido,
            ids_empresa: v.ids,
            empresas: cat.recordset.map((e) => ({ id: Number(e.id_empresa), nombre: (e.nombre_empresa || '').trim(), rut: (e.rut_empresa || '').trim() })),
        };
    }

    /** Correo de la persona en ADL ONE: es con lo que ADL WEB GO la reconoce. */
    async _correoDe(userId) {
        const pool = await getConnection();
        const r = await pool.request().input('u', sql.Numeric(10, 0), userId)
            .query('SELECT correo_electronico FROM mae_usuario WHERE id_usuario = @u');
        return String(r.recordset[0]?.correo_electronico || '').trim().toLowerCase();
    }

    /**
     * Deja a la persona con exactamente esas empresas (o «ve todas») y lo refleja en ADL WEB GO, que asigna por cliente.
     * Si la web no responde o la persona no tiene cuenta allá, lo de ADL ONE igual queda guardado y se avisa en `web`.
     */
    async guardarAsignacion(userId, { veTodas, idsEmpresa }, actorId, actorNombre) {
        const pool = await getConnection();
        const catalogo = (await pool.request().query('SELECT id_empresa FROM mae_empresa')).recordset.map((r) => Number(r.id_empresa));
        const validos = new Set(catalogo);
        const ids = [...new Set((idsEmpresa || []).map(Number))];
        if (ids.some((i) => !validos.has(i))) throw Object.assign(new Error('Alguna de las empresas no existe.'), { statusCode: 400 });

        const tx = new sql.Transaction(pool);
        await tx.begin();
        try {
            const rq = () => new sql.Request(tx).input('u', sql.Numeric(10, 0), userId).input('por', sql.Numeric(10, 0), actorId || null);
            await rq().query('DELETE FROM rel_gem_usuario_empresa WHERE id_usuario = @u');
            await rq().query('DELETE FROM cfg_gem_ve_todas WHERE id_usuario = @u');
            if (veTodas) await rq().query('INSERT INTO cfg_gem_ve_todas (id_usuario, asignado_por) VALUES (@u, @por)');
            else if (ids.length) {
                await rq().input('ids', sql.NVarChar(sql.MAX), ids.join(',')).query(
                    `INSERT INTO rel_gem_usuario_empresa (id_usuario, id_empresa, asignado_por)
                     SELECT @u, CAST(value AS INT), @por FROM STRING_SPLIT(@ids, ',')`);
            }
            await tx.commit();
        } catch (e) {
            await tx.rollback();
            throw e;
        }
        this._cacheVisibles.delete(Number(userId));

        let web;
        try {
            const r = await llamarWeb('equipo/asignacion-por-empresas', {
                method: 'PUT',
                cuerpo: { email: await this._correoDe(userId), ids_empresa: veTodas ? catalogo : ids, actor: actorNombre },
            });
            web = r.aplicado ? { aplicado: true, clientes: r.clientes } : { aplicado: false, motivo: r.motivo };
        } catch (e) {
            logger.warn(`No se pudo reflejar las empresas del usuario ${userId} en ADL WEB GO: ${e.message}`);
            web = { aplicado: false, motivo: 'web_no_disponible' };
        }
        return { ve_todas: !!veTodas, ids_empresa: veTodas ? [] : ids, web };
    }

}

export default new GemUsuariosService();
export { ROL_GEM };
