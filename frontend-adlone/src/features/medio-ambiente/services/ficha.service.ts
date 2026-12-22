import apiClient from '../../../config/axios.config';

interface FichaUser {
    id?: number;
    id_usuario?: number;
    nombre_usuario?: string;
    usuario?: string;
    [key: string]: unknown;
}

interface ObsPayload {
    observaciones?: string;
    [key: string]: unknown;
}

export interface OpcionCadena {
    id_laboratorio: string;
    laboratorio: string;
    formato: 'hidrolab' | 'adl';
    generado: boolean;
    actualizado: string | null;
}
/** Una opción de un grupo de análisis: laboratorio y formato. `n` es el número con que se elige. */
export interface OpcionDeGrupo {
    n: number;
    id_laboratorio: string;
    laboratorio: string;
    formato: 'hidrolab' | 'adl';
    principal: boolean;
}
/** Análisis que comparten los mismos laboratorios (principal y segunda opción). */
export interface GrupoDeAnalisis {
    clave: string;
    titulo: string;
    analisis: string[];
    opciones: OpcionDeGrupo[];
}
export interface CadenaDelPlan {
    id_laboratorio: string;
    laboratorio: string;
    formato: 'hidrolab' | 'adl';
    grupos: string[];
    sufijo: string;
    generado: boolean;
    actualizado: string | null;
}
export interface CadenasDeMuestreo {
    listo: boolean;
    motivo: string | null;
    opciones: OpcionCadena[];
    /** Solo con una API que ya agrupa los análisis; con una anterior no vienen y queda la lista de siempre. */
    grupos?: GrupoDeAnalisis[];
    asignacion?: Record<string, number>;
    unir?: boolean;
    cadenas?: CadenaDelPlan[];
}

export interface OpcionEnvioFoma { ids: number[]; puntos: string[]; todos: boolean; archivo: string | null; existe: boolean; enviado: boolean }
export interface HistorialEnviosData {
    envios: Array<{
        id_envio_doc: number; fecha: string; usuario: string | null; origen: string; asunto: string | null; modo: string; estado: string; error: string | null;
        numero_enmienda: number | null; puntos: number[]; adjuntos: Array<{ nombre: string; bytes: number | null }>;
        destinatarios: Array<{ tipo: string; correo: string; cliente: boolean; resultado: string | null; detalle: string | null; fecha_rebote: string | null }>;
    }>;
    cambios: Array<{ id_cambio: number; fecha: string; entidad: string; campo: string | null; accion: string; valor_anterior: string | null; valor_nuevo: string | null; usuario: string | null; numero_enmienda: number | null }>;
}

export interface FotoEdicion { nombre: string; tipo: 'general' | 'medicion'; fase: string; numero: number | null; bytes: number; fecha: string; ruta: string }
export interface PuntoConFotos { id_agendamam: number; punto: string; frecuencia: string; puntual: boolean; fotos: FotoEdicion[] }

export interface CambioPedido { id_agendamam: number; campo: string; valor: string; antes?: string | null }
export interface EquipoEdicion { id_equipo: number; nombre: string; codigo: string | null; tipoequipo: string | null; que_mide: string | null; error0: number | null; error15: number | null; error30: number | null; usado_instalacion: string; usado_retiro: string }
export interface EquiposEnmienda { equipos: EquipoEdicion[]; usados: Record<string, number[]>; termometros: Record<string, number | null>; temperatura_fc: number | null }
export interface TecnicaPedida { id_agendamam: number; id_tecnica: number; valor: string; antes?: string | null }
export interface TecnicaEdicion { id_tecnica: number; nombre: string; valor: string; cumplimiento: string | null; opciones: string[] | null }
export interface PuntoEdicion {
    id_agendamam: number; punto: string; correlativo: string; cancelado: boolean; tipo: string; ma_coordenadas: string | null;
    campos: Record<string, string | null>; equipos: EquiposEnmienda | null; tecnicas: TecnicaEdicion[];
}
export interface CoordenadaPedida { id_agendamam: number; zona: string; utmNorte: string; utmEste: string }
export interface EstadoEnmienda { enmendable: boolean; modo: 'edicion' | 'enmienda' | null; codigo: string | null; razon: string | null; siguiente: number; pendientesDeEnvio: number[] }

export const fichaService = {
    getAll: async () => {
        const response = await apiClient.get('/api/fichas/');
        return response.data;
    },
    getEnProceso: async (month?: number, year?: number) => {
        let url = '/api/fichas/en-proceso';
        const params = new URLSearchParams();
        if (month) params.append('month', month.toString());
        if (year) params.append('year', year.toString());

        const queryString = params.toString();
        if (queryString) url += `?${queryString}`;

        const response = await apiClient.get(url);
        return response.data;
    },
    getMuestreosEjecutados: async () => {
        const response = await apiClient.get('/api/fichas/ejecutados');
        return response.data;
    },
    updateRealizadoGem: async (idAgendamam: number, isRealizado: boolean) => {
        const response = await apiClient.patch(`/api/fichas/agenda/${idAgendamam}/realizado-gem`, { isRealizado });
        return response.data;
    },
    // Deshace «Realizado por GEM» (solo la Jefatura Técnica); el motivo queda en el historial de la ficha. El OI no se toca.
    revertirRealizadoGem: async (idAgendamam: number, motivo: string) => {
        const response = await apiClient.post(`/api/fichas/agenda/${idAgendamam}/revertir-realizado`, { motivo });
        return response.data;
    },
    // alcance: 'punto' (solo este), 'visita' (todos los puntos) o 'puntos' (los de idsAgenda). Sin él, el valor por defecto del programa.
    updateCasoAdlab: async (idAgendamam: number, casoAdlab: string, opciones?: { alcance?: 'punto' | 'visita' | 'puntos'; idsAgenda?: number[] }) => {
        const response = await apiClient.patch(`/api/fichas/agenda/${idAgendamam}/caso-adlab`, { casoAdlab, ...(opciones || {}) });
        return response.data;
    },
    // Valor por defecto del programa y otros puntos de la visita, para preguntar a qué puntos va el OI
    getOpcionesOi: async (idAgendamam: number): Promise<{ programa: string | null; modoPorDefecto: 'punto' | 'visita'; puntos: { id_agenda: number; id_ficha: number; punto: string | null; retiro_completado: boolean; caso_adlab: string | null }[] }> => {
        const response = await apiClient.get(`/api/fichas/agenda/${idAgendamam}/oi-opciones`);
        return response.data?.data;
    },
    /** FoMa de una visita: 'oi' (uno por punto o por los que comparten OI) o 'visita' (uno solo con todos los puntos). */
    generarFomaVisita: async (idAgendamam: number, formato: 'oi' | 'visita') => {
        const response = await apiClient.post('/api/fichas/regenerar-documentos', { id_agendamam: idAgendamam, formato_foma: formato });
        return response.data as { success: boolean; data: { archivos: string[] } };
    },
    /** Cadenas de custodia que admite un muestreo (laboratorio y formato) y cuáles ya existen. */
    getCadenasOpciones: async (idAgendamam: number) => {
        const response = await apiClient.get('/api/fichas/cadena-opciones', { params: { id_agendamam: idAgendamam } });
        return response.data.data as CadenasDeMuestreo;
    },
    generarCadena: async (idAgendamam: number, idLaboratorio: string, formato: OpcionCadena['formato']) => {
        const response = await apiClient.post('/api/fichas/cadena-generar', { id_agendamam: idAgendamam, id_laboratorio: idLaboratorio, formato });
        return response.data.data as { message: string; regenerada: boolean };
    },
    /** Por grupos de análisis: la opción elegida para cada grupo y si los que coinciden en laboratorio y formato van en una sola cadena. */
    generarCadenasPorGrupos: async (idAgendamam: number, asignacion: Record<string, number>, unir: boolean) => {
        const response = await apiClient.post('/api/fichas/cadena-generar', { id_agendamam: idAgendamam, asignacion, unir });
        return response.data.data as { message: string; cadenas: { laboratorio: string; formato: string; sufijo: string; regenerada: boolean }[]; apartadas?: string[] };
    },
    regenerarDocumentos: async (idAgendamam: number, opts: { foma: boolean; cadena: boolean }) => {
        const response = await apiClient.post('/api/fichas/regenerar-documentos', {
            id_agendamam: idAgendamam,
            foma: opts.foma,
            cadena: opts.cadena
        });
        return response.data as {
            success: boolean;
            data: {
                foma: { ok: boolean; error?: string } | null;
                cadena: { ok: boolean; regenerados?: number; error?: string } | null;
            };
        };
    },

    create: async (data: Record<string, unknown>) => {
        const response = await apiClient.post('/api/fichas/create', data);
        return response.data;
    },
    // Visita con varios puntos: una ficha por punto (mismos datos y análisis, costo operativo una sola vez), agrupadas.
    createGrupo: async (data: Record<string, unknown>) => {
        const response = await apiClient.post('/api/fichas/create-grupo', data);
        return response.data;
    },
    // Agrupa fichas que ya existen (misma empresa y centro) como una sola visita.
    agrupar: async (ids: number[], nota?: string, conservarOrden?: boolean) => {
        const response = await apiClient.post('/api/fichas/agrupar', { ids, nota, conservarOrden });
        return response.data;
    },
    desagrupar: async (idGrupo: number) => {
        const response = await apiClient.post('/api/fichas/desagrupar', { id_grupo: idGrupo });
        return response.data;
    },
    // Grupo de una ficha con todos sus puntos; null si no pertenece a ninguno.
    getGrupo: async (id: number) => {
        const response = await apiClient.get(`/api/fichas/${id}/grupo`);
        return response.data;
    },
    // Programación y ejecución de la ficha: un renglón por servicio con su estado y fechas, más un resumen.
    getProgramacion: async (id: number) => {
        const response = await apiClient.get(`/api/fichas/${id}/programacion`);
        return response.data?.data;
    },
    // Acompañante (opcional) de la visita a la que pertenece la ficha; id_grupo null si la ficha va sola.
    getAcompanante: async (id: number): Promise<{ id_grupo: number | null; id_muestreador: number | null; nombre: string | null }> => {
        const response = await apiClient.get(`/api/fichas/${id}/acompanante`);
        return response.data?.data ?? response.data;
    },
    setAcompanante: async (id: number, idMuestreador: number | null) => {
        const response = await apiClient.put(`/api/fichas/${id}/acompanante`, { id_muestreador: idMuestreador });
        return response.data;
    },
    update: async (id: number, data: Record<string, unknown>, user?: FichaUser) => {
        const payload = { ...data, user };
        const response = await apiClient.post(`/api/fichas/${id}/update`, payload);
        return response.data;
    },
    getById: async (id: number) => {
        const response = await apiClient.get(`/api/fichas/${id}`);
        return response.data;
    },
    approve: async (id: number, data: ObsPayload) => {
        const response = await apiClient.post(`/api/fichas/${id}/approve`, data);
        return response.data;
    },
    reject: async (id: number, data: ObsPayload) => {
        const response = await apiClient.post(`/api/fichas/${id}/reject`, data);
        return response.data;
    },
    // Aprueba de una vez todos los puntos de la visita de la ficha (etapa: 'tecnica' | 'coordinacion')
    aprobarVisita: async (id: number, etapa: 'tecnica' | 'coordinacion', data: ObsPayload) => {
        const response = await apiClient.post(`/api/fichas/${id}/approve-visita/${etapa}`, data);
        return response.data;
    },
    /** Devuelve a Comercial todos los puntos pendientes de la visita de la ficha (mismo motivo para todos). */
    rechazarVisita: async (id: number, etapa: 'tecnica' | 'coordinacion', data: ObsPayload) => {
        const response = await apiClient.post(`/api/fichas/${id}/reject-visita/${etapa}`, data);
        return response.data;
    },
    /** Edita solo nombre, zona, coordenadas y mapa de los puntos de una visita. */
    actualizarPuntosVisita: async (id: number, puntos: Array<{ id: number; punto: string; zona: string; utmNorte: string; utmEste: string; refGoogle: string }>) => {
        const response = await apiClient.post(`/api/fichas/${id}/puntos-visita`, { puntos });
        return response.data;
    },
    /** «Editar visita»: quita puntos (cada uno se cancela con un motivo). Si queda uno solo, la visita se deshace. */
    actualizarObservacionComercial: async (id: number, observacion: string) => {
        const response = await apiClient.post(`/api/fichas/${id}/observacion-comercial`, { observacion });
        return response.data;
    },

    actualizarObservacionMuestreador: async (id: number, cambios: Array<{ id: number; texto: string }>) => {
        const response = await apiClient.post(`/api/fichas/${id}/observacion-muestreador`, { cambios });
        return response.data;
    },

    /** Suma una observación para el muestreador (Técnica o Coordinación) sin validar la ficha; queda en todos los puntos de la visita. */
    agregarIndicacionMuestreador: async (id: number, etapa: 'tecnica' | 'coordinacion', texto: string) => {
        const response = await apiClient.post(`/api/fichas/${id}/indicacion-muestreador/${etapa}`, { texto });
        return response.data;
    },

    quitarPuntosVisita: async (id: number, data: { ids: number[]; idMotivo: number; observacion: string }) => {
        const response = await apiClient.post(`/api/fichas/${id}/quitar-puntos`, data);
        return response.data;
    },
    /** «Editar visita»: agrega puntos nuevos (cada uno, una ficha más de la visita) con sus análisis y su parte del costo operativo. */
    agregarPuntosVisita: async (id: number, data: { antecedentes: Record<string, unknown>; puntos: Array<Record<string, unknown>>; observaciones?: string }) => {
        const response = await apiClient.post(`/api/fichas/${id}/agregar-puntos`, data);
        return response.data;
    },
    /** «Editar visita»: antecedentes comunes y/o análisis y precio de cada punto (cada punto conserva lo suyo). */
    actualizarVisita: async (id: number, data: { antecedentes?: Record<string, unknown>; analisisPorFicha?: Array<{ id: number; analisis: any[]; costoOperativo: { activo: boolean; uf: number } }>; observaciones?: string }) => {
        const response = await apiClient.post(`/api/fichas/${id}/editar-visita`, data);
        return response.data;
    },
    approveCoordinacion: async (id: number, data: ObsPayload) => {
        const response = await apiClient.post(`/api/fichas/${id}/approve-coordinacion`, data);
        return response.data;
    },
    reviewCoordinacion: async (id: number, data: ObsPayload) => {
        const response = await apiClient.post(`/api/fichas/${id}/review-coordinacion`, data);
        return response.data;
    },
    updateAgenda: async (id: number, data: Record<string, unknown>) => {
        const response = await apiClient.post(`/api/fichas/${id}/agenda`, data);
        return response.data;
    },
    getForAssignment: async () => {
        const response = await apiClient.get('/api/fichas/for-assignment');
        return response.data;
    },
    resolveGoogleUrl: async (url: string) => {
        const response = await apiClient.get(`/api/fichas/resolve-url?url=${encodeURIComponent(url)}`);
        return response.data.data; // returns { finalUrl: string }
    },
    getAssignmentDetail: async (id: number) => {
        const response = await apiClient.get(`/api/fichas/${id}/assignment-detail`);
        return response.data.data; // Backend wraps in { success, data, message }
    },
    batchUpdateAgenda: async (data: {
        assignments: {
            id: number,
            fecha: string | null,
            fechaRetiro?: string | null,
            idMuestreadorInstalacion: number | null,
            idMuestreadorRetiro: number | null,
            idFichaIngresoServicio: number,
            frecuenciaCorrelativo: string
        }[],

        user?: FichaUser,
        observaciones?: string,
        observacionNotificacion?: string | null,
        reactivating?: boolean
    }) => {
        const response = await apiClient.post('/api/fichas/batch-agenda', data);
        return response.data.data; // Access nested data from successResponse wrapper
    },
    getHistorial: async (id: number) => {
        const response = await apiClient.get(`/api/fichas/${id}/historial`);
        return response.data.data;
    },
    // `tambien`: agendas de otros puntos de la misma visita que se cancelan junto con esta (mismo motivo y observación).
    /** El FoMa de la visita como quedaría si se cancelan esos puntos, sin cancelar nada. */
    vistaPreviaFomaCancelacion: async (data: { idAgenda: number; cancelar: number[]; motivo: string; observacion: string }) => {
        const response = await apiClient.post('/api/fichas/foma-vista-previa', data);
        return (response.data.data || response.data) as { nombre: string; pdf_base64: string };
    },
    cancelAgendaSampling: async (idAgenda: number, idFicha: number, user: FichaUser, motivo_cancelacion: string, idMotivoCancelacion: number, tambien: number[] = []) => {
        const response = await apiClient.post('/api/fichas/cancel-sampling', { idAgenda, idFicha, user, motivo_cancelacion, idMotivoCancelacion, tambien });
        return response.data;
    },
    // Portada del usuario: lo que le toca atender según sus permisos (todo en visitas).
    getResumenInicio: async (): Promise<any> => {
        const response = await apiClient.get('/api/fichas/mi-resumen');
        return response.data?.data ?? {};
    },
    // Dashboard Operativo (en visitas): embudo por etapa y agenda reciente (una fila por punto y servicio).
    getDashboardOperativo: async (): Promise<{ etapas: { etapa: string; visitas: number; puntos: number; dias_mas_antigua: number | null }[]; agenda: any[]; generado: string }> => {
        const response = await apiClient.get('/api/fichas/dashboard-operativo');
        return response.data?.data ?? { etapas: [], agenda: [], generado: '' };
    },
    // Fichas parecidas ya creadas (mismo cliente, centro, objetivo y punto) para avisar antes de grabar una duplicada.
    getPosiblesDuplicadas: async (p: { cliente: number | string; centro: number | string; objetivo: number | string; puntos: string[]; dias?: number }): Promise<{ id: number; ficha: string; punto: string; fecha: string; estado: string }[]> => {
        const response = await apiClient.get('/api/fichas/posibles-duplicadas', { params: { cliente: p.cliente, centro: p.centro, objetivo: p.objetivo, puntos: p.puntos.join('|'), dias: p.dias ?? 30 } });
        return response.data?.data ?? [];
    },
    // Cancela una ficha completa con motivo (p. ej. una ficha duplicada). No borra nada.
    cancelarFicha: async (id: number, idMotivo: number, observacion: string) => {
        const response = await apiClient.post(`/api/fichas/${id}/cancel-ficha`, { idMotivo, observacion });
        return response.data;
    },
    // Cancela una visita completa (duplicada o creada por error) con motivo: todos sus puntos. No borra nada.
    cancelarVisita: async (id: number, idMotivo: number, observacion: string) => {
        const response = await apiClient.post(`/api/fichas/${id}/cancelar-visita`, { idMotivo, observacion });
        return response.data;
    },
    // Quita la asignación (responsable y fecha): el servicio vuelve a quedar pendiente de coordinar. No es una cancelación.
    quitarAsignacion: async (idsAgenda: number[], observacion?: string) => {
        const response = await apiClient.post('/api/fichas/unassign-agenda', { idsAgenda, observacion });
        return response.data;
    },
    // Otros puntos de la visita que comparten este muestreo y todavía se pueden cancelar (vacío si la ficha no es de una visita).
    // modo 'ejecutados': en cambio devuelve los que ya se ejecutaron (para moverse entre ellos en el detalle).
    getPuntosVisita: async (idAgenda: number, modo: 'cancelables' | 'ejecutados' = 'cancelables'): Promise<{ id_agenda: number; id_ficha: number; punto: string | null; correlativo: string }[]> => {
        const response = await apiClient.get(`/api/fichas/agenda/${idAgenda}/puntos-visita`, { params: { modo } });
        return response.data?.data ?? [];
    },
    getSamplingEquipos: async (idFicha: number, correlativo: string) => {
        const response = await apiClient.get(`/api/fichas/${idFicha}/sampling-equipos?correlativo=${correlativo}`);
        return response.data;
    },
    downloadPdf: async (id: number) => {
        const response = await apiClient.get(`/api/fichas/${id}/pdf`, { responseType: 'blob' });
        return response.data;
    },
    downloadExcel: async (id: number) => {
        const response = await apiClient.get(`/api/fichas/${id}/excel`, { responseType: 'blob' });
        return response.data;
    },
    // El FoMa va al cliente: los destinatarios los define el servidor (contacto de empresa, contactos del centro y copia interna).
    enviarDocumentoManual: async (data: { idFicha: number; correlativo: string; documento: any; idsPuntos?: number[] }) => {
        const response = await apiClient.post('/api/fichas/enviar-documento-manual', data);
        return response.data;
    },
    // Corrección de datos de un muestreo ya subido (solo con el permiso EDITAR_MUESTREO): edición si el FoMa no se envió, enmienda si ya se envió.
    getEstadoEnmienda: async (idFicha: number, correlativo: string) => {
        const response = await apiClient.get('/api/fichas/enmienda-estado', { params: { idFicha, correlativo } });
        return (response.data.data || response.data) as EstadoEnmienda;
    },
    getVisitaEdicion: async (idFicha: number, correlativo: string) => {
        const response = await apiClient.get('/api/fichas/visita-edicion', { params: { idFicha, correlativo } });
        return ((response.data.data || response.data) as { puntos: PuntoEdicion[] }).puntos;
    },
    enmendarMuestreo: async (data: { idFicha: number; correlativo: string; motivo: string; cambios: CambioPedido[]; tecnicas?: TecnicaPedida[]; coordenadas?: CoordenadaPedida[] }) => {
        const response = await apiClient.post('/api/fichas/enmendar', data);
        return (response.data.data || response.data) as { modo: 'edicion' | 'enmienda'; enmienda: { numero: number | null; resumen: string }; documentos?: unknown };
    },
    borradorEnmienda: async (data: { idFicha: number; correlativo: string; motivo: string; cambios: CambioPedido[]; tecnicas?: TecnicaPedida[]; coordenadas?: CoordenadaPedida[] }) => {
        const response = await apiClient.post('/api/fichas/enmienda-borrador', data);
        return (response.data.data || response.data) as { nombre: string; pdf_base64: string };
    },
    // Edición de fotos de un muestreo (solo con el permiso EDITAR_MUESTREO). Las fotos no van al cliente: no hay enmienda ni documentos que rehacer.
    getFotosEdicion: async (idFicha: number, correlativo: string) => {
        const response = await apiClient.get('/api/fichas/fotos-edicion', { params: { idFicha, correlativo } });
        return ((response.data.data || response.data).puntos || []) as PuntoConFotos[];
    },
    agregarFotoEdicion: async (idAgendamam: number, fase: string, archivo: File) => {
        const form = new FormData();
        form.append('idAgendamam', String(idAgendamam)); form.append('fase', fase); form.append('foto', archivo);
        const response = await apiClient.post('/api/fichas/fotos-edicion/agregar', form);
        return response.data.data || response.data;
    },
    reemplazarFotoEdicion: async (idAgendamam: number, nombre: string, archivo: File) => {
        const form = new FormData();
        form.append('idAgendamam', String(idAgendamam)); form.append('nombre', nombre); form.append('foto', archivo);
        const response = await apiClient.post('/api/fichas/fotos-edicion/reemplazar', form);
        return response.data.data || response.data;
    },
    quitarFotoEdicion: async (idAgendamam: number, nombre: string) => {
        const response = await apiClient.post('/api/fichas/fotos-edicion/quitar', { idAgendamam, nombre });
        return response.data.data || response.data;
    },
    moverFotoEdicion: async (idAgendamam: number, nombre: string, idAgendamamDestino: number) => {
        const response = await apiClient.post('/api/fichas/fotos-edicion/mover', { idAgendamam, nombre, idAgendamamDestino });
        return response.data.data || response.data;
    },
    getOpcionesEnvioFoma: async (idFicha: number, correlativo: string) => {
        const response = await apiClient.get('/api/fichas/foma-opciones-envio', { params: { idFicha, correlativo } });
        return ((response.data.data || response.data).opciones || []) as OpcionEnvioFoma[];
    },
    getHistorialEnvios: async (idFicha: number, correlativo: string) => {
        const response = await apiClient.get('/api/fichas/historial-envios', { params: { idFicha, correlativo } });
        return (response.data.data || response.data) as HistorialEnviosData;
    },
    getFomaDestinatarios: async (idFicha: number, correlativo: string) => {
        const response = await apiClient.get('/api/fichas/foma-destinatarios', { params: { idFicha, correlativo } });
        return (response.data.data || response.data) as { centro: string | null; ya_enviado: { veces: number; fecha: string | null } | null; para: string[]; cc: string[]; por_confirmar: string[] };
    },
    bulkParse: async (formData: FormData) => {
        const response = await apiClient.post('/api/fichas/bulk-parse', formData, {
            headers: {
                'Content-Type': 'multipart/form-data'
            }
        });
        return response.data;
    },
    bulkCommit: async (data: { items: Record<string, unknown>[], userId?: number }) => {
        const response = await apiClient.post('/api/fichas/bulk-commit', data);
        return response.data;
    },
    // Análisis fijos que se pre-agregan a toda ficha nueva (pH + Temperatura, DS 90 / Tabla 1 / Terreno)
    getDefaultAnalyses: async (): Promise<any[]> => {
        const response = await apiClient.get('/api/fichas/analisis-por-defecto');
        return response.data?.data || [];
    },
    downloadBulkTemplate: async () => {
        const response = await apiClient.get('/api/fichas/bulk-template', { responseType: 'blob' });
        // Trigger browser download
        const url = window.URL.createObjectURL(new Blob([response.data]));
        const link = document.createElement('a');
        link.href = url;
        const date = new Date().toISOString().slice(0, 10);
        link.setAttribute('download', `Formato_Carga_Masiva_ADL_${date}.xlsx`);
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.URL.revokeObjectURL(url);
    }
};
