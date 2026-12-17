import { getConnection } from '../config/database.js';
import { PERMISOS_GC, puedeGc } from '../utils/permisosCalidad.js';
import { errorResponse } from '../utils/response.js';
import logger from '../utils/logger.js';

/**
 * Quejas y apelaciones: pide el permiso «Calidad: quejas y apelaciones» (GC_QUEJAS), que se asigna en Configurar rol /
 * permisos. Mientras la migración no cree el permiso, rige la regla anterior por rol (Gestión de Calidad, salvo MAM, e
 * Informática). Se lee de la base en cada petición, así un cambio rige de inmediato.
 * Responde 403 (no 401) para no cerrar la sesión del usuario.
 */
export const requireCalidad = async (req, res, next) => {
    try {
        if (!req.user?.id) return errorResponse(res, 'No autenticado', 401);
        if (!(await puedeGc(await getConnection(), req.user.id, PERMISOS_GC.QUEJAS))) {
            return errorResponse(res, 'No tiene el permiso para Quejas y apelaciones.', 403);
        }
        return next();
    } catch (e) {
        logger.error('requireCalidad: no se pudo validar el permiso:', e);
        return errorResponse(res, 'No se pudo validar el acceso', 500);
    }
};
