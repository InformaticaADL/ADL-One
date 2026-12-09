// Reglas del número de informe de laboratorio (Muestreos completados, GEM). Un «guardado» es una intervención del informe:
//   · la primera carga, y completar parámetros que estaban vacíos, no cuentan;
//   · cambiar o borrar un número ya guardado, o cambiar el OI, sube el sufijo del OI en uno (OI-12345-1, -2…), sin importar cuántos parámetros toque;
//   · salvo corregir un error de tipeo: un número que la MISMA persona guardó hace menos de 30 minutos se puede corregir o borrar sin subir el sufijo.
// Los números también se pueden cargar antes de que exista el OI: se cuentan modificaciones solo desde que el muestreo tiene uno.

const LARGO_OI = 10; // App_Ma_Agenda_MUESTREOS.caso_adlab
export const LARGO_NUMERO = 50;

export const clave = (idAgenda, idReferencia) => `${Number(idAgenda)}|${Number(idReferencia)}`;

const limpio = (v) => String(v ?? '').trim().slice(0, LARGO_NUMERO);

/** Minutos desde que alguien guardó un número durante los que esa misma persona lo puede corregir sin que cuente como modificación. */
export const MINUTOS_PARA_CORREGIR = 30;

/** «12345» u «oi-12345» → «OI-12345»; vacío si no viene. */
export const normalizarOi = (valor) => {
    const numero = String(valor ?? '').trim().replace(/^oi-?/i, '');
    if (!numero) return '';
    if (!/^\d+$/.test(numero)) throw Object.assign(new Error('El OI lleva solo números (por ejemplo OI-12345).'), { statusCode: 400 });
    const oi = `OI-${numero}`;
    if (oi.length > LARGO_OI) throw Object.assign(new Error(`El OI «${oi}» supera los ${LARGO_OI} caracteres.`), { statusCode: 400 });
    return oi;
};

/**
 * actuales: Map clave → número guardado. nuevos: [{ id_agendamam, id_referenciaanalisis, numero }] (solo los que se envían).
 * corregibles: Set de claves que la misma persona guardó hace menos de MINUTOS_PARA_CORREGIR (corregirlas o borrarlas no es una modificación).
 * Devuelve los cambios reales y si el guardado es una modificación.
 */
export const compararInforme = ({ actuales, nuevos, oiAnterior, oiNuevo, corregibles = new Set() }) => {
    const cambios = [];
    for (const x of nuevos) {
        const antes = actuales.get(clave(x.id_agendamam, x.id_referenciaanalisis)) || '';
        const despues = limpio(x.numero);
        if (antes !== despues) cambios.push({ id_agendamam: Number(x.id_agendamam), id_referenciaanalisis: Number(x.id_referenciaanalisis), antes, despues });
    }
    const cambiaOi = !!oiNuevo && !!oiAnterior && oiNuevo !== oiAnterior;
    return { cambios, cambiaOi, hayCambios: cambios.length > 0 || cambiaOi, esModificacion: cambiaOi || (!!oiAnterior && cambios.some((c) => c.antes !== '' && !corregibles.has(clave(c.id_agendamam, c.id_referenciaanalisis)))) };
};

export const versionSiguiente = (actual, esModificacion) => Number(actual || 0) + (esModificacion ? 1 : 0);

export const oiConSufijo = (oi, version) => (oi && Number(version) > 0 ? `${oi}-${Number(version)}` : oi || '');

/** Columna SQL con el sufijo vigente del OI de la agenda «a» (el mayor entre los muestreos que comparten ese OI). */
export const SQL_VERSION_OI = `ISNULL((SELECT MAX(ev.version) FROM mae_informe_lab_evento ev INNER JOIN App_Ma_Agenda_MUESTREOS a2 ON a2.id_agendamam = ev.id_agendamam
    WHERE a2.caso_adlab = a.caso_adlab AND ISNULL(a.caso_adlab, '') <> ''), 0)`;

/** Texto para la línea de tiempo. */
export const textoDeCambios = ({ oiVisible, cambiaOi, oiAnterior, oiNuevo, cambios }) => [
    `Informe de laboratorio ${oiVisible || '(sin OI)'}`,
    ...(cambiaOi ? [`OI: ${oiAnterior} cambió a ${oiNuevo}`] : []),
    ...cambios.map((c) => {
        const quien = c.punto ? `${c.parametro} (${c.punto})` : c.parametro;
        if (!c.antes) return `${quien}: ${c.despues}`;
        return c.despues ? `${quien}: ${c.antes} cambió a ${c.despues}` : `${quien}: se borró ${c.antes}`;
    }),
].join('\n');
