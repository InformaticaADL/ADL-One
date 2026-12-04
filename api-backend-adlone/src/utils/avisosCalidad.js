import sql from 'mssql';
import { getConnection } from '../config/database.js';
import logger from './logger.js';
import { permisoRegistrado } from '../middlewares/permisoConRespaldo.js';

// Avisos web (campana de ADL One) del V°B° de Gestión de Calidad en las verificaciones. No bloquean la respuesta:
// si un aviso falla, solo queda en el log.

const enviar = async (idUsuario, titulo, mensaje, idReferencia, area) => {
    const { default: uns } = await import('../services/uns.service.js');
    await uns.sendWebNotification(Number(idUsuario), titulo, mensaje, 'INFO', idReferencia ? Number(idReferencia) : null, area);
};

/** Aviso a una persona (si no es quien hizo la acción). */
export const avisarUsuario = (idUsuario, titulo, mensaje, idReferencia, area, excepto = null) => {
    if (!idUsuario || (excepto && Number(idUsuario) === Number(excepto))) return;
    enviar(idUsuario, titulo, mensaje, idReferencia, area)
        .catch((e) => logger.warn(`Aviso «${titulo}» al usuario ${idUsuario}: ${e.message}`));
};

/**
 * Aviso a quienes tienen el permiso `codigo` por su rol (habilitados), menos `excepto`. Mientras la migración no cree
 * ese permiso, a quienes tienen `respaldo`.
 */
export const avisarPermiso = (codigo, titulo, mensaje, idReferencia, area, { excepto = null, respaldo = null } = {}) => {
    (async () => {
        const usar = (await permisoRegistrado(codigo)) || !respaldo ? codigo : respaldo;
        const pool = await getConnection();
        const r = await pool.request().input('c', sql.VarChar(100), usar).query(`
            SELECT DISTINCT u.id_usuario
            FROM mae_usuario u
            JOIN rel_usuario_rol ur ON ur.id_usuario = u.id_usuario
            JOIN rel_rol_permiso rp ON rp.id_rol = ur.id_rol
            JOIN mae_permiso p ON p.id_permiso = rp.id_permiso
            WHERE p.codigo = @c AND u.habilitado = 'S'`);
        const ya = new Set();
        for (const { id_usuario: id } of r.recordset) {
            if (ya.has(Number(id)) || (excepto && Number(id) === Number(excepto))) continue;
            ya.add(Number(id));
            await enviar(id, titulo, mensaje, idReferencia, area);
        }
    })().catch((e) => logger.warn(`Aviso «${titulo}» a ${codigo}: ${e.message}`));
};

/** Área Técnica de Medio Ambiente: quienes firman por ella la Puesta en Marcha. */
export const PERMISO_AREA_TECNICA = 'GC_PM_FIRMA_TECNICA';
