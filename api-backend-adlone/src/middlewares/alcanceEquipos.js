import { errorResponse } from '../utils/response.js';
import logger from '../utils/logger.js';
import { alcanceDe, exigirEquipoEnAlcance } from '../utils/alcanceEquipos.js';

// Middlewares del alcance de equipos por usuario (ver utils/alcanceEquipos.js).

const idDe = (req) => req.user?.id_usuario || req.user?.id || null;

const responderError = (res, error, donde) => {
    if (error.statusCode) return errorResponse(res, error.message, error.statusCode);
    logger.error(`Alcance de equipos (${donde}):`, error);
    return errorResponse(res, 'Error al verificar los equipos asignados', 500);
};

/** Deja el alcance del usuario en req.alcanceEquipos (null = sin restricción). */
export const cargarAlcance = async (req, res, next) => {
    try {
        req.alcanceEquipos = await alcanceDe(idDe(req));
        return next();
    } catch (error) {
        return responderError(res, error, 'cargar');
    }
};

/**
 * El equipo de la ruta tiene que estar en el alcance del usuario. `obtenerId` saca el id del equipo del request
 * (por defecto req.params.id); puede ser async (p. ej. buscarlo a partir de otra entidad).
 */
export const exigirAlcanceEquipo = (obtenerId = (req) => req.params.id) => async (req, res, next) => {
    try {
        req.alcanceEquipos = await alcanceDe(idDe(req));
        if (req.alcanceEquipos) {
            const idEquipo = await obtenerId(req);
            if (!idEquipo) return errorResponse(res, 'Equipo no encontrado', 404);
            await exigirEquipoEnAlcance(idDe(req), idEquipo);
        }
        return next();
    } catch (error) {
        return responderError(res, error, 'equipo');
    }
};

/** Solo para usuarios sin alcance restringido (lo que no les corresponde a quienes solo ven sus equipos). */
export const sinAlcanceRestringido = async (req, res, next) => {
    try {
        if (await alcanceDe(idDe(req))) return errorResponse(res, 'No tiene permisos para realizar esta acción', 403);
        return next();
    } catch (error) {
        return responderError(res, error, 'sin alcance');
    }
};
