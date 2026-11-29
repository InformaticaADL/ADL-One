// Maestros en los que no puede haber dos registros con el mismo nombre.

const normalizar = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * La fila que ya usa ese nombre, o `undefined`. Al editar (`idActual`), si el nombre del registro no cambia no se revisa: así un duplicado antiguo
 * se puede seguir editando.
 */
export const filaConElMismoNombre = (filas, { columnaId, columnaNombre, nombre, idActual }) => {
    const buscado = normalizar(nombre);
    if (!buscado) return undefined;
    const esElActual = (f) => idActual !== undefined && idActual !== null && String(f[columnaId]) === String(idActual);
    const actual = (filas || []).find(esElActual);
    if (actual && normalizar(actual[columnaNombre]) === buscado) return undefined;
    return (filas || []).find((f) => !esElActual(f) && normalizar(f[columnaNombre]) === buscado);
};
