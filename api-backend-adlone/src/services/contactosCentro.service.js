import sql from 'mssql';
import { getConnection } from '../config/database.js';

const ESTADOS = ['confirmado', 'por_confirmar', 'inactivo'];
const EMAIL_RE = /^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$/;

const httpError = (mensaje, statusCode) => Object.assign(new Error(mensaje), { statusCode });
export const normalizarCorreo = (v) => {
    const e = String(v || '').trim().toLowerCase();
    if (!EMAIL_RE.test(e) || e.length > 200) throw httpError('El correo no es válido.', 400);
    return e;
};
const texto = (v, max) => { const t = String(v ?? '').trim().slice(0, max); return t || null; };

class ContactosCentroService {
    /** Busca centros (por centro o empresa) con cuántos contactos tienen. Solo vigentes. */
    async buscarCentros(q) {
        const pool = await getConnection();
        const t = `%${String(q || '').trim()}%`;
        const r = await pool.request().input('q', sql.VarChar(120), t).query(`
            SELECT TOP 60 c.id_centro, LTRIM(RTRIM(c.nombre_centro)) AS nombre_centro, c.codigo_centro, c.id_empresa, LTRIM(RTRIM(e.nombre_empresa)) AS nombre_empresa,
                   (SELECT COUNT(*) FROM mae_contacto_centro x WHERE x.id_centro = c.id_centro AND x.estado = 'confirmado') AS confirmados,
                   (SELECT COUNT(*) FROM mae_contacto_centro x WHERE x.id_centro = c.id_centro AND x.estado = 'por_confirmar') AS por_confirmar
            FROM mae_centro c JOIN mae_empresa e ON e.id_empresa = c.id_empresa
            WHERE c.vigente = 'S' AND (c.nombre_centro LIKE @q OR e.nombre_empresa LIKE @q OR c.codigo_centro LIKE @q)
            ORDER BY e.nombre_empresa, c.nombre_centro`);
        return r.recordset;
    }

    async listarDeCentro(idCentro) {
        const pool = await getConnection();
        const r = await pool.request().input('c', sql.Numeric(10, 0), idCentro).query(`
            SELECT id_contacto_centro, id_centro, email, nombre, estado, origen, creado_en, confirmado_en
            FROM mae_contacto_centro WHERE id_centro = @c ORDER BY CASE estado WHEN 'por_confirmar' THEN 0 WHEN 'confirmado' THEN 1 ELSE 2 END, email`);
        return r.recordset;
    }

    /** Todos los correos que esperan aprobación (los escritos en terreno). */
    async listarPorConfirmar() {
        const pool = await getConnection();
        const r = await pool.request().query(`
            SELECT x.id_contacto_centro, x.id_centro, x.email, x.nombre, x.creado_en, LTRIM(RTRIM(c.nombre_centro)) AS nombre_centro, LTRIM(RTRIM(e.nombre_empresa)) AS nombre_empresa,
                   m.nombre_muestreador AS agregado_por
            FROM mae_contacto_centro x
            JOIN mae_centro c ON c.id_centro = x.id_centro JOIN mae_empresa e ON e.id_empresa = c.id_empresa
            LEFT JOIN mae_muestreador m ON m.id_muestreador = x.creado_por_muestreador
            WHERE x.estado = 'por_confirmar' ORDER BY x.creado_en DESC`);
        return r.recordset;
    }

    async agregar(idCentro, { email, nombre }, idUsuario) {
        const pool = await getConnection();
        const correo = normalizarCorreo(email);
        const centro = (await pool.request().input('c', sql.Numeric(10, 0), idCentro).query('SELECT 1 x FROM mae_centro WHERE id_centro = @c')).recordset;
        if (!centro.length) throw httpError('El centro no existe.', 404);
        const existe = (await pool.request().input('c', sql.Numeric(10, 0), idCentro).input('e', sql.VarChar(200), correo)
            .query('SELECT id_contacto_centro, estado FROM mae_contacto_centro WHERE id_centro = @c AND email = @e')).recordset[0];
        if (existe) {
            if (existe.estado === 'confirmado') throw httpError('Ese correo ya está en el centro.', 409);
            // Estaba inactivo o por confirmar: agregarlo desde ADL ONE lo deja confirmado.
            await this.cambiarEstado(existe.id_contacto_centro, 'confirmado', idUsuario);
            return { id_contacto_centro: existe.id_contacto_centro };
        }
        const r = await pool.request().input('c', sql.Numeric(10, 0), idCentro).input('e', sql.VarChar(200), correo)
            .input('n', sql.VarChar(120), texto(nombre, 120)).input('u', sql.Numeric(10, 0), idUsuario || null)
            .query(`INSERT INTO mae_contacto_centro (id_centro, email, nombre, estado, origen, creado_por_usuario, confirmado_por, confirmado_en)
                    OUTPUT INSERTED.id_contacto_centro VALUES (@c, @e, @n, 'confirmado', 'adl_one', @u, @u, GETDATE())`);
        return { id_contacto_centro: r.recordset[0].id_contacto_centro };
    }

    async actualizar(id, { nombre }) {
        const pool = await getConnection();
        const r = await pool.request().input('i', sql.Int, id).input('n', sql.VarChar(120), texto(nombre, 120))
            .query('UPDATE mae_contacto_centro SET nombre = @n WHERE id_contacto_centro = @i');
        if (!r.rowsAffected[0]) throw httpError('El contacto no existe.', 404);
    }

    async cambiarEstado(id, estado, idUsuario) {
        if (!ESTADOS.includes(estado)) throw httpError('Estado no válido.', 400);
        const pool = await getConnection();
        const r = await pool.request().input('i', sql.Int, id).input('s', sql.VarChar(15), estado).input('u', sql.Numeric(10, 0), idUsuario || null)
            .query(`UPDATE mae_contacto_centro SET estado = @s,
                        confirmado_por = CASE WHEN @s = 'confirmado' THEN @u ELSE confirmado_por END,
                        confirmado_en = CASE WHEN @s = 'confirmado' THEN GETDATE() ELSE confirmado_en END
                    WHERE id_contacto_centro = @i`);
        if (!r.rowsAffected[0]) throw httpError('El contacto no existe.', 404);
    }

    // ---- Lista de copia interna del FoMa ----
    async listarCopia() {
        const pool = await getConnection();
        return (await pool.request().query('SELECT id_copia, email, nombre, activo FROM cfg_foma_copia ORDER BY email')).recordset
            .map((c) => ({ ...c, activo: !!c.activo }));
    }

    async agregarCopia({ email, nombre }, idUsuario) {
        const correo = normalizarCorreo(email);
        const pool = await getConnection();
        const ya = (await pool.request().input('e', sql.VarChar(200), correo).query('SELECT id_copia FROM cfg_foma_copia WHERE email = @e')).recordset[0];
        if (ya) {
            await pool.request().input('i', sql.Int, ya.id_copia).query('UPDATE cfg_foma_copia SET activo = 1 WHERE id_copia = @i');
            return { id_copia: ya.id_copia };
        }
        const r = await pool.request().input('e', sql.VarChar(200), correo).input('n', sql.VarChar(120), texto(nombre, 120)).input('u', sql.Numeric(10, 0), idUsuario || null)
            .query('INSERT INTO cfg_foma_copia (email, nombre, creado_por) OUTPUT INSERTED.id_copia VALUES (@e, @n, @u)');
        return { id_copia: r.recordset[0].id_copia };
    }

    async cambiarCopia(id, activo) {
        const pool = await getConnection();
        const r = await pool.request().input('i', sql.Int, id).input('a', sql.Bit, activo ? 1 : 0).query('UPDATE cfg_foma_copia SET activo = @a WHERE id_copia = @i');
        if (!r.rowsAffected[0]) throw httpError('No existe.', 404);
    }

    async quitarCopia(id) {
        const pool = await getConnection();
        const r = await pool.request().input('i', sql.Int, id).query('DELETE FROM cfg_foma_copia WHERE id_copia = @i');
        if (!r.rowsAffected[0]) throw httpError('No existe.', 404);
    }

    /** Copias activas, para los envíos. */
    async copiaActiva() {
        const pool = await getConnection();
        return (await pool.request().query('SELECT email FROM cfg_foma_copia WHERE activo = 1')).recordset.map((r) => r.email);
    }
}

export default new ContactosCentroService();
