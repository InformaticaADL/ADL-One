// Solicitudes creadas desde ADL SAMPLING: id_solicitante es un id de MUESTREADOR (mae_muestreador), no de usuario de la web. Cruzarlo con
// mae_usuario dejaba el correo como «Técnico en Terreno (App)» o, si el número coincidía, con el nombre de otra persona.

/** Id del muestreador que creó la solicitud desde la app, o null si no vino de la app. */
export function idMuestreadorDeApp(solicitud, datos) {
    if (String(datos?.origen_solicitud || '').trim().toUpperCase() !== 'MUESTREADOR') return null;
    const id = Number(datos.id_tecnico || solicitud?.id_solicitante);
    return Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * Nombre de quien pidió una solicitud, en SQL: el muestreador si se creó desde la app y, si no, el usuario de la web (los números de ambos se repiten).
 * Recibe los alias de mae_solicitud, mae_muestreador y mae_usuario.
 */
export const nombreSolicitanteSql = (s, m, u) =>
    `CASE WHEN (CASE WHEN ISJSON(${s}.datos_json) = 1 THEN JSON_VALUE(${s}.datos_json, '$.origen_solicitud') END) = 'MUESTREADOR'
          THEN COALESCE(${m}.nombre_muestreador, ${u}.usuario, 'Desconocido')
          ELSE COALESCE(${u}.usuario, ${u}.nombre_usuario, ${m}.nombre_muestreador, 'Desconocido') END`;

/** «Muestreador Nombre Apellido», o null si no hay nombre. */
export function nombreComoMuestreador(nombre) {
    const limpio = String(nombre || '').trim();
    return limpio ? `Muestreador ${limpio}` : null;
}
