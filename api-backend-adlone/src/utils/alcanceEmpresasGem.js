// Qué empresas ve una persona del rol GEM. La lista oficial vive en ADL WEB GO (Resp. solicitudes) y llega como { restringido, ids }.
// Sin base de datos ni red: la regla va aparte para poder probarla.

const comoIds = (ids) => [...new Set((ids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];

/** ¿Puede ver una ficha de esa empresa? Sin restricción ve todas; con restricción, solo las de su lista. */
export const empresaPermitida = (visibles, idEmpresa) => {
    if (!visibles?.restringido) return true;
    return comoIds(visibles.ids).includes(Number(idEmpresa));
};

/** Las empresas de la lista que NO puede ver (vacío = todas permitidas). */
export const empresasFueraDeAlcance = (visibles, idsEmpresa) => comoIds(idsEmpresa).filter((e) => !empresaPermitida(visibles, e));

/** Condición SQL para limitar una consulta a sus empresas. Con restricción y lista vacía no ve ninguna (no cae en «ve todo»). */
export const filtroEmpresaSql = (visibles, columna = 'f.id_empresa') => {
    if (!visibles?.restringido) return '';
    const ids = comoIds(visibles.ids);
    return ids.length ? `AND ${columna} IN (${ids.join(',')})` : 'AND 1 = 0';
};
