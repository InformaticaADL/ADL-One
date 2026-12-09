import service from '../services/contactosCentro.service.js';
import auditService from '../services/audit.service.js';
import { successResponse, errorResponse } from '../utils/response.js';

const actorId = (req) => req.user?.id || req.user?.id_usuario || 0;
const actorName = (req) => req.user?.nombre_usuario || req.user?.usuario || `ID:${actorId(req)}`;
const idNum = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };

const auditar = (req, evento, entidad, id, descripcion, extra = {}) => auditService.log({
    usuario_id: actorId(req), area_key: 'medio_ambiente', modulo_nombre: 'Contactos de centro', evento_tipo: evento,
    entidad_nombre: entidad, entidad_id: id, descripcion_humana: `${actorName(req)} ${descripcion}`, severidad: 1, ...extra,
});

const manejar = (fn, mensaje) => async (req, res) => {
    try { return await fn(req, res); } catch (error) {
        if (error.statusCode && error.statusCode < 600) return errorResponse(res, error.message, error.statusCode);
        return errorResponse(res, mensaje, 500);
    }
};

export default {
    buscarCentros: manejar(async (req, res) => successResponse(res, await service.buscarCentros(req.query.q)), 'Error al buscar centros'),
    porConfirmar: manejar(async (req, res) => successResponse(res, await service.listarPorConfirmar()), 'Error al leer los contactos por confirmar'),
    listar: manejar(async (req, res) => {
        const id = idNum(req.params.idCentro); if (!id) return errorResponse(res, 'Centro no válido', 400);
        return successResponse(res, await service.listarDeCentro(id));
    }, 'Error al leer los contactos del centro'),
    agregar: manejar(async (req, res) => {
        const id = idNum(req.params.idCentro); if (!id) return errorResponse(res, 'Centro no válido', 400);
        const r = await service.agregar(id, req.body || {}, actorId(req));
        auditar(req, 'CONTACTO_CENTRO_ADD', 'mae_centro', id, `agregó el contacto ${String(req.body?.email || '').trim().toLowerCase()} al centro ${id}`);
        return successResponse(res, r, 'Contacto agregado');
    }, 'Error al agregar el contacto'),
    actualizar: manejar(async (req, res) => {
        const id = idNum(req.params.id); if (!id) return errorResponse(res, 'Contacto no válido', 400);
        await service.actualizar(id, req.body || {});
        return successResponse(res, null, 'Contacto actualizado');
    }, 'Error al actualizar el contacto'),
    cambiarEstado: manejar(async (req, res) => {
        const id = idNum(req.params.id); if (!id) return errorResponse(res, 'Contacto no válido', 400);
        await service.cambiarEstado(id, req.body?.estado, actorId(req));
        auditar(req, 'CONTACTO_CENTRO_ESTADO', 'mae_contacto_centro', id, `cambió el contacto ${id} a «${req.body?.estado}»`);
        return successResponse(res, null, 'Contacto actualizado');
    }, 'Error al cambiar el estado del contacto'),

    listarCopia: manejar(async (req, res) => successResponse(res, await service.listarCopia()), 'Error al leer la lista de copia'),
    agregarCopia: manejar(async (req, res) => {
        const r = await service.agregarCopia(req.body || {}, actorId(req));
        auditar(req, 'FOMA_COPIA_ADD', 'cfg_foma_copia', r.id_copia, `agregó ${String(req.body?.email || '').trim().toLowerCase()} a la copia del FoMa`);
        return successResponse(res, r, 'Correo agregado a la copia');
    }, 'Error al agregar a la copia'),
    cambiarCopia: manejar(async (req, res) => {
        const id = idNum(req.params.id); if (!id) return errorResponse(res, 'No válido', 400);
        await service.cambiarCopia(id, req.body?.activo === true);
        auditar(req, 'FOMA_COPIA_ESTADO', 'cfg_foma_copia', id, `${req.body?.activo === true ? 'activó' : 'desactivó'} el correo ${id} de la copia del FoMa`);
        return successResponse(res, null, 'Copia actualizada');
    }, 'Error al actualizar la copia'),
    quitarCopia: manejar(async (req, res) => {
        const id = idNum(req.params.id); if (!id) return errorResponse(res, 'No válido', 400);
        await service.quitarCopia(id);
        auditar(req, 'FOMA_COPIA_DEL', 'cfg_foma_copia', id, `quitó el correo ${id} de la copia del FoMa`);
        return successResponse(res, null, 'Correo quitado de la copia');
    }, 'Error al quitar de la copia'),
};
