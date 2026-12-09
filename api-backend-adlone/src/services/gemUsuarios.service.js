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
            return result.recordset;
        } catch (error) {
            logger.error('Error getting GEM users:', error);
            throw error;
        }
    }

    /**
     * Empresas del laboratorio que puede ver un usuario GEM (p. ej. en Muestreos Completados).
     * La fuente ÚNICA es ADL WEB GO (Administración → Resp. solicitudes): se le pregunta por su API.
     * Devuelve { restringido: boolean, ids: number[] }. Sin restricción (Acceso total o jefatura) = ve todas;
     * sin cuenta o sin asignaciones = restringido con lista vacía (no ve ninguna).
     * Si la web no responde lanza un error 503 (WEB_NO_DISPONIBLE): no hay lista antigua de respaldo, porque ya no coincide con la oficial.
     */
    async getEmpresasVisibles(userId) {
        // Caché corta: un aviso a todo el rol GEM pregunta por cada persona y la respuesta casi no cambia (se administra en ADL WEB GO).
        const ahora = Date.now();
        const guardado = this._cacheVisibles.get(Number(userId));
        if (guardado && ahora - guardado.en < 5 * 60 * 1000) return guardado.valor;
        const email = await this._correoDe(userId);
        const data = await llamarWeb(`equipo/empresas-visibles?email=${encodeURIComponent(email)}`);
        const valor = data.restringido
            ? { restringido: true, ids: (data.ids_empresa || []).map(Number).filter(Boolean), motivo: data.motivo }
            : { restringido: false, ids: [], motivo: data.motivo };
        this._cacheVisibles.set(Number(userId), { en: ahora, valor });
        return valor;
    }

    async _correoDe(userId) {
        const pool = await getConnection();
        const r = await pool.request()
            .input('userId', sql.Numeric(10, 0), userId)
            .query('SELECT correo_electronico FROM mae_usuario WHERE id_usuario = @userId');
        // Sin correo no se puede buscar su cuenta en la web: se consulta con un valor vacío y la web responde «sin cuenta» (no ve ninguna).
        return (r.recordset[0]?.correo_electronico || '').trim().toLowerCase() || 'sin-correo@invalido';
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

    /** La asignación de la persona en ADL WEB GO (para la pantalla de usuarios GEM): clientes asignados y catálogo de clientes. */
    async getAsignacion(userId) {
        const email = await this._correoDe(userId);
        return llamarWeb(`equipo/asignacion?email=${encodeURIComponent(email)}`);
    }

    /** Deja a la persona con exactamente esos clientes en ADL WEB GO (la lista es una sola). */
    async guardarAsignacion(userId, idsCliente, actor) {
        const email = await this._correoDe(userId);
        const r = await llamarWeb('equipo/asignacion', { method: 'PUT', cuerpo: { email, ids_cliente: idsCliente, actor } });
        this._cacheVisibles.delete(Number(userId)); // el cambio se ve al instante, sin esperar los 5 minutos de la caché
        return r;
    }

}

export default new GemUsuariosService();
export { ROL_GEM };
