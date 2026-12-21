// Los errores de SQL Server llegan en inglés y con el nombre de la columna («Cannot insert the value NULL into column
// 'sede'…»). Esto los pasa a una frase con el nombre del campo tal como se ve en el formulario, para que el aviso diga
// qué hay que corregir. Lo que no reconoce lo deja igual.

const normalizar = (s) => String(s || '').toLowerCase().replace(/^@/, '');

/**
 * @param {Error} error  error de mssql (o cualquiera)
 * @param {Record<string, string>} etiquetas  columna o parámetro (en minúsculas) → nombre del campo en pantalla
 * @returns {Error} el mismo error, con `message` legible y `statusCode` 400 si era un dato mal ingresado
 */
export const errorSqlLegible = (error, etiquetas = {}) => {
    if (!error || error.statusCode) return error;
    const texto = String(error.message || '');
    const nombre = (col) => etiquetas[normalizar(col)] || col;
    const dato = (mensaje) => Object.assign(error, { message: mensaje, statusCode: 400, original: texto });

    let m = texto.match(/Cannot insert the value NULL into column '([^']+)'/i);
    if (m) return dato(`Falta «${nombre(m[1])}»: es obligatorio.`);

    m = texto.match(/(?:String or binary data would be truncated|datos de cadena o binarios).*?column '([^']+)'/i);
    if (m) return dato(`«${nombre(m[1])}» es demasiado largo: acórtelo.`);
    if (/String or binary data would be truncated/i.test(texto)) return dato('Uno de los textos es demasiado largo para guardarse: acorte el que agregó o cambió.');

    m = texto.match(/Validation failed for parameter '([^']+)'\.\s*(.*)/i);
    if (m) {
        const motivo = /invalid date/i.test(m[2]) ? 'no es una fecha válida' : /invalid number|value must be/i.test(m[2]) ? 'no es un número válido' : /too long|length/i.test(m[2]) ? 'es demasiado largo' : 'tiene un valor no válido';
        return dato(`«${nombre(m[1])}» ${motivo}.`);
    }

    if (/Conversion failed when converting date|out-of-range (?:datetime|date)/i.test(texto)) return dato('Una de las fechas no es válida: revise las fechas del equipo.');
    if (/Error converting data type .* to numeric|Arithmetic overflow/i.test(texto)) return dato('Uno de los números no es válido o es demasiado grande: revise los valores numéricos.');

    m = texto.match(/(?:UNIQUE KEY|duplicate key).*?duplicate key value is \(([^)]*)\)/i);
    if (m) return Object.assign(error, { message: `Ya existe otro registro con el valor «${m[1]}».`, statusCode: 409, original: texto });

    return error;
};

// Campos del formulario de equipos: columnas de mae_equipo y parámetros de las consultas.
export const ETIQUETAS_EQUIPO = {
    codigo: 'Código Final', nombre: 'Nombre del Equipo', tipoequipo: 'Tipo de Equipo', tipo: 'Tipo de Equipo',
    sede: 'Ubicación (Sede)', ubicacion: 'Ubicación (Sede)', fecha_vigencia: 'Vigente hasta', vigencia: 'Vigente hasta',
    id_muestreador: 'Responsable (Muestreador)', habilitado: 'Habilitado', sigla: 'Sigla', correlativo: 'Correlativo',
    tienefc: 'Tiene Factor de Corrección', error0: 'Error a 0', error15: 'Error a 15', error30: 'Error a 30',
    fc0: 'Factor de corrección a 0', fc15: 'Factor de corrección a 15', fc30: 'Factor de corrección a 30',
    equipo_asociado: 'Equipo asociado', observacion: 'Observación', que_mide: '¿Qué Mide?',
    unidad_medida_textual: 'Unidad de medida', unidad_medida_sigla: 'Sigla de la unidad de medida', informe: 'Informe',
    ultima_verificacion: 'Fecha de la última revisión', siguiente_verificacion: 'Siguiente Revisión (Vigente hasta)',
    plazo_vigencia: 'Plazo de vigencia', estado: 'Estado', estado_equipo: 'Estado', proveedor: 'Proveedor',
    fecha_compra: 'Fecha de compra', documento_compra: 'Tipo de documento de compra', n_documento_compra: 'N° Documento (compra)',
    valor_unitario: 'Valor unitario', fecha_baja: 'Fecha Dado de Baja', marca: 'Marca', modelo: 'Modelo', n_serie: 'N° de serie',
    doc_nombre: 'Nombre del documento', doc_ruta: 'Documento adjunto', documento_nombre: 'Nombre del documento',
    visible_muestreador: 'Visible para el muestreador', version: 'Versión',
};
