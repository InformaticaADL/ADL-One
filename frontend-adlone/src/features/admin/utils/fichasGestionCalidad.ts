// Temas de «Fichas» (unidad Gestión de Calidad): cada uno es una opción del menú que abre el panel con sus formularios.
// `grupo` es el nombre del tema que entrega el backend (fichasGestionCalidad.service.js); `etiqueta`, cómo se muestra.
export const TEMAS_FICHAS_GC = [
    { id: 'gc-fichas-contratacion', etiqueta: 'Contratación e Ingreso', grupo: 'Contratación e ingreso' },
    { id: 'gc-fichas-capacitacion', etiqueta: 'Capacitaciones', grupo: 'Capacitación' },
    { id: 'gc-fichas-entrenamiento', etiqueta: 'Planes de Entrenamiento', grupo: 'Planes de entrenamiento' },
    { id: 'gc-fichas-competencias', etiqueta: 'Evaluaciones y Autorización de Competencias', grupo: 'Evaluaciones y autorización de competencias' },
    { id: 'gc-fichas-supervision', etiqueta: 'Supervisión y Monitoreo', grupo: 'Supervisión y monitoreo' },
    { id: 'gc-fichas-seguridad', etiqueta: 'Seguridad', grupo: 'Seguridad' },
] as const;

export type TemaFichasGc = (typeof TEMAS_FICHAS_GC)[number];

export const temaFichasPorId = (id: string): TemaFichasGc | undefined => TEMAS_FICHAS_GC.find((t) => t.id === id);
