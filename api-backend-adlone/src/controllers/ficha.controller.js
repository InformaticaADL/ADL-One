import { cancelacionesDeAgenda, rutaDeFoto, reactivarMuestreo, estadoFomaCancelacion, generarFomaCancelacion, pdfFomaCancelacion } from '../services/cancelaciones.service.js';
import fs from 'node:fs';
import path from 'node:path';
import fichaService from '../services/ficha.service.js';
import informeLaboratorioService from '../services/informeLaboratorio.service.js';
import logger from '../utils/logger.js';
import { successResponse, errorResponse } from '../utils/response.js';
import { resolverGoogleMapsLink } from '../utils/resolverGoogleMapsLink.js';
import { acotarCuerpoGem, responderErrorGem } from '../middlewares/empresaGem.middleware.js';

// In-memory cache for resolved Google short URLs (goo.gl always resolves to the same destination)
const resolvedUrlCache = new Map();

// Varios coordinadores trabajan en simultáneo sobre el mismo calendario — sin esto, cada uno solo
// ve los cambios de los demás al recargar la página manualmente. Se emite a TODOS los clientes
// conectados (no a una room específica) porque cualquier coordinador puede estar mirando cualquier
// mes/vista del calendario en ese momento.
function notificarCalendarioActualizado() {
    if (global.io) global.io.emit('calendario:actualizado');
}

// Respuesta de error de las acciones con fotos (función suelta: los métodos del controlador se pasan a Express sin `this`)
function errorFoto(res, err, nombre) {
    if (err.statusCode === 403 || err.statusCode === 503) return responderErrorGem(res, err);
    logger.error(`Error in ${nombre} controller:`, err);
    return errorResponse(res, err.message || 'No se pudo completar la acción con la foto', [400, 404, 409, 502].includes(err.statusCode) ? err.statusCode : 500, err.message);
}

class FichaIngresoController {
    async getAll(_req, res) {
        try {
            const result = await fichaService.getAllFichas();
            return successResponse(res, result, 'Fichas obtenidas exitosamente');
        } catch (err) {
            logger.error('Error in getAll fichas controller:', err);
            return errorResponse(res, 'Error al obtener fichas', 500, err.message);
        }
    }

    async getDefaultAnalyses(_req, res) {
        try {
            const result = await fichaService.getDefaultTerrenoAnalyses();
            return successResponse(res, result, 'Análisis fijos por defecto');
        } catch (err) {
            logger.error('Error in getDefaultAnalyses controller:', err);
            return errorResponse(res, 'Error al obtener análisis por defecto', 500, err.message);
        }
    }

    async getEnProceso(req, res) {
        try {
            const { month, year } = req.query;
            const result = await fichaService.getEnProcesoFichas(month, year);
            return successResponse(res, result, 'Fichas en proceso obtenidas exitosamente');
        } catch (err) {
            logger.error('Error in getEnProceso fichas controller:', err);
            return errorResponse(res, 'Error al obtener fichas en proceso', 500, err.message);
        }
    }

    async resolveGoogleMaps(req, res) {
        const ALLOWED_HOSTS = new Set(['maps.google.com', 'www.google.com', 'goo.gl', 'maps.app.goo.gl']);
        try {
            const { url } = req.query;
            if (!url) {
                return successResponse(res, { finalUrl: null }, 'No URL provided');
            }
            let parsed;
            try { parsed = new URL(url); } catch {
                return errorResponse(res, 'URL inválida', 400);
            }
            if (!ALLOWED_HOSTS.has(parsed.hostname)) {
                return errorResponse(res, 'Dominio no permitido', 400);
            }

            // Return cached result immediately — goo.gl URLs never change destination
            if (resolvedUrlCache.has(url)) {
                return successResponse(res, { finalUrl: resolvedUrlCache.get(url), cached: true }, 'URL resolved (cached)');
            }

            const response = await fetch(url, { method: 'HEAD', redirect: 'follow' }).catch(() => null);
            const finalUrl = (response && response.url) ? response.url : url;
            resolvedUrlCache.set(url, finalUrl);
            return successResponse(res, { finalUrl }, 'URL resolved');
        } catch (err) {
            logger.error('Error resolving Google Maps URL:', err);
            return successResponse(res, { finalUrl: req.query.url }, 'Failed to resolve URL');
        }
    }

    async verificarLink(req, res) {
        try {
            const { link } = req.body;
            if (!link || typeof link !== 'string' || link.trim().length < 5) {
                return successResponse(res, { ok: false, motivo: 'invalido' });
            }
            const coords = await resolverGoogleMapsLink(link.trim());
            if (!coords) {
                return successResponse(res, { ok: false, motivo: 'no_extraible' });
            }
            return successResponse(res, { ok: true, lat: coords.lat, lon: coords.lon });
        } catch (err) {
            logger.error('Error in verificarLink:', err);
            return successResponse(res, { ok: false, motivo: 'no_extraible' });
        }
    }

    async create(req, res) {
        try {
            // Basic validation
            if (!req.body.antecedentes || !req.body.analisis) {
                return errorResponse(res, 'Datos incompletos: Faltan antecedentes o análisis', 400);
            }

            // Inject authenticated user if available
            const data = { ...req.body };
            if (req.user) {
                data.user = req.user;
            }

            // Resolve Google Maps coordinates before saving
            const refGoogle = data.antecedentes?.refGoogle?.trim();
            let ubicacion_lat = null, ubicacion_lon = null;
            if (refGoogle) {
                try {
                    const coords = await resolverGoogleMapsLink(refGoogle);
                    if (coords) {
                        ubicacion_lat = coords.lat;
                        ubicacion_lon = coords.lon;
                    } else {
                        logger.info(`[ficha-create] referencia="${refGoogle}" coords=null reason="no_pattern_matched"`);
                    }
                } catch (e) {
                    logger.warn(`[ficha-create] Error resolving link: ${e.message}`);
                }
            }
            data.antecedentes = { ...data.antecedentes, ubicacion_lat, ubicacion_lon };

            const result = await fichaService.createFicha(data);
            notificarCalendarioActualizado();
            return successResponse(res, { ...result, ubicacion_lat, ubicacion_lon }, 'Ficha creada exitosamente', 201);
        } catch (err) {
            logger.error('Error in create ficha controller:', err);
            return errorResponse(res, 'Error al crear la ficha de ingreso', 500, err.message);
        }
    }

    // Visita con varios puntos: crea una ficha por punto (cada punto puede traer sus propios antecedentes y análisis; el costo
    // operativo se reparte entre los puntos) y las agrupa.
    async createGrupo(req, res) {
        try {
            if (!req.body.antecedentes || !req.body.analisis) {
                return errorResponse(res, 'Datos incompletos: Faltan antecedentes o análisis', 400);
            }
            const data = { ...req.body };
            if (req.user) data.user = req.user;

            // Coordenadas de cada punto a partir de su enlace de Google Maps (igual que en la creación simple).
            const resolver = async (ref) => {
                const link = String(ref || '').trim();
                if (!link) return { lat: null, lon: null };
                try {
                    const coords = await resolverGoogleMapsLink(link);
                    return coords ? { lat: coords.lat, lon: coords.lon } : { lat: null, lon: null };
                } catch (e) {
                    logger.warn(`[ficha-create-grupo] Error resolving link: ${e.message}`);
                    return { lat: null, lon: null };
                }
            };
            const base = await resolver(data.antecedentes?.refGoogle);
            data.antecedentes = { ...data.antecedentes, ubicacion_lat: base.lat, ubicacion_lon: base.lon };
            if (Array.isArray(data.puntosAdicionales)) {
                data.puntosAdicionales = await Promise.all(data.puntosAdicionales.map(async (p) => {
                    const c = await resolver(p.refGoogle);
                    return { ...p, ubicacion_lat: c.lat, ubicacion_lon: c.lon };
                }));
            }

            const result = await fichaService.createFichaGrupo(data);
            notificarCalendarioActualizado();
            return successResponse(res, result, result.message || 'Ficha creada exitosamente', 201);
        } catch (err) {
            logger.error('Error in createGrupo ficha controller:', err);
            return errorResponse(res, err.statusCode ? err.message : 'Error al crear la visita con varios puntos', err.statusCode || 500, err.message);
        }
    }

    async agrupar(req, res) {
        try {
            const result = await fichaService.agruparFichas({ ids: req.body?.ids, user: req.user, nota: req.body?.nota, conservarOrden: !!req.body?.conservarOrden });
            notificarCalendarioActualizado();
            return successResponse(res, result, 'Fichas agrupadas');
        } catch (err) {
            logger.error('Error in agrupar fichas controller:', err);
            return errorResponse(res, err.statusCode ? err.message : 'Error al agrupar las fichas', err.statusCode || 500, err.message);
        }
    }

    async desagrupar(req, res) {
        try {
            const result = await fichaService.desagruparGrupo(req.body?.id_grupo, req.user);
            notificarCalendarioActualizado();
            return successResponse(res, result, 'Grupo deshecho');
        } catch (err) {
            logger.error('Error in desagrupar controller:', err);
            return errorResponse(res, err.statusCode ? err.message : 'Error al deshacer el grupo', err.statusCode || 500, err.message);
        }
    }

    // Otros puntos de la visita que comparten un muestreo (para cancelarlos juntos desde el calendario).
    async getPuntosVisita(req, res) {
        try {
            const modo = req.query.modo === 'ejecutados' ? 'ejecutados' : 'cancelables';
            const result = await fichaService.getPuntosDeVisitaDeAgenda(req.params.idAgendamam, modo);
            return successResponse(res, result, 'Puntos de la visita');
        } catch (err) {
            logger.error('Error in getPuntosVisita controller:', err);
            return errorResponse(res, err.statusCode ? err.message : 'Error al obtener los puntos de la visita', err.statusCode || 500, err.message);
        }
    }

    async getAcompanante(req, res) {
        try {
            return successResponse(res, await fichaService.getAcompananteVisita(req.params.id), 'Acompañante de la visita');
        } catch (err) {
            logger.error('Error in getAcompanante controller:', err);
            return errorResponse(res, 'Error al obtener el acompañante', 500, err.message);
        }
    }

    async setAcompanante(req, res) {
        try {
            const result = await fichaService.setAcompananteVisita(req.params.id, req.body?.id_muestreador, req.user);
            return successResponse(res, result, 'Acompañante guardado');
        } catch (err) {
            logger.error('Error in setAcompanante controller:', err);
            return errorResponse(res, err.statusCode ? err.message : 'Error al guardar el acompañante', err.statusCode || 500, err.message);
        }
    }

    async getProgramacion(req, res) {
        try {
            const id = Number(req.params.id);
            if (!Number.isInteger(id) || id <= 0) return errorResponse(res, 'ID de ficha inválido', 400);
            const result = await fichaService.getProgramacionFicha(id);
            return successResponse(res, result, 'Programación y ejecución de la ficha');
        } catch (err) {
            logger.error('Error in getProgramacion controller:', err);
            return errorResponse(res, 'Error al obtener la programación de la ficha', 500, err.message);
        }
    }

    async getGrupo(req, res) {
        try {
            const result = await fichaService.getGrupoDeFicha(req.params.id);
            return successResponse(res, result, 'Grupo de la ficha');
        } catch (err) {
            logger.error('Error in getGrupo controller:', err);
            return errorResponse(res, 'Error al obtener el grupo', 500, err.message);
        }
    }

    async getById(req, res) {
        try {
            const { id } = req.params;
            if (!id) {
                return errorResponse(res, 'ID de ficha requerido', 400);
            }

            logger.info(`Solicitando ficha ID: ${id}`);
            const result = await fichaService.getFichaById(id);
            if (!result) {
                return errorResponse(res, 'Ficha no encontrada', 404);
            }

            // Los valores (UF) solo los ve quien tiene FI_EXP_VER_UF (Comercial, Informática, Gerencia Técnica). A los demás (Coordinación, Técnica…)
            // no se les envían: ocultarlos solo en la pantalla no basta, se podían leer desde el navegador.
            if (!(req.user?.permissions || []).includes('FI_EXP_VER_UF') && Array.isArray(result.detalles)) {
                result.detalles = result.detalles.map((d) => ({ ...d, uf_individual: 0 }));
            }

            return successResponse(res, result, 'Ficha recuperada exitosamente');
        } catch (err) {
            logger.error('Error in getById ficha controller:', err);
            return errorResponse(res, 'Error al recuperar la ficha', 500, err.message);
        }
    }

    async getHistorial(req, res) {
        try {
            const { id } = req.params;
            const result = await fichaService.getHistorial(id);
            return successResponse(res, result, 'Historial recuperado exitosamente');
        } catch (err) {
            logger.error('Error in getHistorial controller:', err);
            return errorResponse(res, 'Error al obtener historial', 500, err.message);
        }
    }

    async approve(req, res) {
        try {
            const { id } = req.params;
            const { observaciones, indicacionMuestreador } = req.body;
            const userData = req.user || { id: 0 };

            // Una ficha que es punto de una visita nunca se aprueba ni se rechaza sola: se aplica a todos los puntos de la visita.
            if (await fichaService.esParteDeVisita(id)) {
                const resultVisita = await fichaService.aprobarVisita(id, { observaciones, indicacionMuestreador, etapa: 'tecnica' }, userData);
                return successResponse(res, resultVisita, 'Visita aceptada');
            }

            const result = await fichaService.approveFicha(id, { observaciones, indicacionMuestreador }, userData);
            return successResponse(res, result, 'Ficha aceptada exitosamente');
        } catch (err) {
            logger.error('Error in approve ficha controller:', err);
            return errorResponse(res, err.statusCode ? err.message : 'Error al aceptar la ficha', err.statusCode || 500, err.message);
        }
    }

    async reject(req, res) {
        try {
            const { id } = req.params;
            const { observaciones, indicacionMuestreador } = req.body;
            const userData = req.user || { id: 0 };

            // Una ficha que es punto de una visita nunca se aprueba ni se rechaza sola: se aplica a todos los puntos de la visita.
            if (await fichaService.esParteDeVisita(id)) {
                const resultVisita = await fichaService.rechazarVisita(id, { observaciones, indicacionMuestreador, etapa: 'tecnica' }, userData);
                return successResponse(res, resultVisita, 'Visita devuelta a Comercial');
            }

            const result = await fichaService.rejectFicha(id, { observaciones, indicacionMuestreador }, userData);
            return successResponse(res, result, 'Ficha rechazada exitosamente');
        } catch (err) {
            logger.error('Error in reject ficha controller:', err);
            return errorResponse(res, err.statusCode ? err.message : 'Error al rechazar la ficha', err.statusCode || 500, err.message);
        }
    }

    // Aprueba todos los puntos de la visita de la ficha (etapa técnica o de coordinación)
    async aprobarVisita(req, res) {
        try {
            const { id } = req.params;
            const { observaciones, indicacionMuestreador } = req.body;
            const etapa = req.params.etapa === 'coordinacion' ? 'coordinacion' : 'tecnica';
            const userData = req.user || { id: 0 };
            const result = await fichaService.aprobarVisita(id, { observaciones, indicacionMuestreador, etapa }, userData);
            return successResponse(res, result, 'Visita aprobada');
        } catch (err) {
            logger.error('Error in aprobarVisita controller:', err);
            return errorResponse(res, err.statusCode ? err.message : 'Error al aprobar la visita', err.statusCode || 500, err.message);
        }
    }

    // Cancela la visita completa (duplicada o creada por error): todos sus puntos, con un motivo
    async cancelarVisita(req, res) {
        try {
            const { id } = req.params;
            const { idMotivo, observacion } = req.body || {};
            const result = await fichaService.cancelarVisita(id, { idMotivo, observacion }, req.user || { id: 0 });
            return successResponse(res, result, 'Visita cancelada');
        } catch (err) {
            logger.error('Error in cancelarVisita controller:', err);
            return errorResponse(res, err.statusCode ? err.message : 'Error al cancelar la visita', err.statusCode || 500, err.message);
        }
    }

    // Cancelaciones de un muestreo: quién, cuándo, por qué y fotos; y deshacerlas
    async cancelacionesDeAgenda(req, res) {
        try {
            return successResponse(res, await cancelacionesDeAgenda(Number(req.params.idAgenda)), 'Cancelaciones del muestreo');
        } catch (err) {
            logger.error('Error in cancelacionesDeAgenda:', err);
            return errorResponse(res, 'Error al obtener las cancelaciones', 500, err.message);
        }
    }

    async fotoDeCancelacion(req, res) {
        try {
            const ruta = await rutaDeFoto(Number(req.params.idFoto));
            if (!ruta || !fs.existsSync(ruta)) return errorResponse(res, 'La foto no está disponible en este servidor', 404);
            return res.sendFile(path.resolve(ruta));
        } catch (err) {
            logger.error('Error in fotoDeCancelacion:', err);
            return errorResponse(res, 'Error al abrir la foto', 500, err.message);
        }
    }

    // FoMa de una visita cancelada (sin firmas cuando se cancela desde la oficina): estado, generar y enviar, y ver el PDF
    async estadoFomaCancelacion(req, res) {
        try {
            return successResponse(res, await estadoFomaCancelacion(req.params.lote), 'Estado del FoMa de la cancelación');
        } catch (err) {
            logger.error('Error in estadoFomaCancelacion:', err);
            return errorResponse(res, err.statusCode ? err.message : 'No se pudo consultar el FoMa de la cancelación', err.statusCode || 500, err.message);
        }
    }

    async generarFomaCancelacion(req, res) {
        try {
            const r = await generarFomaCancelacion(req.params.lote, req.user || { id: 0 }, { enviar: req.body?.enviar !== false });
            logger.info(`FoMa de cancelación ${req.params.lote} generado desde ADL ONE por ${req.user && (req.user.username || req.user.email || req.user.id)}; enviado=${r.enviado}`);
            return successResponse(res, r, r.enviado ? 'FoMa de cancelación enviado al cliente' : 'FoMa de cancelación generado');
        } catch (err) {
            logger.error('Error in generarFomaCancelacion:', err);
            return errorResponse(res, err.statusCode ? err.message : 'No se pudo generar el FoMa de la cancelación', err.statusCode || 500, err.message);
        }
    }

    async pdfFomaCancelacion(req, res) {
        try {
            const pdf = await pdfFomaCancelacion(req.params.lote);
            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Content-Disposition', 'inline; filename="FoMa-cancelacion.pdf"');
            return res.send(pdf);
        } catch (err) {
            logger.error('Error in pdfFomaCancelacion:', err);
            return errorResponse(res, err.statusCode ? err.message : 'No se pudo abrir el FoMa de la cancelación', err.statusCode || 500, err.message);
        }
    }

    async reactivarMuestreo(req, res) {
        try {
            return successResponse(res, await reactivarMuestreo(Number(req.params.idAgenda), req.user || { id: 0 }), 'Muestreo reactivado');
        } catch (err) {
            logger.error('Error in reactivarMuestreo:', err);
            return errorResponse(res, err.statusCode ? err.message : 'Error al reactivar el muestreo', err.statusCode || 500, err.message);
        }
    }

    // «Editar visita»: quita puntos de la visita (cada uno se cancela con un motivo)
    async quitarPuntosVisita(req, res) {
        try {
            const { id } = req.params;
            const { ids, idMotivo, observacion } = req.body || {};
            const result = await fichaService.quitarPuntosDeVisita(id, { ids, idMotivo, observacion }, req.user || { id: 0 });
            return successResponse(res, result, 'Puntos quitados de la visita');
        } catch (err) {
            logger.error('Error in quitarPuntosVisita controller:', err);
            return errorResponse(res, err.statusCode ? err.message : 'Error al quitar los puntos', err.statusCode || 500, err.message);
        }
    }

    // «Editar visita»: agrega puntos nuevos (cada uno, una ficha más de la visita)
    async agregarPuntosVisita(req, res) {
        try {
            const { id } = req.params;
            const { antecedentes, puntos, observaciones } = req.body || {};
            const result = await fichaService.agregarPuntosAVisita(id, { antecedentes, puntos, observaciones }, req.user || { id: 0 });
            return successResponse(res, result, 'Puntos agregados a la visita');
        } catch (err) {
            logger.error('Error in agregarPuntosVisita controller:', err);
            return errorResponse(res, err.statusCode ? err.message : 'Error al agregar los puntos', err.statusCode || 500, err.message);
        }
    }

    // «Editar visita»: antecedentes comunes y/o análisis y precio de cada punto
    async actualizarVisita(req, res) {
        try {
            const { id } = req.params;
            const { antecedentes, analisisPorFicha, observaciones } = req.body || {};
            const result = await fichaService.actualizarVisita(id, { antecedentes, analisisPorFicha, observaciones }, req.user || { id: 0 });
            return successResponse(res, result, 'Visita actualizada');
        } catch (err) {
            logger.error('Error in actualizarVisita controller:', err);
            return errorResponse(res, err.statusCode ? err.message : 'Error al actualizar la visita', err.statusCode || 500, err.message);
        }
    }

    // Solo la observación de la ficha (no pasa de nuevo por validación)
    async actualizarObservacionComercial(req, res) {
        try {
            const result = await fichaService.actualizarObservacionComercial(req.params.id, req.body?.observacion, req.user || { id: 0 });
            return successResponse(res, result, 'Observación actualizada');
        } catch (err) {
            logger.error('Error in actualizarObservacionComercial controller:', err);
            return errorResponse(res, err.statusCode ? err.message : 'Error al guardar la observación', err.statusCode || 500, err.message);
        }
    }

    // Observación para el muestreador de uno o varios puntos de la visita
    // Suma una observación para el muestreador (Técnica o Coordinación) sin validar la ficha
    async agregarIndicacionMuestreador(req, res) {
        try {
            const etapa = req.params.etapa === 'coordinacion' ? 'coordinacion' : 'tecnica';
            const result = await fichaService.agregarIndicacionMuestreador(req.params.id, { texto: req.body?.texto, etapa }, req.user || { id: 0 });
            return successResponse(res, result, 'Observación guardada');
        } catch (err) {
            logger.error('Error in agregarIndicacionMuestreador controller:', err);
            return errorResponse(res, err.statusCode ? err.message : 'Error al guardar la observación', err.statusCode || 500, err.message);
        }
    }

    async actualizarObservacionMuestreador(req, res) {
        try {
            const result = await fichaService.actualizarObservacionMuestreador(req.params.id, req.body?.cambios, req.user || { id: 0 });
            return successResponse(res, result, 'Observación para el muestreador actualizada');
        } catch (err) {
            logger.error('Error in actualizarObservacionMuestreador controller:', err);
            return errorResponse(res, err.statusCode ? err.message : 'Error al guardar la observación para el muestreador', err.statusCode || 500, err.message);
        }
    }

    // Edita nombre, zona, coordenadas y mapa de los puntos de una visita (solo esos campos)
    async actualizarPuntosVisita(req, res) {
        try {
            const { id } = req.params;
            const result = await fichaService.actualizarPuntosVisita(id, req.body?.puntos, req.user || { id: 0 });
            return successResponse(res, result, 'Puntos actualizados');
        } catch (err) {
            logger.error('Error in actualizarPuntosVisita controller:', err);
            return errorResponse(res, err.statusCode ? err.message : 'Error al actualizar los puntos', err.statusCode || 500, err.message);
        }
    }

    // Devuelve a Comercial todos los puntos de la visita de la ficha (etapa técnica o de coordinación)
    async rechazarVisita(req, res) {
        try {
            const { id } = req.params;
            const { observaciones, indicacionMuestreador } = req.body;
            const etapa = req.params.etapa === 'coordinacion' ? 'coordinacion' : 'tecnica';
            const userData = req.user || { id: 0 };
            const result = await fichaService.rechazarVisita(id, { observaciones, indicacionMuestreador, etapa }, userData);
            return successResponse(res, result, 'Visita devuelta a Comercial');
        } catch (err) {
            logger.error('Error in rechazarVisita controller:', err);
            return errorResponse(res, err.statusCode ? err.message : 'Error al devolver la visita', err.statusCode || 500, err.message);
        }
    }

    async approveCoordinacion(req, res) {
        try {
            const { id } = req.params;
            const { observaciones, indicacionMuestreador } = req.body;
            const userData = req.user || { id: 0 };

            // Una ficha que es punto de una visita nunca se aprueba ni se rechaza sola: se aplica a todos los puntos de la visita.
            if (await fichaService.esParteDeVisita(id)) {
                const resultVisita = await fichaService.aprobarVisita(id, { observaciones, indicacionMuestreador, etapa: 'coordinacion' }, userData);
                return successResponse(res, resultVisita, 'Visita aceptada por coordinación');
            }

            const result = await fichaService.approveCoordinacion(id, { observaciones, indicacionMuestreador }, userData);
            return successResponse(res, result, 'Ficha aceptada por coordinación exitosamente');
        } catch (err) {
            logger.error('Error in approveCoordinacion controller:', err);
            return errorResponse(res, err.statusCode ? err.message : 'Error al aceptar la ficha desde coordinación', err.statusCode || 500, err.message);
        }
    }

    async reviewCoordinacion(req, res) {
        try {
            const { id } = req.params;
            const { observaciones, indicacionMuestreador } = req.body;
            const userData = req.user || { id: 0 };

            // Una ficha que es punto de una visita nunca se aprueba ni se rechaza sola: se aplica a todos los puntos de la visita.
            if (await fichaService.esParteDeVisita(id)) {
                const resultVisita = await fichaService.rechazarVisita(id, { observaciones, indicacionMuestreador, etapa: 'coordinacion' }, userData);
                return successResponse(res, resultVisita, 'Visita devuelta a Comercial');
            }

            const result = await fichaService.reviewCoordinacion(id, { observaciones, indicacionMuestreador }, userData);
            return successResponse(res, result, 'Ficha enviada a revisión exitosamente');
        } catch (err) {
            logger.error('Error in reviewCoordinacion controller:', err);
            return errorResponse(res, err.statusCode ? err.message : 'Error al enviar la ficha a revisión', err.statusCode || 500, err.message);
        }
    }

    async updateAgenda(req, res) {
        try {
            const { id } = req.params;
            const { idMuestreador, fecha, observaciones } = req.body;
            const userData = req.user || { id: 0 };

            const result = await fichaService.updateAgenda(id, { idMuestreador, fecha, observaciones }, userData);
            notificarCalendarioActualizado();
            return successResponse(res, result, 'Agenda actualizada correctamente');
        } catch (err) {
            logger.error('Error in updateAgenda controller:', err);
            return errorResponse(res, 'Error al actualizar agenda', 500, err.message);
        }
    }

    async getForAssignment(_req, res) {
        try {
            const result = await fichaService.getForAssignment();
            return successResponse(res, result, 'Fichas para asignación obtenidas exitosamente');
        } catch (err) {
            logger.error('Error in getForAssignment controller:', err);
            return errorResponse(res, 'Error al obtener fichas para asignación', 500, err.message);
        }
    }

    async getAssignmentDetail(req, res) {
        try {
            const { id } = req.params;
            const { idEstadoMuestreo } = req.query; // Optional query param

            // Default to '1' (Por Asignar) if not provided, or handle logic
            const estado = idEstadoMuestreo ? parseInt(idEstadoMuestreo) : 1;

            const result = await fichaService.getForAssignmentDetail(id, estado);
            return successResponse(res, result, 'Detalle de asignación obtenido exitosamente');
        } catch (err) {
            logger.error('Error in getAssignmentDetail controller:', err);
            return errorResponse(res, 'Error al obtener detalle de asignación', 500, err.message);
        }
    }

    async batchUpdateAgenda(req, res) {
        try {
            const userData = req.user || { id: 0 };
            // Extract reactivating flag from payload; default to false if not present
            const { reactivating = false } = req.body;

            // Pass the flag along with the request body to the service
            const result = await fichaService.batchUpdateAgenda({
                ...req.body,
                user: userData,
                reactivating
            });
            notificarCalendarioActualizado();
            return successResponse(res, result, 'Asignaciones actualizadas exitosamente');
        } catch (err) {
            logger.error('Error in batchUpdateAgenda controller:', err);
            return errorResponse(res, 'Error al actualizar asignaciones', 500, err.message);
        }
    }

    async cancelSampling(req, res) {
        try {
            const { idAgenda, idFicha, motivo_cancelacion, idMotivoCancelacion, tambien } = req.body;
            const userData = req.user || { id: 0 };

            // Otros puntos de la misma visita que se cancelan junto con este (mismo muestreo, mismo motivo y observación).
            const extras = Array.isArray(tambien) ? [...new Set(tambien.map(Number).filter((n) => Number.isInteger(n) && n > 0))] : [];
            let permitidos = new Map();
            if (extras.length > 0) {
                const lista = await fichaService.getPuntosDeVisitaDeAgenda(idAgenda);
                permitidos = new Map(lista.map((p) => [p.id_agenda, p]));
                if (extras.some((id) => !permitidos.has(id))) {
                    return errorResponse(res, 'Alguno de los puntos indicados no pertenece a esta visita o ya no se puede cancelar', 400);
                }
            }

            const nombresExtras = extras.map((id) => permitidos.get(id).punto || `ficha ${permitidos.get(id).id_ficha}`);
            const obsPrincipal = extras.length > 0
                ? `${String(motivo_cancelacion || '').trim()} (se cancelan también los puntos: ${nombresExtras.join(', ')})`
                : motivo_cancelacion;
            const result = await fichaService.cancelAgendaSampling(idAgenda, idFicha, userData, obsPrincipal, idMotivoCancelacion, { otrosPuntos: nombresExtras });

            const cancelados = [Number(idAgenda)];
            const fallidos = [];
            for (const id of extras) {
                const p = permitidos.get(id);
                try {
                    await fichaService.cancelAgendaSampling(p.id_agenda, p.id_ficha, userData,
                        `${String(motivo_cancelacion || '').trim()} (cancelado junto con otros puntos de la visita)`, idMotivoCancelacion, { sinNotificar: true });
                    cancelados.push(id);
                } catch (e) {
                    logger.warn(`[cancel-sampling] no se pudo cancelar el punto ${p.punto || p.id_ficha}: ${e.message}`);
                    fallidos.push({ id_agenda: id, punto: p.punto || null, error: e.message });
                }
            }
            notificarCalendarioActualizado();
            return successResponse(res, { ...result, cancelados, fallidos },
                fallidos.length > 0 ? 'Muestreo cancelado, pero algunos puntos de la visita no se pudieron cancelar' : 'Muestreo cancelado exitosamente');
        } catch (err) {
            logger.error('Error in cancelSampling controller:', err);
            return errorResponse(res, 'Error al cancelar el muestreo', 500, err.message);
        }
    }
    // Portada del usuario: lo que le toca atender según sus permisos (todo en visitas).
    async getResumenInicio(req, res) {
        try {
            const data = await fichaService.getResumenInicio({ userId: req.user?.id, permisos: req.user?.permissions || [] });
            return successResponse(res, data, 'Resumen de inicio');
        } catch (err) {
            logger.error('Error in getResumenInicio controller:', err);
            return errorResponse(res, 'Error al cargar el resumen de inicio', 500, err.message);
        }
    }

    // Dashboard Operativo (contado en visitas): embudo por etapa y agenda reciente.
    async getDashboardOperativo(req, res) {
        try {
            const data = await fichaService.getDashboardOperativo({ atras: req.query.atras, adelante: req.query.adelante });
            return successResponse(res, data, 'Dashboard operativo');
        } catch (err) {
            logger.error('Error in getDashboardOperativo controller:', err);
            return errorResponse(res, 'Error al cargar el dashboard operativo', 500, err.message);
        }
    }

    // Aviso previo a crear: fichas parecidas ya creadas (mismo cliente, centro, objetivo y punto). No bloquea.
    async posiblesDuplicadas(req, res) {
        try {
            const { cliente, centro, objetivo, puntos, dias } = req.query;
            const lista = await fichaService.buscarPosiblesDuplicadas({
                idCliente: cliente, idCentro: centro, idObjetivo: objetivo,
                puntos: String(puntos || '').split('|'), dias: dias ? Number(dias) : 30,
            });
            return successResponse(res, lista, 'Posibles fichas duplicadas');
        } catch (err) {
            logger.error('Error in posiblesDuplicadas controller:', err);
            return errorResponse(res, 'Error al buscar fichas parecidas', 500, err.message);
        }
    }

    // Cancelar una ficha completa con motivo (p. ej. una ficha duplicada). No borra nada.
    async cancelFicha(req, res) {
        try {
            const { idMotivo, observacion } = req.body || {};
            const result = await fichaService.cancelarFicha({ id: req.params.id, idMotivo, observacion, user: req.user || { id: 0 } });
            notificarCalendarioActualizado();
            return successResponse(res, result, 'Ficha cancelada correctamente');
        } catch (err) {
            logger.error('Error in cancelFicha controller:', err);
            return errorResponse(res, err.statusCode ? err.message : 'Error al cancelar la ficha', err.statusCode || 500, err.message);
        }
    }

    // Quitar la asignación (responsable y fecha): el servicio vuelve a quedar pendiente de coordinar. Distinto de cancelar.
    async unassignAgenda(req, res) {
        try {
            const { idsAgenda, observacion } = req.body || {};
            const result = await fichaService.desasignarAgendas({ idsAgenda, user: req.user || { id: 0 }, observacion });
            notificarCalendarioActualizado();
            const n = result.desasignados.length;
            return successResponse(res, result, n > 1 ? `Se quitó la asignación de ${n} puntos; quedan pendientes de coordinar` : 'Asignación quitada; el servicio queda pendiente de coordinar');
        } catch (err) {
            logger.error('Error in unassignAgenda controller:', err);
            return errorResponse(res, err.statusCode ? err.message : 'Error al quitar la asignación', err.statusCode || 500, err.message);
        }
    }

    async update(req, res) {
        try {
            const { id } = req.params;
            const updateData = { ...req.body };
            const userData = req.user || { id: 0 };

            // Resolve Google Maps coordinates on every edit
            const refGoogle = updateData.antecedentes?.refGoogle?.trim();
            let ubicacion_lat = null, ubicacion_lon = null;
            if (refGoogle) {
                try {
                    const coords = await resolverGoogleMapsLink(refGoogle);
                    if (coords) {
                        ubicacion_lat = coords.lat;
                        ubicacion_lon = coords.lon;
                    } else {
                        logger.info(`[ficha-update] id=${id} referencia="${refGoogle}" coords=null reason="no_pattern_matched"`);
                    }
                } catch (e) {
                    logger.warn(`[ficha-update] Error resolving link: ${e.message}`);
                }
            }
            updateData.antecedentes = { ...updateData.antecedentes, ubicacion_lat, ubicacion_lon };

            const result = await fichaService.updateFicha(id, updateData, userData);
            notificarCalendarioActualizado();
            return successResponse(res, result, 'Ficha actualizada exitosamente');
        } catch (err) {
            logger.error('Error in update ficha controller:', err);
            return errorResponse(res, 'Error al actualizar la ficha', 500, err.message);
        }
    }

    async getSamplingEquipos(req, res) {
        try {
            const { id } = req.params;
            const { correlativo } = req.query;
            if (!id || !correlativo) {
                return errorResponse(res, 'ID de ficha y correlativo requeridos', 400);
            }

            const result = await fichaService.getSamplingEquipos(id, correlativo);
            return successResponse(res, result, 'Equipos del muestreo obtenidos exitosamente');
        } catch (err) {
            logger.error('Error in getSamplingEquipos controller:', err);
            return errorResponse(res, 'Error al obtener equipos del muestreo', 500, err.message);
        }
    }
    async downloadPdf(req, res) {
        try {
            const { id } = req.params;
            if (!id) {
                return errorResponse(res, 'ID de ficha requerido', 400);
            }

            const pdfBuffer = await fichaService.generateFichaPdfBuffer(id);

            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Content-Disposition', `attachment; filename="ficha_${id}.pdf"`);
            res.send(pdfBuffer);
            
        } catch (err) {
            logger.error('Error in downloadPdf ficha controller:', err);
            return errorResponse(res, 'Error al generar el PDF de la ficha', 500, err.message);
        }
    }

    async downloadExcel(req, res) {
        try {
            const { id } = req.params;
            if (!id) {
                return errorResponse(res, 'ID de ficha requerido', 400);
            }

            const excelBuffer = await fichaService.generateFichaExcelBuffer(id);

            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', `attachment; filename="ficha_${id}.xlsx"`);
            res.send(excelBuffer);
            
        } catch (err) {
            logger.error('Error in downloadExcel ficha controller:', err);
            return errorResponse(res, 'Error al generar el Excel de la ficha', 500, err.message);
        }
    }
    async getMuestreosEjecutados(req, res) {
        try {
            const result = await fichaService.getMuestreosEjecutados(req.user);
            return successResponse(res, result, 'Muestreos ejecutados obtenidos exitosamente');
        } catch (err) {
            if (err.statusCode === 503) return errorResponse(res, err.message, 503); // la web de la lista de empresas no respondió: no se muestra nada
            logger.error('Error in getMuestreosEjecutados controller:', err);
            return errorResponse(res, 'Error al obtener muestreos ejecutados', 500, err.message);
        }
    }

    async updateRealizadoGem(req, res) {
        try {
            const { idAgendamam } = req.params;
            const { isRealizado } = req.body;
            const userData = req.user || { id: 0 };
            
            if (!idAgendamam) {
                return errorResponse(res, 'ID de agenda requerido', 400);
            }

            // Restrict to users with the GEM_REALIZADO permission
            const userPermissions = userData.permissions || [];
            const hasGemPermission = userPermissions.includes('GEM_REALIZADO');
            if (!hasGemPermission) {
                return errorResponse(res, 'No tienes permiso para realizar esta acción', 403);
            }

            const result = await fichaService.updateRealizadoGem(idAgendamam, userData, isRealizado);
            notificarCalendarioActualizado();
            return successResponse(res, result, 'Estado de realizado actualizado exitosamente');
        } catch (err) {
            logger.error('Error in updateRealizadoGem controller:', err);
            return errorResponse(res, 'Error al actualizar estado realizado', 500, err.message);
        }
    }

    async revertirRealizadoGem(req, res) {
        try {
            const result = await fichaService.revertirRealizadoGem(req.params.idAgendamam, req.body?.motivo, req.user || { id: 0 });
            notificarCalendarioActualizado();
            return successResponse(res, result, 'Se revirtió «Realizado por GEM»');
        } catch (err) {
            if (err.statusCode && err.statusCode < 500) return errorResponse(res, err.message, err.statusCode);
            logger.error('Error in revertirRealizadoGem controller:', err);
            return errorResponse(res, 'Error al revertir «Realizado por GEM»', 500, err.message);
        }
    }

    async updateCasoAdlab(req, res) {
        try {
            const { idAgendamam } = req.params;
            const { casoAdlab, alcance, idsAgenda } = req.body;

            if (!idAgendamam) {
                return errorResponse(res, 'ID de agenda requerido', 400);
            }
            if (alcance !== undefined && !['punto', 'visita', 'puntos'].includes(alcance)) {
                return errorResponse(res, 'El alcance del OI debe ser punto, visita o puntos', 400);
            }
            if (idsAgenda !== undefined && !(Array.isArray(idsAgenda) && idsAgenda.every((n) => Number.isInteger(Number(n))))) {
                return errorResponse(res, 'idsAgenda debe ser una lista de números', 400);
            }
            if (!casoAdlab || typeof casoAdlab !== 'string' || casoAdlab.trim().length === 0) {
                return errorResponse(res, 'El código de caso (caso_adlab) es obligatorio', 400);
            }
            if (casoAdlab.trim().length > 10) {
                return errorResponse(res, 'El código de caso no puede superar los 10 caracteres', 400);
            }

            const antes = await informeLaboratorioService.antesDeAsignar(idAgendamam);
            const result = await fichaService.updateCasoAdlab(idAgendamam, casoAdlab.trim(), { alcance, idsAgenda });
            await informeLaboratorioService.registrarAsignacionOi(antes, req.user);
            return successResponse(res, result, 'Código de caso asignado exitosamente');
        } catch (err) {
            logger.error('Error in updateCasoAdlab controller:', err);
            return errorResponse(res, err.message || 'Error al asignar el código de caso', 500, err.message);
        }
    }

    // Valor por defecto del programa y otros puntos de la visita, para preguntar a qué puntos va el OI
    async getOpcionesOi(req, res) {
        try {
            const result = await fichaService.getOpcionesOi(req.params.idAgendamam);
            return successResponse(res, result, 'Opciones de OI');
        } catch (err) {
            logger.error('Error in getOpcionesOi controller:', err);
            return errorResponse(res, err.message || 'Error al leer las opciones del OI', err.status || 500, err.message);
        }
    }

    // Agrega a los muestreos ya asignados los equipos nuevos del muestreador (o de todos los muestreadores si no se indica)
    async sincronizarEquipos(req, res) {
        try {
            const { idMuestreador, idFicha } = req.body || {};
            const result = await fichaService.sincronizarEquiposMuestreo({ idMuestreador, idFicha, user: req.user || { id: 0 } });
            return successResponse(res, result, result.agregados > 0 ? 'Equipos actualizados' : 'No había equipos nuevos que agregar');
        } catch (err) {
            logger.error('Error in sincronizarEquipos controller:', err);
            return errorResponse(res, 'Error al actualizar los equipos', 500, err.message);
        }
    }

    async getExecutionDetail(req, res) {
        try {
            const { id } = req.params;
            const { correlativo } = req.query;
            if (!id || !correlativo) {
                return errorResponse(res, 'ID de ficha y correlativo requeridos', 400);
            }

            const result = await fichaService.getExecutionDetail(id, correlativo);
            // Los valores (UF) solo los ve quien tiene FI_EXP_VER_UF.
            if (!(req.user?.permissions || []).includes('FI_EXP_VER_UF') && result && Array.isArray(result.analisis)) {
                result.analisis = result.analisis.map((a) => ({ ...a, uf_individual: 0 }));
            }
            return successResponse(res, result, 'Detalle de ejecución obtenido exitosamente');
        } catch (err) {
            logger.error('Error in getExecutionDetail controller:', err);
            return errorResponse(res, 'Error al obtener detalle de ejecución', 500, err.message);
        }
    }

    async enviarDocumentoManual(req, res) {
        try {
            const { idFicha, correlativo, documento, idsPuntos } = req.body;
            const userData = req.user || { id: 0 };
            
            if (!idFicha || !correlativo || !documento) {
                return errorResponse(res, 'Faltan datos requeridos (idFicha, correlativo, documento)', 400);
            }
            await acotarCuerpoGem(req, { fichas: [idFicha] });

            const result = await fichaService.enviarDocumentosManual({ 
                idFicha, 
                correlativo, 
                documento,
                idsPuntos,
                user: userData 
            });
            
            return successResponse(res, result, 'Documento enviado exitosamente');
        } catch (err) {
            if (err.statusCode === 403 || err.statusCode === 503) return responderErrorGem(res, err);
            logger.error('Error in enviarDocumentoManual controller:', err);
            return errorResponse(res, err.message || 'Error al enviar el documento', [400, 404, 502].includes(err.statusCode) ? err.statusCode : 500, err.message);
        }
    }

    // A quién irá el FoMa (para mostrarlo antes de enviar).
    async getFomaDestinatarios(req, res) {
        try {
            const idFicha = Number(req.query.idFicha);
            const correlativo = String(req.query.correlativo || '');
            if (!Number.isInteger(idFicha) || idFicha <= 0 || !correlativo) return errorResponse(res, 'Faltan datos requeridos (idFicha, correlativo)', 400);
            await acotarCuerpoGem(req, { fichas: [idFicha] });
            const result = await fichaService.getDestinatariosFoma({ idFicha, correlativo });
            return successResponse(res, result, 'Destinatarios del FoMa');
        } catch (err) {
            if (err.statusCode === 403 || err.statusCode === 503) return responderErrorGem(res, err);
            logger.error('Error in getFomaDestinatarios controller:', err);
            return errorResponse(res, err.message || 'No se pudieron leer los destinatarios', [400, 404, 502].includes(err.statusCode) ? err.statusCode : 500, err.message);
        }
    }

    // Qué FoMa se pueden enviar de la visita (para elegir) y el historial de envíos al cliente.
    async getOpcionesEnvioFoma(req, res) {
        try {
            const idFicha = Number(req.query.idFicha);
            const correlativo = String(req.query.correlativo || '');
            if (!Number.isInteger(idFicha) || idFicha <= 0 || !correlativo) return errorResponse(res, 'Faltan datos requeridos (idFicha, correlativo)', 400);
            await acotarCuerpoGem(req, { fichas: [idFicha] });
            return successResponse(res, await fichaService.getOpcionesEnvioFoma({ idFicha, correlativo }), 'Opciones de envío del FoMa');
        } catch (err) {
            if (err.statusCode === 403 || err.statusCode === 503) return responderErrorGem(res, err);
            logger.error('Error in getOpcionesEnvioFoma controller:', err);
            return errorResponse(res, err.message || 'No se pudieron leer las opciones de envío', [400, 404, 502].includes(err.statusCode) ? err.statusCode : 500, err.message);
        }
    }

    async getHistorialEnvios(req, res) {
        try {
            const idFicha = Number(req.query.idFicha);
            const correlativo = String(req.query.correlativo || '');
            if (!Number.isInteger(idFicha) || idFicha <= 0 || !correlativo) return errorResponse(res, 'Faltan datos requeridos (idFicha, correlativo)', 400);
            await acotarCuerpoGem(req, { fichas: [idFicha] });
            return successResponse(res, await fichaService.getHistorialEnvios({ idFicha, correlativo }), 'Historial de envíos');
        } catch (err) {
            if (err.statusCode === 403 || err.statusCode === 503) return responderErrorGem(res, err);
            logger.error('Error in getHistorialEnvios controller:', err);
            return errorResponse(res, err.message || 'No se pudo leer el historial', [400, 404, 502].includes(err.statusCode) ? err.statusCode : 500, err.message);
        }
    }

    // Edición de fotos de un muestreo (permiso EDITAR_MUESTREO en la ruta). Las fotos no van al cliente: no hay enmienda.
    async getFotosEdicion(req, res) {
        try {
            const idFicha = Number(req.query.idFicha);
            const correlativo = String(req.query.correlativo || '');
            if (!Number.isInteger(idFicha) || idFicha <= 0 || !correlativo) return errorResponse(res, 'Faltan datos requeridos (idFicha, correlativo)', 400);
            return successResponse(res, await fichaService.getFotosEdicion({ idFicha, correlativo }), 'Fotos de la visita');
        } catch (err) { return errorFoto(res, err, 'getFotosEdicion'); }
    }

    async agregarFotoEdicion(req, res) {
        try {
            const { idAgendamam, fase } = req.body || {};
            if (!Number(idAgendamam) || !req.file) return errorResponse(res, 'Faltan datos requeridos (punto, fase y foto)', 400);
            const r = await fichaService.agregarFotoEdicion({ idAgendamam: Number(idAgendamam), fase, archivo: { buffer: req.file.buffer, nombre: req.file.originalname, tipo: req.file.mimetype }, user: req.user });
            return successResponse(res, r, 'Foto agregada');
        } catch (err) { return errorFoto(res, err, 'agregarFotoEdicion'); }
    }

    async reemplazarFotoEdicion(req, res) {
        try {
            const { idAgendamam, nombre } = req.body || {};
            if (!Number(idAgendamam) || !nombre || !req.file) return errorResponse(res, 'Faltan datos requeridos (punto, foto y archivo nuevo)', 400);
            const r = await fichaService.reemplazarFotoEdicion({ idAgendamam: Number(idAgendamam), nombre, archivo: { buffer: req.file.buffer, nombre: req.file.originalname, tipo: req.file.mimetype }, user: req.user });
            return successResponse(res, r, 'Foto reemplazada');
        } catch (err) { return errorFoto(res, err, 'reemplazarFotoEdicion'); }
    }

    async quitarFotoEdicion(req, res) {
        try {
            const { idAgendamam, nombre } = req.body || {};
            if (!Number(idAgendamam) || !nombre) return errorResponse(res, 'Faltan datos requeridos (punto y foto)', 400);
            return successResponse(res, await fichaService.quitarFotoEdicion({ idAgendamam: Number(idAgendamam), nombre, user: req.user }), 'Foto quitada');
        } catch (err) { return errorFoto(res, err, 'quitarFotoEdicion'); }
    }

    async moverFotoEdicion(req, res) {
        try {
            const { idAgendamam, nombre, idAgendamamDestino } = req.body || {};
            if (!Number(idAgendamam) || !Number(idAgendamamDestino) || !nombre) return errorResponse(res, 'Faltan datos requeridos (punto, foto y destino)', 400);
            return successResponse(res, await fichaService.moverFotoEdicion({ idAgendamam: Number(idAgendamam), nombre, idAgendamamDestino: Number(idAgendamamDestino), user: req.user }), 'Foto movida');
        } catch (err) { return errorFoto(res, err, 'moverFotoEdicion'); }
    }

    // Enmiendas (ver ficha.service.js): ¿se puede corregir este muestreo y qué ya se corrigió?
    async getEstadoEnmienda(req, res) {
        try {
            const idFicha = Number(req.query.idFicha);
            const correlativo = String(req.query.correlativo || '');
            if (!Number.isInteger(idFicha) || idFicha <= 0 || !correlativo) return errorResponse(res, 'Faltan datos requeridos (idFicha, correlativo)', 400);
            await acotarCuerpoGem(req, { fichas: [idFicha] });
            const result = await fichaService.getEstadoEnmienda({ idFicha, correlativo });
            return successResponse(res, result, 'Estado de las enmiendas');
        } catch (err) {
            if (err.statusCode === 403 || err.statusCode === 503) return responderErrorGem(res, err);
            logger.error('Error in getEstadoEnmienda controller:', err);
            return errorResponse(res, err.message || 'No se pudo revisar si se puede enmendar', [400, 404, 502].includes(err.statusCode) ? err.statusCode : 500, err.message);
        }
    }

    async getVisitaEdicion(req, res) {
        try {
            const idFicha = Number(req.query.idFicha);
            const correlativo = String(req.query.correlativo || '');
            if (!Number.isInteger(idFicha) || idFicha <= 0 || !correlativo) return errorResponse(res, 'Faltan datos requeridos (idFicha, correlativo)', 400);
            const result = await fichaService.getVisitaEdicion({ idFicha, correlativo });
            return successResponse(res, result, 'Datos de la visita para corregir');
        } catch (err) {
            logger.error('Error in getVisitaEdicion controller:', err);
            return errorResponse(res, err.message || 'No se pudieron cargar los datos de la visita', [400, 404, 409, 502].includes(err.statusCode) ? err.statusCode : 500, err.message);
        }
    }

    async vistaPreviaFomaCancelacion(req, res) {
        try {
            const { idAgenda, cancelar, motivo, observacion } = req.body || {};
            const ids = Array.isArray(cancelar) ? cancelar.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
            if (!Number.isInteger(Number(idAgenda)) || Number(idAgenda) <= 0 || !ids.length) return errorResponse(res, 'Faltan datos requeridos (idAgenda, cancelar)', 400);
            const result = await fichaService.vistaPreviaFomaCancelacion({ idAgenda: Number(idAgenda), cancelar: ids, motivo, observacion, user: req.user });
            return successResponse(res, result, 'Vista previa del FoMa');
        } catch (err) {
            logger.error('Error in vistaPreviaFomaCancelacion controller:', err);
            return errorResponse(res, err.message || 'No se pudo generar la vista previa del FoMa', [400, 404, 409, 429, 502].includes(err.statusCode) ? err.statusCode : 500, err.message);
        }
    }

    async enmendarMuestreo(req, res) {
        try {
            const { idFicha, correlativo, motivo, cambios, tecnicas, coordenadas } = req.body || {};
            if (!Number.isInteger(Number(idFicha)) || Number(idFicha) <= 0 || !correlativo) return errorResponse(res, 'Faltan datos requeridos (idFicha, correlativo)', 400);
            await acotarCuerpoGem(req, { fichas: [Number(idFicha)] });
            const result = await fichaService.enmendarMuestreo({ idFicha: Number(idFicha), correlativo: String(correlativo), motivo, cambios, tecnicas, coordenadas, user: req.user });
            return successResponse(res, result, 'Enmienda guardada');
        } catch (err) {
            if (err.statusCode === 403 || err.statusCode === 503) return responderErrorGem(res, err);
            logger.error('Error in enmendarMuestreo controller:', err);
            return errorResponse(res, err.message || 'No se pudo guardar la enmienda', [400, 404, 409, 502].includes(err.statusCode) ? err.statusCode : 500, err.message);
        }
    }

    async borradorEnmienda(req, res) {
        try {
            const { idFicha, correlativo, motivo, cambios, tecnicas, coordenadas } = req.body || {};
            if (!Number.isInteger(Number(idFicha)) || Number(idFicha) <= 0 || !correlativo) return errorResponse(res, 'Faltan datos requeridos (idFicha, correlativo)', 400);
            await acotarCuerpoGem(req, { fichas: [Number(idFicha)] });
            const result = await fichaService.borradorEnmienda({ idFicha: Number(idFicha), correlativo: String(correlativo), motivo, cambios, tecnicas, coordenadas, user: req.user });
            return successResponse(res, result, 'PDF provisional');
        } catch (err) {
            if (err.statusCode === 403 || err.statusCode === 503) return responderErrorGem(res, err);
            logger.error('Error in borradorEnmienda controller:', err);
            return errorResponse(res, err.message || 'No se pudo generar el PDF provisional', [400, 404, 409, 502].includes(err.statusCode) ? err.statusCode : 500, err.message);
        }
    }

    async getCadenasOpciones(req, res) {
        try {
            const idAgenda = Number(req.query.id_agendamam);
            if (!Number.isInteger(idAgenda) || idAgenda <= 0) return errorResponse(res, 'id_agendamam requerido', 400);
            await acotarCuerpoGem(req, { agendas: [idAgenda] });
            return successResponse(res, await fichaService.getCadenasOpciones(idAgenda), 'Opciones de cadena de custodia');
        } catch (err) {
            if (err.statusCode === 403 || err.statusCode === 503) return responderErrorGem(res, err);
            logger.error('Error in getCadenasOpciones controller:', err);
            return errorResponse(res, err.message || 'No se pudieron leer las opciones de cadena', [400, 404, 409, 502].includes(err.statusCode) ? err.statusCode : 500, err.message);
        }
    }

    async generarCadena(req, res) {
        try {
            const idAgenda = Number(req.body.id_agendamam);
            const { id_laboratorio: idLaboratorio, formato, asignacion, unir } = req.body;
            const porGrupos = asignacion && typeof asignacion === 'object' && !Array.isArray(asignacion);
            if (!Number.isInteger(idAgenda) || idAgenda <= 0 || (!porGrupos && (!idLaboratorio || !formato))) return errorResponse(res, 'Faltan datos requeridos (id_agendamam y la elección de cada grupo, o id_laboratorio y formato)', 400);
            await acotarCuerpoGem(req, { agendas: [idAgenda] });
            const result = await fichaService.generarCadena({ idAgendamam: idAgenda, idLaboratorio, formato, asignacion: porGrupos ? asignacion : undefined, unir });
            return successResponse(res, result, result.message);
        } catch (err) {
            if (err.statusCode === 403 || err.statusCode === 503) return responderErrorGem(res, err);
            logger.error('Error in generarCadena controller:', err);
            return errorResponse(res, err.message || 'No se pudo generar la cadena de custodia', [400, 404, 409, 502].includes(err.statusCode) ? err.statusCode : 500, err.message);
        }
    }

    async regenerarDocumentos(req, res) {
        try {
            const { id_agendamam, foma, cadena, formato_foma: formatoFoma } = req.body;
            if (!id_agendamam) {
                return errorResponse(res, 'id_agendamam requerido', 400);
            }
            await acotarCuerpoGem(req, { agendas: [id_agendamam] });

            // FoMa de una visita en el formato que se elija
            if (formatoFoma) {
                const generado = await fichaService.generarFomaVisita(id_agendamam, formatoFoma);
                return successResponse(res, generado, 'FoMa generado');
            }

            const result = await fichaService.regenerarDocumentos(id_agendamam, {
                foma: !!foma,
                cadena: !!cadena,
            });

            return successResponse(res, result, 'Regeneración de documentos procesada');
        } catch (err) {
            if (err.statusCode === 403 || err.statusCode === 503) return responderErrorGem(res, err);
            logger.error('Error in regenerarDocumentos controller:', err);
            return errorResponse(res, err.statusCode ? err.message : 'Error al regenerar documentos', err.statusCode || 500, err.message);
        }
    }

    async notificarMuestreoCompletado(req, res) {
        try {
            const { frecuencia_correlativo } = req.body;
            if (!frecuencia_correlativo) {
                return errorResponse(res, 'frecuencia_correlativo requerido', 400);
            }

            const result = await fichaService.notificarMuestreoCompletado(frecuencia_correlativo);
            return successResponse(res, result, 'Notificación procesada');
        } catch (err) {
            logger.error('Error in notificarMuestreoCompletado controller:', err);
            return errorResponse(res, 'Error al notificar muestreo completado', 500, err.message);
        }
    }
}

export default new FichaIngresoController();
