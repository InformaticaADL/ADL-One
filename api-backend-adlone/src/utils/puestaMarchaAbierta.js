/**
 * Puestas en marcha «abiertas» de un equipo: las que lo mantienen Fuera de Servicio hasta el visto bueno de Gestión de
 * Calidad (por rellenar, por firmar o rechazadas sin reemplazar). Una de entrega (ASIGNACION) rechazada ya no cuenta: al
 * rechazarla Gestión de Calidad se crea otra nueva que la reemplaza y la rechazada queda solo como historial.
 * Condición SQL sobre mae_puesta_marcha (sin alias). La usan puestaMarcha.service.js y equipo.service.js.
 */
export const SQL_PUESTA_ABIERTA = "estado IN ('POR_RELLENAR', 'PENDIENTE_FIRMA', 'RECHAZADA') AND NOT (estado = 'RECHAZADA' AND tipo = 'ASIGNACION')";

export default SQL_PUESTA_ABIERTA;
