// Ruta de ingreso y capacitación del personal (Gestión de Calidad › Contrataciones), en 11 pasos: de la entrevista del
// candidato a la entrega de competencia y su monitoreo anual. Misma definición que el backend
// (api-backend-adlone/src/utils/rutaIngreso.js) y que el diagrama de flujo acordado con Calidad. Los pasos son los mismos
// para todos los cargos; solo cambian el plan de entrenamiento (paso 5), la evaluación teórica y/o práctica (7) y la
// evaluación por supervisión (8). Un cargo sin evaluación teórica/práctica propia pasa del paso 6 al 8 (esa evaluación queda
// en el Rhu-06).

export type CodigoRhu = `Rhu-${string}`;

/** «Rhu-43» → «OI-FoGe-Rhu-43», el código (y id) de la ficha en Fichas. */
export const codigoFicha = (c: CodigoRhu) => `OI-FoGe-${c}`;

// Nombre de cada formulario de la ruta, por si su archivo todavía no está en Fichas.
export const NOMBRE_RHU: Record<string, string> = {
    'Rhu-01': 'Planilla de Contratación (contrato de trabajo)',
    'Rhu-02': 'Ficha de Contratación',
    'Rhu-03': 'Inducción Personal',
    'Rhu-04': 'Autorización de Competencia',
    'Rhu-05': 'Capacitación Interna',
    'Rhu-06': 'Evaluación para Capacitación',
    'Rhu-07': 'Antecedentes de Capacitación',
    'Rhu-09': 'Detección e identificación de necesidades de capacitación',
    'Rhu-10': 'Programa de Capacitación',
    'Rhu-11': 'Entrenamiento Muestreador Medio Ambiente',
    'Rhu-12': 'Firmas y V°B°',
    'Rhu-13': 'Recepción de Cargo (EPP y ropa corporativa)',
    'Rhu-14': 'Solicitud Inicio Proceso de Contratación',
    'Rhu-15': 'Información de Riesgos Laborales',
    'Rhu-16': 'Recepción Reglamento Interno',
    'Rhu-17': 'Capacitación en Seguridad',
    'Rhu-18': 'Participación curso de capacitación (externa)',
    'Rhu-20': 'Pauta I Evaluación eficacia muestreo aguas y Riles',
    'Rhu-21': 'Pauta II Evaluación en terreno',
    'Rhu-24': 'Evaluación Capacitación Unidad de Gestión de Muestras',
    'Rhu-25': 'Evaluación Teórica Unidad Operaciones MAM',
    'Rhu-26': 'Evaluación Teórica Gestión de Muestras MAM',
    'Rhu-27': 'Evaluación Capacitación Asistente Operativo MAM',
    'Rhu-28': 'Evaluación seguridad en terreno',
    'Rhu-29': 'Supervisión en terreno llenado de envases',
    'Rhu-31': 'Evaluación Teórica de Seguridad',
    'Rhu-33': 'Plan de Entrenamiento GEM',
    'Rhu-34': 'Programa de Monitoreo',
    'Rhu-35': 'Supervisión-Monitoreo de Proceso',
    'Rhu-36': 'Plan de Entrenamiento Asistente Comercial',
    'Rhu-37': 'Plan de entrenamiento Abastecimiento',
    'Rhu-38': 'Plan de Entrenamiento Asistente Gestión de Calidad',
    'Rhu-39': 'Supervisión Integral durante ejecución de Actividades',
    'Rhu-40': 'Recepción y Comprensión Política de Calidad',
    'Rhu-41': 'Plan Entrenamiento Asistente Operativo Medio Ambiente',
    'Rhu-42': 'Evaluación Capacitación Verificación Intermedia T°',
    'Rhu-43': 'Evaluación / Entrevista de Candidato',
    'Rhu-44': 'Plan Entrenamiento Jefe de Terreno',
};

export interface AreaRuta {
    /** Submódulo (opción del menú) que abre esta área. */
    id: string;
    /** Nombre corto, el del menú. */
    etiqueta: string;
    /** Nombre completo del cargo. */
    cargo: string;
    /** Paso 5: plan de entrenamiento. */
    plan: CodigoRhu[];
    /** Paso 7: evaluación teórica y/o práctica (vacía: queda en el Rhu-06 y el paso se salta). */
    tp: CodigoRhu[];
    /** De las del paso 7, las teóricas (las que lo dicen en su título); el resto son prácticas. */
    teoricas?: CodigoRhu[];
    /** Paso 8: evaluación por supervisión. */
    sup: CodigoRhu[];
    /** Asignaciones propuestas que Calidad debe confirmar. */
    propuestas?: CodigoRhu[];
    /** Unidad a la que pertenece: las de Medio Ambiente se agrupan en su propio panel. */
    unidad?: 'ma';
}

export const AREAS_RUTA: AreaRuta[] = [
    { id: 'gc-contrat-muestreador', etiqueta: 'Muestreadores', cargo: 'Muestreador Medio Ambiente', plan: ['Rhu-11'], tp: ['Rhu-31', 'Rhu-20', 'Rhu-42'], teoricas: ['Rhu-31'], sup: ['Rhu-21', 'Rhu-28', 'Rhu-29'], unidad: 'ma' },
    { id: 'gc-contrat-jefe-terreno', etiqueta: 'Jefe de Terreno', cargo: 'Jefe de Terreno', plan: ['Rhu-44'], tp: ['Rhu-31'], teoricas: ['Rhu-31'], sup: ['Rhu-39', 'Rhu-28'], unidad: 'ma' },
    { id: 'gc-contrat-asistente-operativo', etiqueta: 'Asistente Operativo MA', cargo: 'Asistente Operativo Medio Ambiente', plan: ['Rhu-41'], tp: ['Rhu-25', 'Rhu-27'], teoricas: ['Rhu-25'], sup: ['Rhu-35'], propuestas: ['Rhu-35'], unidad: 'ma' },
    { id: 'gc-contrat-gem', etiqueta: 'Gestión de Muestras', cargo: 'Gestión de Muestras (GEM)', plan: ['Rhu-33'], tp: ['Rhu-26', 'Rhu-24'], teoricas: ['Rhu-26'], sup: ['Rhu-35'], unidad: 'ma' },
    { id: 'gc-contrat-asistente-calidad', etiqueta: 'Asistente Gestión de Calidad', cargo: 'Asistente Gestión de Calidad', plan: ['Rhu-38'], tp: [], sup: ['Rhu-35'], propuestas: ['Rhu-35'] },
    { id: 'gc-contrat-asistente-comercial', etiqueta: 'Asistente Comercial', cargo: 'Asistente Comercial', plan: ['Rhu-36'], tp: [], sup: ['Rhu-35'], propuestas: ['Rhu-35'] },
    { id: 'gc-contrat-abastecimiento', etiqueta: 'Abastecimiento', cargo: 'Abastecimiento', plan: ['Rhu-37'], tp: [], sup: ['Rhu-35'], propuestas: ['Rhu-35'] },
];

/** La opción general (todas las áreas). */
export const ID_CONTRATACIONES_GENERAL = 'gc-contrat-general';
/** Panel de Medio Ambiente: sus cargos como tarjetas, igual que el panel de Equipos. */
export const ID_CONTRATACIONES_MA = 'gc-contrat-ma';

export const AREAS_MA = AREAS_RUTA.filter((a) => a.unidad === 'ma');
export const AREAS_SIN_UNIDAD = AREAS_RUTA.filter((a) => !a.unidad);

export const areaRutaPorId = (id: string) => AREAS_RUTA.find((a) => a.id === id);
export const esPantallaContrataciones = (id: string) => id === ID_CONTRATACIONES_GENERAL || id === ID_CONTRATACIONES_MA || !!areaRutaPorId(id);

export type FaseRuta = 'Selección' | 'Ingreso' | 'Capacitación' | 'Competencia';

export interface PasoRuta {
    n: number;
    titulo: string;
    fase: FaseRuta;
    /** Formularios fijos del paso. */
    formularios: CodigoRhu[];
    /** Paso que cambia según el cargo. */
    segunArea?: 'plan' | 'tp' | 'sup';
    /** Se cierra con uno solo de sus formularios (capacitación interna o externa). */
    bastaUno?: boolean;
    detalle: string;
}

export const TOTAL_PASOS = 11;
export const PASO_TP = 7;

// Paso 7: qué evaluación se hace (igual que el backend, utils/rutaIngreso.js).
export type TipoEvaluacionTp = 'TEORICA' | 'PRACTICA' | 'AMBAS';
export const teoricasDe = (area?: AreaRuta) => (area?.tp ?? []).filter((c) => (area?.teoricas ?? []).includes(c));
export const practicasDe = (area?: AreaRuta) => (area?.tp ?? []).filter((c) => !(area?.teoricas ?? []).includes(c));
/** El cargo tiene evaluaciones teóricas y prácticas: en el paso 7 se elige cuál se hace (o ambas). */
export const eligeEvaluacionTp = (area?: AreaRuta) => teoricasDe(area).length > 0 && practicasDe(area).length > 0;
/**
 * Formularios por llenar en el paso para el proceso: en el paso 7, los de la evaluación elegida (null: ninguno hasta
 * elegir; undefined: la base aún no guarda la elección y se piden todos, como antes). En los demás pasos, todos.
 */
export const formulariosRequeridos = (paso: number, area: AreaRuta | undefined, tipo: TipoEvaluacionTp | null | undefined): CodigoRhu[] => {
    const todos = area && paso === PASO_TP ? area.tp : formulariosDelPaso(PASOS_RUTA.find((x) => x.n === paso)!, area);
    if (paso !== PASO_TP || !eligeEvaluacionTp(area)) return todos;
    if (tipo === 'TEORICA') return teoricasDe(area);
    if (tipo === 'PRACTICA') return practicasDe(area);
    if (tipo === 'AMBAS' || tipo === undefined) return todos;
    return [];
};
export const PASO_EVALUACION = 9;
export const PASO_MONITOREO = 11;

export const PASOS_RUTA: PasoRuta[] = [
    { n: 1, titulo: 'Evaluación de entrevista', fase: 'Selección', formularios: ['Rhu-43'], detalle: 'Entrevista del candidato. Si no es seleccionado, el proceso termina.' },
    { n: 2, titulo: 'Contratación', fase: 'Ingreso', formularios: ['Rhu-14', 'Rhu-02', 'Rhu-01'], detalle: 'Solicitud de inicio de contratación con sus documentos, ficha y contrato.' },
    { n: 3, titulo: 'Inducción', fase: 'Ingreso', formularios: ['Rhu-03', 'Rhu-15', 'Rhu-16', 'Rhu-40', 'Rhu-12', 'Rhu-13', 'Rhu-17'], detalle: 'Inducción (con riesgos, reglamento y política de calidad), firmas, entrega de EPP y capacitación en seguridad.' },
    { n: 4, titulo: 'Detección de necesidades', fase: 'Capacitación', formularios: ['Rhu-09', 'Rhu-10'], detalle: 'Necesidades de capacitación y su inclusión en el programa de capacitación.' },
    { n: 5, titulo: 'Plan de entrenamiento', fase: 'Capacitación', formularios: [], segunArea: 'plan', detalle: 'El plan de entrenamiento del cargo.' },
    { n: 6, titulo: 'Capacitación', fase: 'Capacitación', formularios: ['Rhu-05', 'Rhu-18'], bastaUno: true, detalle: 'Capacitación interna (Rhu-05) o externa (Rhu-18): basta una.' },
    { n: 7, titulo: 'Evaluación teórica y/o práctica', fase: 'Capacitación', formularios: [], segunArea: 'tp', detalle: 'Las evaluaciones teóricas o prácticas del cargo. Si no tiene, se registra en el Rhu-06 y el paso se salta.' },
    { n: 8, titulo: 'Evaluación por supervisión', fase: 'Capacitación', formularios: [], segunArea: 'sup', detalle: 'La supervisión del cargo en su trabajo.' },
    { n: 9, titulo: 'Evaluación de capacitación', fase: 'Capacitación', formularios: ['Rhu-06', 'Rhu-07'], detalle: 'Aprueba con 70 % o más y se actualizan los antecedentes. Si no aprueba, vuelve al paso 6.' },
    { n: 10, titulo: 'Entrega de competencia', fase: 'Competencia', formularios: ['Rhu-04'], detalle: 'Autorización de competencia: el proceso pasa a monitoreo.' },
    { n: 11, titulo: 'Monitoreo anual', fase: 'Competencia', formularios: ['Rhu-34', 'Rhu-35', 'Rhu-39'], detalle: 'Cada año, con la imparcialidad en el muestreo. Si no cumple, se revisa la competencia y vuelve a detección de necesidades.' },
];

/** Formularios de un paso para un área (sin área: solo los fijos). */
export const formulariosDelPaso = (paso: PasoRuta, area?: AreaRuta): CodigoRhu[] => {
    if (!paso.segunArea) return paso.formularios;
    return area ? area[paso.segunArea] : [];
};

/** El paso no aplica al cargo (evaluación teórica/práctica sin formulario propio). */
export const pasoSaltado = (paso: PasoRuta, area?: AreaRuta) => !!area && !!paso.segunArea && area[paso.segunArea].length === 0;

/** Instancia de un formulario según el paso (igual que el backend): 4 a 10 por ronda; 11 por año de monitoreo. */
export const instanciaDelPaso = (proc: { ronda: number; ciclo: number }, paso: number) =>
    paso === PASO_MONITOREO ? proc.ciclo : paso >= 4 && paso <= 10 ? proc.ronda : 1;
