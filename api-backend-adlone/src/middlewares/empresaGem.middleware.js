// El rol GEM solo ve las empresas de su lista (ADL WEB GO, Resp. solicitudes). Estas comprobaciones se enganchan a los parámetros de ruta
// (`router.param`) para que TODA ruta con una ficha o una agenda por id respete la lista, no solo el listado de «Muestreos completados».
// Los usuarios que no son del rol GEM pasan sin cambios.
import gemUsuariosService from '../services/gemUsuarios.service.js';
import { errorResponse } from '../utils/response.js';
import logger from '../utils/logger.js';

const responder = (res, error) => {
    const status = error?.statusCode && Number.isInteger(error.statusCode) ? error.statusCode : 500;
    if (status >= 500 && status !== 503) logger.error('Error al comprobar la empresa del rol GEM:', error);
    return errorResponse(res, status === 500 ? 'No se pudo comprobar el acceso a esta empresa.' : error.message, status);
};

/** `router.param('id', acotarFichaGem)`: el :id es una ficha. */
export const acotarFichaGem = async (req, res, next, id) => {
    try {
        await gemUsuariosService.exigirFichas(req.user, [id]);
        next();
    } catch (error) {
        responder(res, error);
    }
};

/** `router.param('idAgendamam', acotarAgendaGem)`: el parámetro es una agenda. */
export const acotarAgendaGem = async (req, res, next, id) => {
    try {
        await gemUsuariosService.exigirAgendas(req.user, [id]);
        next();
    } catch (error) {
        responder(res, error);
    }
};

/** Para ids que vienen en el cuerpo de la petición: `await acotarCuerpoGem(req, { agendas: [..], fichas: [..] })`. Lanza el error (403 o 503). */
export const acotarCuerpoGem = async (req, { agendas = [], fichas = [] } = {}) => {
    await gemUsuariosService.exigirAgendas(req.user, agendas);
    await gemUsuariosService.exigirFichas(req.user, fichas);
};

export { responder as responderErrorGem };
