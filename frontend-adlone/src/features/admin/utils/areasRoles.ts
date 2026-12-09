// Áreas a las que pertenece un usuario según sus roles. Misma regla que el backend
// (api-backend-adlone/src/utils/areasRoles.js), que es quien realmente valida el acceso:
//   · Gestión de Calidad: rol «Área Gestión de Calidad».
//   · Informática: todas (soporte y pruebas).
// En el frontend solo decide qué se muestra (menú y tarjetas).
const sinTildes = (t: string) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** ¿Es del área de Informática? (soporte y pruebas; permite acciones restringidas como eliminar una contratación). */
export const esAreaInformatica = (roles: string[] | undefined | null): boolean =>
    (Array.isArray(roles) ? roles : []).some((x) => sinTildes(x).includes('informatica'));

export const esAreaCalidad = (roles: string[] | undefined | null): boolean => {
    const r = (Array.isArray(roles) ? roles : []).map(sinTildes);
    return r.some((x) => x.includes('informatica') || x.includes('gestion de calidad'));
};

/**
 * ¿Ve la subsección Calidad de la unidad Gestión de Calidad (quejas y apelaciones, auditorías, acciones, documentos)?
 * Informática y Gestión de Calidad, salvo Calidad de Medio Ambiente (rol «Área Gestión de Calidad MAM»), que ve
 * Gestión de Calidad Medio Ambiente y Muestreadores. Misma regla que veSistemaCalidad en el backend.
 */
export const esAreaSistemaCalidad = (roles: string[] | undefined | null): boolean => {
    const r = (Array.isArray(roles) ? roles : []).map(sinTildes);
    return r.some((x) => x.includes('informatica') || (x.includes('gestion de calidad') && !x.split(/[^a-z]+/).includes('mam') && !x.includes('medio ambiente')));
};
