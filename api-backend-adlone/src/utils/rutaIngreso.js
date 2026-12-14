// Ruta de ingreso y capacitación (Gestión de Calidad › Contrataciones), en 11 pasos. Misma definición que la pantalla
// (frontend-adlone/src/features/admin/utils/rutaIngreso.ts) y que el diagrama de flujo acordado con Calidad:
//   Selección     1 Entrevista (Rhu-43) → ¿Seleccionado?
//   Ingreso       2 Contratación (Rhu-14, 02, 01) · 3 Inducción (Rhu-03 con 15, 16 y 40; 12, 13, 17)
//   Capacitación  4 Detección de necesidades (Rhu-09, 10) · 5 Plan de entrenamiento (del cargo) · 6 Capacitación (Rhu-05
//                 interna o Rhu-18 externa) · 7 Evaluación teórica y/o práctica (del cargo) · 8 Evaluación por supervisión
//                 (del cargo) · 9 Evaluación de capacitación (Rhu-06 → Rhu-07) → ¿Aprueba? No → vuelve al paso 6.
//   Competencia   10 Entrega de competencia (Rhu-04) · 11 Monitoreo anual (Rhu-34, 35, 39) → ¿Cumple? Sí → año siguiente;
//                 No → se revisa la competencia y vuelve a detección de necesidades (paso 4).
// Un cargo sin evaluación teórica/práctica propia pasa del paso 6 al 8: esa evaluación queda en las secciones teórica y
// práctica del Rhu-06 (paso 9).

// tp: evaluaciones del paso 7; `teoricas` son las que lo dicen en su título (Rhu-31, 25, 26) y el resto son prácticas.
export const AREAS_RUTA = [
    { id: 'gc-contrat-muestreador', cargo: 'Muestreador Medio Ambiente', plan: ['Rhu-11'], tp: ['Rhu-31', 'Rhu-20', 'Rhu-42'], teoricas: ['Rhu-31'], sup: ['Rhu-21', 'Rhu-28', 'Rhu-29'] },
    { id: 'gc-contrat-jefe-terreno', cargo: 'Jefe de Terreno', plan: ['Rhu-44'], tp: ['Rhu-31'], teoricas: ['Rhu-31'], sup: ['Rhu-39', 'Rhu-28'] },
    { id: 'gc-contrat-asistente-operativo', cargo: 'Asistente Operativo Medio Ambiente', plan: ['Rhu-41'], tp: ['Rhu-25', 'Rhu-27'], teoricas: ['Rhu-25'], sup: ['Rhu-35'] },
    { id: 'gc-contrat-gem', cargo: 'Gestión de Muestras (GEM)', plan: ['Rhu-33'], tp: ['Rhu-26', 'Rhu-24'], teoricas: ['Rhu-26'], sup: ['Rhu-35'] },
    { id: 'gc-contrat-asistente-calidad', cargo: 'Asistente Gestión de Calidad', plan: ['Rhu-38'], tp: [], sup: ['Rhu-35'] },
    { id: 'gc-contrat-asistente-comercial', cargo: 'Asistente Comercial', plan: ['Rhu-36'], tp: [], sup: ['Rhu-35'] },
    { id: 'gc-contrat-abastecimiento', cargo: 'Abastecimiento', plan: ['Rhu-37'], tp: [], sup: ['Rhu-35'] },
];

export const TOTAL_PASOS = 11;
export const PASO_REENTRENA = 4;   // monitoreo «No cumple» vuelve aquí
export const PASO_REFUERZO = 6;    // evaluación «No aprueba» vuelve aquí
export const PASO_EVALUACION = 9;  // Rhu-06 decide si aprueba
export const PASO_COMPETENCIA = 10;
export const PASO_MONITOREO = 11;

export const areaPorId = (id) => AREAS_RUTA.find((a) => a.id === id) || null;

/** Formularios de cada paso para un área, en el orden en que se llenan. */
export const formulariosDelPaso = (paso, area) => {
    switch (Number(paso)) {
        case 1: return ['Rhu-43'];
        case 2: return ['Rhu-14', 'Rhu-02', 'Rhu-01'];
        case 3: return ['Rhu-03', 'Rhu-15', 'Rhu-16', 'Rhu-40', 'Rhu-12', 'Rhu-13', 'Rhu-17'];
        case 4: return ['Rhu-09', 'Rhu-10'];
        case 5: return area?.plan ?? [];
        case 6: return ['Rhu-05', 'Rhu-18'];
        case 7: return area?.tp ?? [];
        case 8: return area?.sup ?? [];
        case 9: return ['Rhu-06', 'Rhu-07'];
        case 10: return ['Rhu-04'];
        case 11: return ['Rhu-34', 'Rhu-35', 'Rhu-39'];
        default: return [];
    }
};

export const PASO_TP = 7;
export const TIPOS_EVALUACION_TP = ['TEORICA', 'PRACTICA', 'AMBAS'];
const teoricasDe = (area) => (area?.tp ?? []).filter((c) => (area?.teoricas ?? []).includes(c));
const practicasDe = (area) => (area?.tp ?? []).filter((c) => !(area?.teoricas ?? []).includes(c));
/** El cargo tiene evaluaciones teóricas y prácticas: en el paso 7 se elige cuál se hace (o ambas). */
export const eligeEvaluacionTp = (area) => teoricasDe(area).length > 0 && practicasDe(area).length > 0;

/**
 * Formularios que hay que completar en el paso para este proceso: en el paso 7, solo los de la evaluación elegida
 * (`tipo`: TEORICA, PRACTICA o AMBAS; null = sin elegir, ninguno todavía; undefined = la base aún no tiene la columna
 * evaluacion_tp, y se exigen todos como antes). En los demás pasos, todos los del paso.
 */
export const formulariosRequeridos = (paso, area, tipo) => {
    if (Number(paso) !== PASO_TP || !eligeEvaluacionTp(area)) return formulariosDelPaso(paso, area);
    if (tipo === 'TEORICA') return teoricasDe(area);
    if (tipo === 'PRACTICA') return practicasDe(area);
    if (tipo === 'AMBAS' || tipo === undefined) return formulariosDelPaso(paso, area);
    return [];
};

/** Pasos que se cierran con uno solo de sus formularios: la capacitación es interna (Rhu-05) o externa (Rhu-18). */
export const bastaUno = (paso) => Number(paso) === 6;

/**
 * Instancia (número de registro) de un formulario según el paso: los pasos 4 a 10 se llenan de nuevo en cada ronda
 * (refuerzo o reentrenamiento); el monitoreo, una vez por año de monitoreo (ciclo).
 */
export const instanciaDe = (c, paso) => {
    const n = Number(paso);
    if (n === PASO_MONITOREO) return c.ciclo ?? 1;
    if (n >= PASO_REENTRENA && n <= PASO_COMPETENCIA) return c.ronda ?? 1;
    return 1;
};

// Carpeta de cada paso dentro de la carpeta del proceso (archivos/rhu/contrataciones/000123/…).
export const CARPETA_PASO = {
    1: '01-entrevista', 2: '02-contratacion', 3: '03-induccion', 4: '04-deteccion-necesidades', 5: '05-plan-entrenamiento',
    6: '06-capacitacion', 7: '07-evaluacion-teorica-practica', 8: '08-evaluacion-supervision', 9: '09-evaluacion-capacitacion',
    10: '10-competencia', 11: '11-monitoreo',
};

/** Carpeta de un proceso: su número con ceros (no el nombre ni el RUT, que son datos personales). */
export const carpetaProceso = (id) => `contrataciones/${String(Number(id)).padStart(6, '0')}`;

/**
 * Ruta (relativa a archivos/rhu) de un documento: carpeta del proceso / paso / ronda o año / Rhu-XX[_vN].ext.
 * Los pasos 4 a 10 se separan por ronda y el monitoreo por año, para que una ronda o un año nuevo no pise lo anterior.
 */
export const rutaDocumento = ({ id, paso, instancia, codigo, version, ext }) => {
    const n = Number(paso);
    const partes = [carpetaProceso(id), CARPETA_PASO[n]];
    if (n === PASO_MONITOREO) partes.push(`anio-${instancia}`);
    else if (n >= PASO_REENTRENA && n <= PASO_COMPETENCIA) partes.push(`ronda-${instancia}`);
    partes.push(`${codigo}${version > 1 ? `_v${version}` : ''}.${ext}`);
    return partes.join('/');
};

/** Paso que sigue a `paso` para el área (el 7 se salta si el cargo no tiene evaluación teórica/práctica propia). */
export const pasoSiguiente = (paso, area) => {
    const n = Number(paso) + 1;
    if (n === 7 && !(area?.tp?.length)) return 8;
    return Math.min(n, TOTAL_PASOS);
};

/** ¿Están listos los formularios del paso en la instancia dada? `formularios`: los guardados del proceso. */
export const pasoListo = (paso, area, instancia, formularios, tipoTp) => {
    const completo = (cod) => formularios.some((f) => Number(f.paso) === Number(paso) && f.codigo === cod && f.instancia === instancia && f.estado === 'COMPLETO');
    // Paso 7 sin elegir qué evaluación se hace: no está listo.
    if (Number(paso) === PASO_TP && eligeEvaluacionTp(area) && tipoTp !== undefined && !TIPOS_EVALUACION_TP.includes(tipoTp)) return false;
    const delPaso = formulariosRequeridos(paso, area, tipoTp);
    if (!delPaso.length) return true;
    return bastaUno(paso) ? delPaso.some(completo) : delPaso.every(completo);
};

/**
 * Qué pasa con el proceso al completar `codigo` con `datos` (regla pura: la usa el servicio y la prueban los tests).
 * `c`: { paso_actual, estado, ronda, ciclo }. `formularios`: los guardados, ya con este completo.
 * Devuelve { paso, estado, ronda, ciclo }.
 */
export const avance = (c, area, codigo, datos, formularios) => {
    let { paso_actual: paso, estado, ronda, ciclo } = c;
    ronda = ronda ?? 1; ciclo = ciclo ?? 1;
    if (codigo === 'Rhu-43') {
        if (datos.definicion === 'INICIO') return { paso: pasoSiguiente(1, area), estado: 'EN_CURSO', ronda, ciclo };
        if (datos.definicion === 'PAUSA') return { paso, estado: 'PAUSADO', ronda, ciclo };
        return { paso, estado: 'NO_CONTINUA', ronda, ciclo };
    }
    // No aprueba la evaluación de capacitación: vuelve a reforzar (paso 6) en una ronda nueva.
    if (paso === PASO_EVALUACION && codigo === 'Rhu-06' && datos.aprueba === 'NO') {
        return { paso: PASO_REFUERZO, estado: 'EN_CURSO', ronda: ronda + 1, ciclo };
    }
    if (!pasoListo(paso, area, instanciaDe({ ronda, ciclo }, paso), formularios, c.evaluacion_tp)) return { paso, estado, ronda, ciclo };

    if (paso === PASO_COMPETENCIA) return { paso: PASO_MONITOREO, estado: 'EN_MONITOREO', ronda, ciclo };
    if (paso === PASO_MONITOREO) {
        // La conclusión del monitoreo va en el Rhu-35 de este año.
        const r35 = formularios.find((f) => Number(f.paso) === PASO_MONITOREO && f.codigo === 'Rhu-35' && f.instancia === ciclo);
        if (r35?.datos?.cumple === 'NO') return { paso: PASO_REENTRENA, estado: 'EN_CURSO', ronda: ronda + 1, ciclo: ciclo + 1 };
        return { paso: PASO_MONITOREO, estado: 'EN_MONITOREO', ronda, ciclo: ciclo + 1 };
    }
    return { paso: pasoSiguiente(paso, area), estado: 'EN_CURSO', ronda, ciclo };
};
