// Llamadas de ADL ONE a la API de ADL WEB GO que guarda la lista oficial de empresas del equipo (Resp. solicitudes).
// Si la web no responde NO se inventa una lista: se avisa con un error 503 claro y quien llama no muestra datos.
import logger from '../utils/logger.js';

export const WEB_NO_DISPONIBLE = 'WEB_NO_DISPONIBLE';

export const errorWebNoDisponible = (detalle) => Object.assign(
    new Error('No se pudo comprobar la lista de empresas en ADL WEB GO. Intenta de nuevo en unos minutos.'),
    { statusCode: 503, codigo: WEB_NO_DISPONIBLE, detalle });

let webCaidaHasta = 0; // mientras dure, no se insiste (acaba de fallar): así un corte de la web no hace esperar su tiempo de espera a cada petición

// La llave es la de «ADL ONE Solicitudes» (llave 12 de la web, con equipo:read y equipo:write). En el servidor se llama WEBCLIENTES_SOLICITUDES_KEY;
// WEBCLIENTES_API_KEY se acepta como respaldo (así se llama en otros puestos de trabajo).
export const configuracionWeb = (env = process.env) => {
    const base = String(env.WEBCLIENTES_API_URL || '').trim().replace(/\/+$/, '');
    const llave = String(env.WEBCLIENTES_SOLICITUDES_KEY || env.WEBCLIENTES_API_KEY || '').trim();
    return base && llave ? { base, llave } : null;
};

/**
 * Llama a `/api/v1/<ruta>` de la web. Devuelve el JSON.
 * Falla de conexión, tiempo de espera, 5xx o llave inválida (401): error 503 «no disponible».
 * Un 4xx de negocio (400, 403, 404, 409) pasa tal cual con el mensaje de la web, para mostrarlo.
 */
export const llamarWeb = async (ruta, { method = 'GET', cuerpo, timeoutMs = 8000 } = {}) => {
    const cfg = configuracionWeb();
    if (!cfg) {
        logger.warn('ADL WEB GO: faltan WEBCLIENTES_API_URL o WEBCLIENTES_SOLICITUDES_KEY en el .env.');
        throw errorWebNoDisponible('sin configuración');
    }
    if (Date.now() < webCaidaHasta) throw errorWebNoDisponible('reintento en espera');
    let resp;
    try {
        resp = await fetch(`${cfg.base}/api/v1/${ruta}`, {
            method,
            headers: { Authorization: `Bearer ${cfg.llave}`, ...(cuerpo ? { 'Content-Type': 'application/json' } : {}) },
            body: cuerpo ? JSON.stringify(cuerpo) : undefined,
            signal: AbortSignal.timeout(timeoutMs),
        });
    } catch (error) {
        webCaidaHasta = Date.now() + 60 * 1000;
        logger.warn(`No se pudo consultar ADL WEB GO (${error.message}); se reintenta en 1 minuto.`);
        throw errorWebNoDisponible(error.message);
    }
    const datos = await resp.json().catch(() => ({}));
    if (resp.ok) return datos;
    if (resp.status >= 500 || resp.status === 401) {
        webCaidaHasta = Date.now() + 60 * 1000;
        logger.warn(`ADL WEB GO respondió ${resp.status} en ${ruta}; se reintenta en 1 minuto.`);
        throw errorWebNoDisponible(`HTTP ${resp.status}`);
    }
    throw Object.assign(new Error(datos?.error || `ADL WEB GO respondió ${resp.status}.`), { statusCode: resp.status });
};
