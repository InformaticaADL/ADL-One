// Los errores de validación se explican en español, diciendo qué dato falla y cómo corregirlo (antes la pantalla solo mostraba «Error de validación»).

// campo → [nombre con artículo, ¿femenino?, ¿plural?]
const CAMPOS = {
    clave: ['La contraseña', true], nombre: ['El nombre'], correo: ['El correo'], observaciones: ['Las observaciones', true, true],
    observacion: ['La observación', true], mensaje: ['El mensaje'], motivo: ['El motivo'], comment: ['El comentario'], descripcion: ['La descripción', true],
    estado: ['El estado'], status: ['El estado'], prioridad: ['La prioridad', true], fecha: ['La fecha', true], fechaRetiro: ['La fecha de retiro', true],
    fecha_programada: ['La fecha programada', true], hora_inicio: ['La hora de inicio', true], indicacionMuestreador: ['La indicación para el muestreador', true],
    antecedentes: ['Los antecedentes', false, true], analisis: ['Los análisis', false, true], puntoMuestreo: ['El punto de muestreo'],
    puntosAdicionales: ['Los puntos adicionales', false, true], muestreadores: ['Los muestreadores', false, true], idMuestreador: ['El muestreador'],
    idMuestreadorInstalacion: ['El muestreador de instalación'], idMuestreadorRetiro: ['El muestreador de retiro'], assignments: ['Las asignaciones', true, true],
    id_tipo: ['El tipo de solicitud'], datos: ['Los datos del formulario', false, true], datos_json: ['Los datos del formulario', false, true],
    items: ['Las fichas', true, true], month: ['El mes'], mes: ['El mes'], year: ['El año'], ano: ['El año'], area: ['El área', true], area_destino: ['El área de destino', true],
};

const sujeto = (ruta) => {
    const partes = ruta.filter((p) => !['body', 'query', 'params'].includes(p));
    const clave = [...partes].reverse().find((p) => typeof p === 'string');
    const [nombre, femenino = false, plural = false] = CAMPOS[clave] || [clave ? `El campo «${clave}»` : 'La información enviada', !clave, false];
    const posicion = partes.find((p) => typeof p === 'number');
    return {
        nombre: posicion === undefined ? nombre : `${nombre} (fila ${posicion + 1})`,
        o: femenino ? 'a' : 'o',
        s: plural ? 's' : '',
        n: plural ? 'n' : '',
        clave,
    };
};

const minusculaInicial = (t) => t.charAt(0).toLowerCase() + t.slice(1);

/** Una frase por cada problema de un error de Joi. */
export function mensajeDeDetalle(detalle) {
    const { type, context = {}, path = [] } = detalle;
    const { nombre, o, s, n, clave } = sujeto(path);
    const lim = context.limit;
    const es = n ? 'son' : 'es';
    switch (type) {
        case 'any.required':
        case 'string.empty':
        case 'array.includesRequiredUnknowns':
            return `Falta ${minusculaInicial(nombre)}.`;
        case 'string.min': return `${nombre} ${es} demasiado cort${o}${s}: mínimo ${lim} caracteres.`;
        case 'string.max': return `${nombre} ${es} demasiado larg${o}${s}: máximo ${lim} caracteres.`;
        case 'string.email': return `${nombre} no es válido. Debe tener la forma nombre@dominio.cl.`;
        case 'string.pattern.base':
            return /hora/i.test(clave || '') ? `${nombre} debe escribirse como HH:mm (por ejemplo, 08:30).` : `${nombre} no tiene el formato esperado.`;
        case 'number.base': return `${nombre} debe${n} ser un número.`;
        case 'number.min': return `${nombre} debe${n} ser como mínimo ${lim}.`;
        case 'number.max': return `${nombre} debe${n} ser como máximo ${lim}.`;
        case 'date.base': return `${nombre} no ${es} una fecha válida.`;
        case 'any.only': return `${nombre} tiene${n} un valor que no se acepta.`;
        case 'array.min': return `${nombre} necesita${n} al menos ${lim}.`;
        case 'object.missing': return `Falta un dato obligatorio: ${(context.peers || []).map((p) => minusculaInicial(sujeto([p]).nombre)).filter((v, i, a) => a.indexOf(v) === i).join(' o ')}.`;
        default: return `${nombre} no ${es} válid${o}${s}.`;
    }
}

/** El texto que ve la persona: todos los problemas, sin repetir. */
export function mensajeDeValidacion(error) {
    const frases = [...new Set((error?.details || []).map(mensajeDeDetalle))];
    return frases.length ? frases.join(' ') : 'Revisa los datos ingresados.';
}
