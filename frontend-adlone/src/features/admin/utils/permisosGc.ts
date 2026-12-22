// Permisos de Gestión de Calidad que antes dependían del nombre del rol. Se otorgan en Configurar rol / permisos
// (módulo «Gestión de Calidad»). El backend (api-backend-adlone/src/utils/permisosCalidad.js) es quien valida el acceso;
// aquí solo se decide qué se muestra. Mientras la migración add_permisos_gc_por_rol.sql no se ejecute, el backend
// los entrega al iniciar sesión según el rol (la regla anterior), así la pantalla no cambia.

export const PERMISOS_GC = {
    QUEJAS: 'GC_QUEJAS',
    AUDITORIAS: 'GC_AUDITORIAS',
    DOCUMENTOS: 'GC_DOCUMENTOS_PROTEGIDOS',
    CONTRAT_PERSONAL: 'GC_CONTRAT_PERSONAL',
    CONTRAT_ENMENDAR: 'GC_CONTRAT_ENMENDAR',
    CONTRAT_CARGA: 'GC_CONTRAT_CARGA',
    CONTRAT_ELIMINAR: 'GC_CONTRAT_ELIMINAR',
    OBS_ELIMINADAS: 'GC_EQ_OBS_ELIMINADAS',
    ALCANCE: 'GC_ALCANCE_EQUIPOS',
    VERIF_TEMP_ELIMINAR: 'GC_VERIF_TEMP_ELIMINAR', // Verificación de Temperatura: eliminar en cualquier estado (Informática)
} as const;

/** Con cualquiera de los permisos de Contrataciones se entra a la sección; sin ninguno, no se ve (ni el menú ni la pantalla). */
export const VER_CONTRATACIONES = [PERMISOS_GC.CONTRAT_PERSONAL, PERMISOS_GC.CONTRAT_ENMENDAR, PERMISOS_GC.CONTRAT_CARGA, PERMISOS_GC.CONTRAT_ELIMINAR];

/** Con cualquiera de estos se ve la subsección Calidad (quejas y apelaciones, auditorías, documentos). */
export const VER_CALIDAD = [PERMISOS_GC.QUEJAS, PERMISOS_GC.AUDITORIAS, PERMISOS_GC.DOCUMENTOS];

/** Acciones exclusivas de Gestión de Calidad (MAM incluida): con cualquiera, se ve lo que el manual marca así. */
export const ACCIONES_AREA_CALIDAD = [
    PERMISOS_GC.CONTRAT_PERSONAL, PERMISOS_GC.CONTRAT_ENMENDAR, PERMISOS_GC.CONTRAT_CARGA, PERMISOS_GC.OBS_ELIMINADAS,
];

/** Permiso que pide cada tarjeta de la subsección Calidad (id de la opción → permisos; con uno basta). */
export const PERMISO_OPCION_CALIDAD: Record<string, string[]> = {
    'gc-dashboard': [PERMISOS_GC.QUEJAS, PERMISOS_GC.AUDITORIAS],
    'gc-quejas': [PERMISOS_GC.QUEJAS],
    'gc-apelaciones': [PERMISOS_GC.QUEJAS],
    'gc-listado-qa': [PERMISOS_GC.QUEJAS],
    'gc-programa-auditoria': [PERMISOS_GC.AUDITORIAS],
    'gc-auditorias': [PERMISOS_GC.AUDITORIAS],
    'gc-acciones': [PERMISOS_GC.AUDITORIAS],
    'gc-documentos-protegidos': [PERMISOS_GC.DOCUMENTOS],
};
