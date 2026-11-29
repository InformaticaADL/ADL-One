// «Observación para el muestreador»: un solo texto por ficha (punto), que se lee en el teléfono. Quien valida (Técnica o Coordinación) SUMA
// la suya en una línea aparte, con su área; no reemplaza lo que ya escribieron otros.

export const LARGO_INDICACION = 500;

const AREAS = { tecnica: 'Técnica', coordinacion: 'Coordinación' };

const limpiar = (v) => String(v ?? '').replace(/\r\n/g, '\n').trim();

const PREFIJO_EVENTO = 'Observación para el muestreador: ';

// Fichas creadas cuando la observación todavía no se anotaba en el historial: se muestra junto a la creación, con su fecha y su autor.
// `filas`: el historial del más nuevo al más antiguo; `actual`: el texto guardado en la ficha.
export const completarHistorial = (filas, actual) => {
    // Lo escrito al crear la ficha: lo que va antes de lo que sumó Técnica o Coordinación
    const lineas = limpiar(actual).split('\n');
    const desde = lineas.findIndex((l) => /^(Técnica|Coordinación): /.test(l));
    const texto = lineas.slice(0, desde < 0 ? lineas.length : desde).join('\n').trim();
    const anotada = filas.some((f) => f.accion === 'OBSERVACION_MUESTREADOR' && String(f.observacion || '').startsWith(PREFIJO_EVENTO));
    const i = filas.findIndex((f) => f.accion === 'CREACION_FICHA');
    if (!texto || anotada || i < 0) return filas;
    const creacion = filas[i];
    const agregada = {
        ...creacion,
        id_historial: `obs-${creacion.id_historial}`,
        accion: 'OBSERVACION_MUESTREADOR',
        observacion: PREFIJO_EVENTO + texto,
        estado_anterior: creacion.estado_nuevo,
    };
    return [...filas.slice(0, i + 1), agregada, ...filas.slice(i + 1)];
};

/** El texto completo tras sumar la indicación del área, o null si no hay nada que cambiar (vacía, o ya estaba escrita). */
export const sumarIndicacion = (actual, nueva, etapa) => {
    const texto = limpiar(nueva);
    if (!texto) return null;
    const previo = limpiar(actual);
    const linea = `${AREAS[etapa]}: ${texto}`;
    if (`\n${previo}\n`.includes(`\n${linea}\n`)) return null;
    return previo ? `${previo}\n${linea}` : linea;
};
