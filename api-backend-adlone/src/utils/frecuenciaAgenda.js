// La frecuencia de una ficha vive en cada fila de su agenda. Al bajar el total de servicios, las filas sobrantes quedan
// CANCELADAS conservando la frecuencia anterior, así que la vigente es la de una fila no cancelada.

// Las filas que sobran al bajar la frecuencia quedan además con este estado de muestreo (no existe en mae_estadomuestreo).
// No son cancelaciones de un servicio: dejaron de ser parte de la ficha y no se listan ni se cuentan.
export const ESTADO_QUITADO = 99;
export const quitadoPorFrecuencia = (fila) => Number(fila?.id_estadomuestreo) === ESTADO_QUITADO;
export const sqlNoQuitado = (alias = 'a') => `ISNULL(${alias}.id_estadomuestreo, 0) <> ${ESTADO_QUITADO}`;

const cancelada = (fila) => String(fila?.estado_caso || '').trim().toUpperCase() === 'CANCELADO';

/** La primera fila no cancelada; null si no hay ninguna (ficha completamente cancelada o sin agenda). */
export const filaVigente = (filas) => (filas || []).find((f) => !cancelada(f)) ?? null;

const describir = ({ nombre, frecuencia, total }) => {
    const veces = Number(frecuencia) > 1 ? `, ${Number(frecuencia)} veces por periodo` : '';
    return `${nombre || 'sin periodo'}${veces} (${Number(total)} ${Number(total) === 1 ? 'servicio' : 'servicios'})`;
};

/** Texto para el historial, o null si la frecuencia y el total quedaron igual. */
export const textoCambioFrecuencia = (antes, despues) => {
    if (!antes) return null;
    const igual = ['idFrecuencia', 'frecuencia', 'total'].every((c) => Number(antes[c] || 0) === Number(despues[c] || 0));
    return igual ? null : `Cambio de frecuencia: de ${describir(antes)} a ${describir(despues)}.`;
};
