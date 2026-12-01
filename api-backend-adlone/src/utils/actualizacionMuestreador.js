// Qué columnas de mae_muestreador cambia «Editar muestreador».
// La clave SOLO se toca si se escribió una nueva: ADL SAMPLING la guarda cifrada (60 caracteres) y el procedimiento MAM_Admin_Muestreador_Update la
// recibe en VARCHAR(6), así que reenviar la actual la cortaba y el muestreador no podía volver a entrar.
const escrito = (v) => v !== undefined && v !== null && String(v).trim() !== '';

/** `[{ columna, parametro, valor, largo }]` (largo null = MAX). Lo que no viene en los datos no se modifica. */
export function cambiosDeMuestreador(datos = {}) {
    const cambios = [];
    const agregar = (columna, parametro, valor, largo) => cambios.push({ columna, parametro, valor, largo });
    if (escrito(datos.nombre)) agregar('nombre_muestreador', 'nombre', String(datos.nombre), 50);
    if (escrito(datos.correo)) agregar('correo_electronico', 'correo', String(datos.correo), 100);
    if (escrito(datos.clave)) agregar('clave_usuario', 'clave', String(datos.clave), 6);
    if (datos.firma !== undefined) agregar('firma_muestreador', 'firma', datos.firma, null);
    return cambios;
}
