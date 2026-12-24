// api-backend-adlone/src/notifications/config/ficha.config.js

/**
 * Detail rows shared by every FICHA_* event. Rows whose resolved value is
 * empty (see placeholders.isEmptyValue) are omitted automatically by the
 * renderer.
 */
const FICHA_CAMPOS_BASE = [
    { icono: '🧪', label: 'Tipo de Monitoreo', variable: '{TIPO_FICHA_INFO}' },
    { icono: '🏭', label: 'Base de Operaciones', variable: '{BASE_OPERACIONES}' },
    { icono: '🏢', label: 'Empresa a Facturar', variable: '{EMPRESA_FACTURAR}' },
    { icono: '🔧', label: 'Empresa Servicio', variable: '{EMPRESA_SERVICIO}' },
    { icono: '📍', label: 'Fuente Emisora', variable: '{FUENTE_EMISORA}' },
    { icono: '🎯', label: 'Objetivo del Muestreo', variable: '{OBJETIVO_MUESTREO}' },
    { icono: '📌', label: 'Punto de Muestreo', variable: '{PUNTO_FICHA}' },
    { icono: '📌', label: 'Puntos de la Visita', variable: '{LISTA_PUNTOS_VISITA}' },
];

// Información del evento (quién y cuándo se realizó la acción), mostrada por
// separado de los datos de la ficha para no confundirla con sus atributos.
const EVENTO_META = { usuario: '{USUARIO}', fecha: '{FECHA}', hora: '{HORA}' };

// Avisos de Comercial sobre una ficha o visita que ya estaba en marcha: dicen en qué estado estaba y qué pasa ahora.
const FICHA_CAMPOS_CAMBIO = [
    { icono: '📋', label: 'Estado en que estaba', variable: '{ESTADO_PREVIO}' },
    { icono: '🔁', label: 'Qué pasa ahora', variable: '{QUE_PASA}' },
];

const OBSERVACION_DEFAULT = { etiqueta: 'Observaciones', variable: '{OBSERVACION}' };

const CTA_FICHA = { label: 'Ver {TIPO_REGISTRO} en ADL ONE', ruta: '/?ficha={ID_FICHA}' };

// Eventos de asignación/reprogramación de muestreo apuntan al Calendario,
// donde el responsable gestiona sus servicios agendados.
const CTA_CALENDARIO = { label: 'Ver Calendario en ADL ONE', ruta: '/?vista=calendario' };

// El evento de muestreo completado apunta al listado de Muestreos Ejecutados,
// donde se ve el avance/resultado del proceso recién finalizado.
const CTA_EJECUTADOS = { label: 'Ver Muestreos Ejecutados', ruta: '/?vista=ejecutados' };

const cambioMuestreo = (codigo, resumen) => ({
    codigo,
    categoria: 'FICHA',
    outcome: 'REPROGRAMADA',
    asunto: 'Cambio en el muestreo: {REGISTRO}',
    titulo: 'Cambio en el muestreo',
    resumen,
    campos: FICHA_CAMPOS_BASE,
    eventoMeta: EVENTO_META,
    bloqueEspecial: 'fichaServicios',
    observacion: OBSERVACION_DEFAULT,
    cta: CTA_CALENDARIO,
});

export const FICHA_CONFIG = [
    {
        codigo: 'FICHA_CREADA',
        categoria: 'FICHA',
        outcome: 'NUEVA',
        asunto: 'Nueva {TIPO_REGISTRO_MIN} ingresada: {REGISTRO}',
        titulo: '{TIPO_REGISTRO} Comercial Creada',
        resumen: 'Se ha creado la {TIPO_REGISTRO_MIN} {REGISTRO}.',
        campos: FICHA_CAMPOS_BASE,
        eventoMeta: EVENTO_META,
        observacion: OBSERVACION_DEFAULT,
        cta: CTA_FICHA,
    },
    {
        codigo: 'FICHA_REMUESTREO_CREADA',
        categoria: 'FICHA',
        outcome: 'NUEVA',
        asunto: 'Nueva Ficha de Remuestreo: #{CORRELATIVO} (Origen: Ficha #{ficha_original})',
        titulo: 'Ficha de Remuestreo Creada',
        resumen: 'Se ha creado la ficha de remuestreo #{CORRELATIVO}, originada desde la ficha #{ficha_original}.',
        campos: FICHA_CAMPOS_BASE,
        eventoMeta: EVENTO_META,
        observacion: OBSERVACION_DEFAULT,
        cta: CTA_FICHA,
    },
    {
        codigo: 'FICHA_APROBADA_TECNICA',
        categoria: 'FICHA',
        outcome: 'APROBADA',
        asunto: '{TIPO_REGISTRO} aceptada por Técnica: {REGISTRO}',
        titulo: '{TIPO_REGISTRO} Aprobada por Área Técnica',
        resumen: 'La {TIPO_REGISTRO_MIN} {REGISTRO} fue aprobada por el Área Técnica.',
        campos: FICHA_CAMPOS_BASE,
        eventoMeta: EVENTO_META,
        observacion: OBSERVACION_DEFAULT,
        cta: CTA_FICHA,
    },
    {
        codigo: 'FICHA_RECHAZADA_TECNICA',
        categoria: 'FICHA',
        outcome: 'RECHAZADA',
        asunto: 'URGENTE: {TIPO_REGISTRO} rechazada por Técnica: {REGISTRO}',
        titulo: '{TIPO_REGISTRO} Rechazada por Área Técnica',
        resumen: 'La {TIPO_REGISTRO_MIN} {REGISTRO} fue rechazada por el Área Técnica.',
        campos: FICHA_CAMPOS_BASE,
        eventoMeta: EVENTO_META,
        observacion: { etiqueta: 'Motivo del Rechazo', variable: '{OBSERVACION}' },
        cta: CTA_FICHA,
    },
    {
        codigo: 'FICHA_APROBADA_COORDINACION',
        categoria: 'FICHA',
        outcome: 'APROBADA',
        asunto: '{TIPO_REGISTRO} aceptada por Coordinación: {REGISTRO}',
        titulo: '{TIPO_REGISTRO} Aprobada por Coordinación',
        resumen: 'La {TIPO_REGISTRO_MIN} {REGISTRO} fue aprobada por Coordinación.',
        campos: FICHA_CAMPOS_BASE,
        eventoMeta: EVENTO_META,
        observacion: OBSERVACION_DEFAULT,
        cta: CTA_FICHA,
    },
    {
        codigo: 'FICHA_RECHAZADA_COORDINACION',
        categoria: 'FICHA',
        outcome: 'RECHAZADA',
        asunto: 'URGENTE: {TIPO_REGISTRO} devuelta por Coordinación: {REGISTRO}',
        titulo: '{TIPO_REGISTRO} Devuelta a Revisión por Coordinación',
        resumen: 'La {TIPO_REGISTRO_MIN} {REGISTRO} fue devuelta por Coordinación: debe corregirse y pasa de nuevo a revisión técnica.',
        campos: FICHA_CAMPOS_BASE,
        eventoMeta: EVENTO_META,
        observacion: { etiqueta: 'Motivo de Devolución', variable: '{OBSERVACION}' },
        cta: CTA_FICHA,
    },
    {
        codigo: 'FICHA_EDITADA_COMERCIAL',
        categoria: 'FICHA',
        outcome: 'EN_REVISION',
        asunto: '{TIPO_REGISTRO} modificada por Comercial: {REGISTRO}',
        titulo: '{TIPO_REGISTRO} Modificada por Comercial',
        resumen: 'Comercial modificó la {TIPO_REGISTRO_MIN} {REGISTRO}. Vuelve a validación técnica.',
        campos: [...FICHA_CAMPOS_BASE, ...FICHA_CAMPOS_CAMBIO],
        eventoMeta: EVENTO_META,
        observacion: { etiqueta: 'Qué se cambió', variable: '{OBSERVACION}' },
        cta: CTA_FICHA,
    },
    {
        codigo: 'FICHA_CANCELADA',
        categoria: 'FICHA',
        outcome: 'CANCELADA',
        asunto: '{TIPO_REGISTRO} cancelada: {REGISTRO}',
        titulo: '{TIPO_REGISTRO} Cancelada',
        resumen: 'La {TIPO_REGISTRO_MIN} {REGISTRO} fue cancelada por Comercial. No se borró nada: queda el motivo y el historial.',
        campos: [...FICHA_CAMPOS_BASE, ...FICHA_CAMPOS_CAMBIO],
        eventoMeta: EVENTO_META,
        observacion: { etiqueta: 'Motivo de la cancelación', variable: '{OBSERVACION}' },
        cta: CTA_FICHA,
    },
    {
        codigo: 'FICHA_ASIGNADA',
        categoria: 'FICHA',
        outcome: 'INFORMATIVA',
        asunto: 'Muestreo Asignado: {REGISTRO}',
        titulo: 'Muestreo Asignado',
        resumen: 'Se asignaron fechas y/o responsables de muestreo para la {TIPO_REGISTRO_MIN} {REGISTRO}.',
        campos: FICHA_CAMPOS_BASE,
        eventoMeta: EVENTO_META,
        bloqueEspecial: 'fichaServicios',
        observacion: OBSERVACION_DEFAULT,
        cta: CTA_CALENDARIO,
    },
    {
        codigo: 'FICHA_MUESTREO_CANCELADO',
        categoria: 'FICHA',
        outcome: 'CANCELADA',
        asunto: 'ADL ONE: {TITULO_CORREO}: {REGISTRO}',
        // ALCANCE_CANCELACION viene cuando desde la oficina se cancela una ficha o una visita completa
        titulo: (c) => (c.ALCANCE_CANCELACION === 'ficha' ? 'Ficha Cancelada' : c.ALCANCE_CANCELACION === 'visita' ? 'Visita Cancelada'
            : Number(c.CANTIDAD_CANCELADOS) > 1 ? 'Muestreos Cancelados' : 'Muestreo Cancelado'),
        resumen: (c) => (c.ALCANCE_CANCELACION === 'ficha' || c.ALCANCE_CANCELACION === 'visita'
            ? `Se canceló la ${c.ALCANCE_CANCELACION} ${c.REGISTRO} completa desde la oficina.`
            : Number(c.CANTIDAD_CANCELADOS) > 1
            ? `Se cancelaron ${c.CANTIDAD_CANCELADOS} puntos de la ${c.TIPO_REGISTRO_MIN} ${c.REGISTRO}.`
            : `Un muestreo de la ${c.TIPO_REGISTRO_MIN} ${c.REGISTRO} fue cancelado.`),
        campos: [...FICHA_CAMPOS_BASE.filter((x) => !['{PUNTO_FICHA}', '{LISTA_PUNTOS_VISITA}'].includes(x.variable)), { icono: '📌', label: 'Puntos cancelados', variable: '{PUNTOS_CANCELADOS}' }],
        eventoMeta: EVENTO_META,
        observacion: { etiqueta: 'Motivo de Cancelación', variable: '{OBSERVACION}' },
        cta: CTA_CALENDARIO,
    },
    // Los cuatro avisos de cambio de un muestreo son un solo correo, «Cambio en el muestreo»; solo cambia la frase que dice qué se modificó.
    // Se mantienen cuatro códigos porque cada uno decide a quién se avisa (destinatarios en la base de datos).
    cambioMuestreo('FICHA_MUESTREO_REAGENDADO', 'Se cambió la fecha de un muestreo de la {TIPO_REGISTRO_MIN} {REGISTRO}.'),
    cambioMuestreo('FICHA_MUESTREO_REASIGNADO', 'Se cambió el responsable de un muestreo de la {TIPO_REGISTRO_MIN} {REGISTRO}.'),
    cambioMuestreo('FICHA_MUESTREO_REAGENDADO_REASIGNADO', 'Se cambiaron la fecha y el responsable de un muestreo de la {TIPO_REGISTRO_MIN} {REGISTRO}.'),
    cambioMuestreo('FICHA_MUESTREO_REPROGRAMADO', 'Se modificó la programación de un muestreo de la {TIPO_REGISTRO_MIN} {REGISTRO}.'),

    {
        codigo: 'FICHA_MUESTREO_COMPLETADO',
        categoria: 'FICHA',
        outcome: 'INFORMATIVA',
        // Una visita (varios puntos) se anuncia una sola vez, cuando están todos sus puntos y las firmas
        asunto: (c) => `${c.TIPO_REGISTRO === 'Visita' ? 'Visita completada' : 'Muestreo Completado'}: ${c.REGISTRO} - Servicio ${c.numero_servicio ?? c.NUMERO_SERVICIO ?? 1}/${c.total_servicios ?? c.TOTAL_SERVICIOS ?? 1}`,
        titulo: (c) => (c.TIPO_REGISTRO === 'Visita' ? 'Visita completada' : 'Muestreo Completado'),
        resumen: 'Se completó el servicio {NUMERO_SERVICIO}/{TOTAL_SERVICIOS} de la {TIPO_REGISTRO_MIN} {REGISTRO}.',
        // El detalle de los puntos va en su propio bloque (por eso no se repite la lista de nombres)
        campos: [
            ...FICHA_CAMPOS_BASE.filter((c) => !['{PUNTO_FICHA}', '{LISTA_PUNTOS_VISITA}'].includes(c.variable)),
            { icono: '👤', label: 'Muestreador', variable: '{MUESTREADOR}' },
            { icono: '✍️', label: 'Observador en terreno', variable: '{OBSERVADOR}' },
            { icono: '✍️', label: 'Supervisor', variable: '{SUPERVISOR}' },
        ],
        bloqueEspecial: 'puntosCompletados',
        eventoMeta: EVENTO_META,
        cta: CTA_EJECUTADOS,
    },
    {
        codigo: 'FICHA_INFORME_COMPLETO',
        categoria: 'FICHA',
        outcome: 'APROBADA',
        asunto: 'Informe Completo: {REGISTRO}',
        titulo: 'Informe Completo',
        resumen: 'Todos los resultados del servicio de la {TIPO_REGISTRO_MIN} {REGISTRO} ya están cargados. Queda disponible para facturar.',
        campos: FICHA_CAMPOS_BASE,
        eventoMeta: EVENTO_META,
        cta: CTA_EJECUTADOS,
    },
    {
        codigo: 'FICHA_CICLO_FINALIZADO',
        categoria: 'FICHA',
        outcome: 'APROBADA',
        asunto: 'Ciclo Finalizado: {REGISTRO}',
        titulo: 'Ciclo de la {TIPO_REGISTRO} Finalizado',
        resumen: 'Todos los servicios programados de la {TIPO_REGISTRO_MIN} {REGISTRO} ya tienen su informe completo.',
        campos: FICHA_CAMPOS_BASE,
        eventoMeta: EVENTO_META,
        cta: CTA_FICHA,
    },
];
