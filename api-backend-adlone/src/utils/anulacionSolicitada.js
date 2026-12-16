// Solicitud «Anulación de Servicio/Muestreo» que manda ADL SAMPLING: qué muestreo pide anular y con qué motivo.

/** `{ idAgenda, frecuencia, idMotivo, observacion }`, o `null` si la solicitud no permite saberlo con certeza. */
export const muestreoAAnular = (datosJson, observaciones) => {
    let datos = datosJson;
    if (typeof datos === 'string') {
        try { datos = JSON.parse(datos); } catch { return null; }
    }
    const frecuencia = String(datos?.correlativo || datos?.id_muestreo || '').trim();
    // El id de agenda es el último número de la frecuencia: «1107-1-Pendiente-6325»
    const idAgenda = Number((/^\d+-\d+-[A-Za-z]+-(\d+)$/.exec(frecuencia) || [])[1]) || 0;
    const idMotivo = Number(datos?.id_motivocancelacion) || 0;
    if (!idAgenda || !idMotivo) return null;
    return { idAgenda, frecuencia, idMotivo, observacion: String(observaciones || '').trim() || 'Anulación solicitada desde ADL SAMPLING' };
};

/**
 * Todos los muestreos que pide anular una solicitud. Una solicitud de visita completa trae `puntos: [{ id_ficha, correlativo }]`;
 * una de un solo punto, solo `correlativo`. Devuelve `[]` si no se puede saber con certeza (un punto sin identificar invalida el pedido).
 */
export const muestreosAAnular = (datosJson, observaciones) => {
    let datos = datosJson;
    if (typeof datos === 'string') {
        try { datos = JSON.parse(datos); } catch { return []; }
    }
    if (!Array.isArray(datos?.puntos) || datos.puntos.length === 0) {
        const unico = muestreoAAnular(datos, observaciones);
        return unico ? [unico] : [];
    }
    const pedidos = datos.puntos.map((p) => muestreoAAnular({ correlativo: p?.correlativo, id_motivocancelacion: datos.id_motivocancelacion }, observaciones));
    return pedidos.every(Boolean) ? pedidos : [];
};
