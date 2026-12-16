// Lo que Coordinación necesita ver de una «Anulación de Servicio/Muestreo»: empresa, centro, programa y puntos. El correlativo interno no sirve para decidir.

/** Ids de agenda que pide anular la solicitud (el último número de cada frecuencia). Sirve para una de un punto y para una de visita. */
export const idsDeAnulacion = (datos) => {
    const lista = Array.isArray(datos?.puntos) && datos.puntos.length ? datos.puntos.map((p) => p?.correlativo) : [datos?.correlativo || datos?.id_muestreo];
    return [...new Set(lista.map((c) => Number((/^\d+-\d+-[A-Za-z]+-(\d+)$/.exec(String(c || '').trim()) || [])[1]) || 0).filter(Boolean))];
};

const distintos = (filas, campo) => [...new Set(filas.map((f) => String(f[campo] ?? '').trim()).filter(Boolean))].join(', ');

/** Arma título y resumen a partir de las filas de la agenda (una por punto). `null` si no hay filas. */
export const resumenDeAnulacion = (datos, filas) => {
    if (!filas?.length) return null;
    const n = filas.length;
    const esVisita = Array.isArray(datos?.puntos) && datos.puntos.length > 0;
    const completa = !!datos?.visita_completa && n > 1;
    const titulo = completa ? `Anular visita completa (${n} puntos)`
        : esVisita || n > 1 ? `Anular ${n} ${n === 1 ? 'punto' : 'puntos'} de una visita`
            : 'Anular muestreo';
    return {
        titulo,
        completa,
        empresa: distintos(filas, 'empresa'),
        centro: distintos(filas, 'centro'),
        programa: distintos(filas, 'programa'),
        fecha: distintos(filas, 'fecha'),
        muestreador: distintos(filas, 'muestreador'),
        fichas: [...new Set(filas.map((f) => Number(f.ficha)))],
        puntos: filas.map((f) => ({ ficha: Number(f.ficha), punto: String(f.punto ?? '').trim() || `Ficha ${f.ficha}`, anulado: String(f.estado_caso || '').toUpperCase() === 'CANCELADO' })),
    };
};

/** Condición SQL: id de la solicitud de anulación pendiente que incluye la frecuencia de la columna indicada (o NULL). */
export const sqlAnulacionPendiente = (columna) => `(SELECT TOP 1 sa_.id_solicitud FROM mae_solicitud sa_
    CROSS APPLY (SELECT CASE WHEN ISJSON(sa_.datos_json) = 1 THEN sa_.datos_json END AS j) j_
    WHERE sa_.id_tipo = 12 AND sa_.estado = 'PENDIENTE'
      AND ( (JSON_QUERY(j_.j, '$.puntos') IS NULL AND JSON_VALUE(j_.j, '$.correlativo') = ${columna})
         OR EXISTS (SELECT 1 FROM OPENJSON(j_.j, '$.puntos') WITH (correlativo NVARCHAR(100) '$.correlativo') p_ WHERE p_.correlativo = ${columna}) )
    ORDER BY sa_.id_solicitud DESC)`;
