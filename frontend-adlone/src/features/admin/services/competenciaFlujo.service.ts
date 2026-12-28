import apiClient from '../../../config/axios.config';
import type { EsquemaFormulario } from './contrataciones.service';

// Flujo de documentos por competencia (formularios OI-FoGe-Rhu-XX): primer año
// (capacitación) y monitoreo anual. Todas las respuestas del backend vienen como
// { success, data, message }; acá se devuelve ya el `data`.

export type PasoClave = 'RHU09' | 'RHU11' | 'RHU05' | 'RHU06P' | 'RHU20' | 'RHU06S' | 'RHU35' | 'RHU04' | 'MON35' | 'MON39';
export type ResultadoMonitoreo = 'APROBADO' | 'REPROBADO';
export type OrigenDocumento = 'MANUAL' | 'CONTRATACION' | 'ESCANEO' | 'FORMULARIO';
export type EstadoCiclo = 'EN_CAPACITACION' | 'AUTORIZADA' | 'REPROBADA' | 'CANCELADA';
export type EstadoMonitoreo = 'AL_DIA' | 'POR_VENCER' | 'VENCIDO';

export interface PasoFlujo {
    paso: PasoClave;
    codigo: string;
    nombre: string;
    persona: boolean;
}

export interface DocumentoFlujo {
    id_documento: number;
    id_muestreador: number;
    id_competencia: number | null;
    id_ciclo: number | null;
    paso: PasoClave;
    codigo_formulario: string;
    nombre_documento: string;
    fecha_documento: string;
    resultado: ResultadoMonitoreo | null;
    origen: OrigenDocumento;
    tipo_mime: string | null;
    id_contratacion: number | null;
    fecha_subida: string;
    subido_por: string | null;
}

export interface PasoCiclo extends PasoFlujo {
    documentos: DocumentoFlujo[];
    cumplido: boolean;
    fecha: string | null;
}

export interface MonitoreoCiclo {
    numero: number;
    rhu35: DocumentoFlujo[];
    rhu39: DocumentoFlujo | null;
    resultado: ResultadoMonitoreo | null;
    fecha: string | null;
    falta_rhu35: boolean;
}

export interface CicloFlujo {
    id_ciclo: number;
    numero: number;
    estado: EstadoCiclo;
    fecha_inicio: string | null;
    fecha_autorizacion: string | null;
    fecha_cierre: string | null;
    motivo_cierre: string | null;
    pasos: PasoCiclo[];
    faltan: PasoClave[];
    completo: boolean;
    advertencias: string[];
    monitoreos: MonitoreoCiclo[];
    vence_monitoreo: string | null;
    estado_monitoreo: EstadoMonitoreo | null;
}

export interface CompetenciaFlujo {
    id_competencia: number;
    nombre_competencia: string;
    activo: 'S' | 'N';
    habilitada: boolean;
    asignada: boolean;
    observacion: string | null;
    sin_flujo: boolean;
    estado: EstadoCiclo | null;
    ciclo_actual: CicloFlujo | null;
    ciclos_anteriores: CicloFlujo[];
}

export interface Flujo {
    muestreador: { id_muestreador: number; nombre: string };
    migracion_pendiente: boolean;
    pasos_inicial: PasoFlujo[];
    pasos_monitoreo: PasoFlujo[];
    documentos_persona: DocumentoFlujo[];
    competencias: CompetenciaFlujo[];
}

export interface CambioCompetencia {
    id_competencia: number;
    accion: 'AUTORIZADA' | 'REINICIADA';
}

export type FlujoConCambios = Flujo & { cambios?: CambioCompetencia[] };

export interface DatosAdjuntarDocumento {
    archivo: File;
    paso: PasoClave;
    id_competencia?: number;
    fecha_documento: string;
    resultado?: ResultadoMonitoreo | null;
    nombre_documento?: string;
}

// --- Contrataciones ---
export interface CandidatoContratacion {
    clave: string;
    tipo: 'DOCUMENTO' | 'FORMULARIO';
    id: number;
    codigo: string;
    paso_contratacion: string;
    instancia: string | number | null;
    fecha: string | null;
    // 'CARGA': `fecha` es solo cuándo se subió el archivo, no cuándo se hizo el formulario.
    fecha_origen: 'FORMULARIO' | 'COMPLETADO' | 'CARGA' | null;
    nombre: string;
    id_contratacion: number;
    proceso: string;
    destinos: PasoClave[];
    destino_sugerido: PasoClave;
    persona: boolean;
    ya_vinculado: boolean;
    competencias_vinculadas: number[];
}

export interface ItemVincular {
    clave: string;
    destino: PasoClave;
    competencias?: number[];
    fecha_documento?: string;
    resultado?: ResultadoMonitoreo | null;
}

// --- Escaneo ---
export type EstadoEscaneo = 'LEYENDO' | 'REVISION' | 'GUARDANDO' | 'LISTO' | 'ERROR';

export interface BloqueEscaneo {
    bloque: number;
    tipo: 'CAPACITACION' | 'MONITOREO';
    hojas: number[];
    // Competencias reconocidas en sus hojas (por el código del procedimiento, p. ej. OI-PoMa-08).
    competencias_sugeridas: number[];
    detectado: string | null;
}

export interface PropuestaEscaneo {
    // bloque: null en los de la persona (Rhu-09/11/05); fecha_sugerida: leída de la hoja (se revisa).
    grupos: { codigo: string; paso: PasoClave; hojas: number[]; bloque: number | null; fecha_sugerida: string | null }[];
    bloques: BloqueEscaneo[];
    sinAsignar: { hoja: number; motivo: string }[];
    hojas: { hoja: number; miniatura: string; codigoLeido: string | null }[];
}

export interface EstadoLoteEscaneo {
    estado: EstadoEscaneo;
    total: number;
    leidas: number;
    mensaje: string | null;
    guardados: number;
    id_competencia: number | null;
    propuesta: PropuestaEscaneo | null;
}

export interface CargaEnCurso {
    token: string;
    id_muestreador: number;
    nombre_muestreador: string;
    estado: EstadoEscaneo;
    total: number;
    leidas: number;
    mensaje: string | null;
    creada: string;
}

export interface GrupoConfirmar {
    hojas: number[];
    paso: PasoClave;
    fecha_documento: string;
    resultado?: ResultadoMonitoreo | null;
    // Competencias a las que va (no en los de la persona).
    competencias?: number[];
}

// --- Vencimientos ---
export interface VencimientoCompetencia {
    id_muestreador: number;
    nombre_muestreador: string;
    id_competencia: number;
    nombre_competencia: string;
    vence: string;
    estado: 'VENCIDO' | 'POR_VENCER';
}

export interface VencimientosResultado {
    migracion_pendiente: boolean;
    lista: VencimientoCompetencia[];
}

const base = (id: number) => `/api/admin/muestreadores/${id}/competencias`;

// Los endpoints de archivo responden un blob: si fallan, el mensaje llega dentro del blob.
export const mensajeDeError = async (err: unknown, porDefecto: string): Promise<string> => {
    const data = (err as { response?: { data?: unknown } })?.response?.data;
    if (data instanceof Blob) {
        try {
            const json = JSON.parse(await data.text());
            if (json?.message) return String(json.message);
        } catch { /* sin detalle */ }
        return porDefecto;
    }
    const mensaje = (data as { message?: string } | undefined)?.message;
    return mensaje || porDefecto;
};

export const competenciaFlujoService = {
    obtener: async (idMuestreador: number) =>
        (await apiClient.get(`${base(idMuestreador)}/flujo`)).data.data as Flujo,

    // Formularios del flujo que se pueden rellenar en pantalla (esquema por código, ej. «Rhu-09»).
    formatos: async () =>
        (await apiClient.get('/api/admin/competencias/flujo/formatos')).data.data as Record<string, EsquemaFormulario>,

    // Vista previa del formulario con lo que lleva rellenado (no guarda nada): URL de un blob PDF.
    vistaPreviaUrl: async (codigo: string, datos: Record<string, unknown>, fecha_documento: string) =>
        URL.createObjectURL((await apiClient.post(`/api/admin/competencias/flujo/vista-previa/${encodeURIComponent(codigo)}`, { datos, fecha_documento }, { responseType: 'blob' })).data as Blob),

    // Rellena un paso en pantalla: el servidor genera el PDF del formulario y lo guarda como documento del paso.
    rellenarFormulario: async (idMuestreador: number, d: { paso: PasoClave; id_competencia?: number; fecha_documento: string; resultado?: ResultadoMonitoreo; datos: Record<string, unknown> }) =>
        (await apiClient.post(`${base(idMuestreador)}/flujo/formulario`, d)).data.data as FlujoConCambios,

    iniciarCiclo: async (idMuestreador: number, idCompetencia: number) =>
        (await apiClient.post(`${base(idMuestreador)}/${idCompetencia}/ciclo`)).data.data as Flujo,

    // Cancela la capacitación en curso; la observación es obligatoria y queda en el historial de ciclos.
    cancelarCiclo: async (idMuestreador: number, idCompetencia: number, observacion: string) =>
        (await apiClient.post(`${base(idMuestreador)}/${idCompetencia}/ciclo/cancelar`, { observacion })).data.data as Flujo,

    adjuntarDocumento: async (idMuestreador: number, d: DatosAdjuntarDocumento, onProgreso?: (porcentaje: number) => void) => {
        const form = new FormData();
        form.append('archivo', d.archivo);
        form.append('paso', d.paso);
        if (d.id_competencia) form.append('id_competencia', String(d.id_competencia));
        form.append('fecha_documento', d.fecha_documento);
        if (d.resultado) form.append('resultado', d.resultado);
        if (d.nombre_documento?.trim()) form.append('nombre_documento', d.nombre_documento.trim());
        const response = await apiClient.post(`${base(idMuestreador)}/flujo/documentos`, form, {
            headers: { 'Content-Type': 'multipart/form-data' },
            timeout: 0,
            onUploadProgress: (e) => { if (onProgreso && e.total) onProgreso(Math.round((e.loaded / e.total) * 100)); },
        });
        return response.data.data as FlujoConCambios;
    },

    // Corrige nombre, fecha y (Rhu-39) resultado de un documento del flujo, sin volver a subirlo.
    editarDocumento: async (idDoc: number, d: { nombre_documento: string; fecha_documento: string; resultado?: ResultadoMonitoreo }) =>
        (await apiClient.put(`/api/admin/competencias/flujo/documentos/${idDoc}`, d)).data.data as FlujoConCambios,

    eliminarDocumento: async (idDoc: number) =>
        (await apiClient.delete(`/api/admin/competencias/flujo/documentos/${idDoc}`)).data.data as Flujo,

    // Privado: se pide con el token y se muestra desde un object URL.
    obtenerArchivo: async (idDoc: number, descargar = false) =>
        (await apiClient.get(`/api/admin/competencias/flujo/documentos/${idDoc}/archivo`, {
            params: descargar ? { descargar: 1 } : undefined,
            responseType: 'blob',
            timeout: 0,
        })).data as Blob,

    // --- Contrataciones ---
    listarContrataciones: async (idMuestreador: number) =>
        (await apiClient.get(`${base(idMuestreador)}/contrataciones`)).data.data as CandidatoContratacion[],

    vincularContrataciones: async (idMuestreador: number, items: ItemVincular[]) =>
        (await apiClient.post(`${base(idMuestreador)}/contrataciones`, { items })).data.data as FlujoConCambios & { agregados: number },

    // --- Escaneo ---
    iniciarEscaneo: async (idMuestreador: number, archivos: File[], idCompetencia: number | null, onProgreso?: (porcentaje: number) => void) => {
        const form = new FormData();
        archivos.forEach((f) => form.append('archivos', f));
        if (idCompetencia) form.append('id_competencia', String(idCompetencia));
        const response = await apiClient.post(`${base(idMuestreador)}/escaneo`, form, {
            headers: { 'Content-Type': 'multipart/form-data' },
            timeout: 0,
            onUploadProgress: (e) => { if (onProgreso && e.total) onProgreso(Math.round((e.loaded / e.total) * 100)); },
        });
        return response.data.data as { token: string };
    },

    estadoEscaneo: async (idMuestreador: number, token: string) =>
        (await apiClient.get(`${base(idMuestreador)}/escaneo/${token}`)).data.data as EstadoLoteEscaneo,

    hojaEscaneo: async (idMuestreador: number, token: string, hoja: number) =>
        (await apiClient.get(`${base(idMuestreador)}/escaneo/${token}/hoja/${hoja}`, { responseType: 'blob' })).data as Blob,

    // Cargas abiertas del usuario (de cualquier muestreador): para seguirlas con la ventana cerrada.
    listarEscaneos: async () =>
        (await apiClient.get('/api/admin/competencias/escaneos')).data.data as CargaEnCurso[],

    descartarEscaneo: async (idMuestreador: number, token: string) => {
        await apiClient.delete(`${base(idMuestreador)}/escaneo/${token}`);
    },

    confirmarEscaneo: async (idMuestreador: number, token: string, grupos: GrupoConfirmar[], idCompetencia?: number | null) =>
        (await apiClient.post(`${base(idMuestreador)}/escaneo/${token}/confirmar`, {
            ...(idCompetencia ? { id_competencia: idCompetencia } : {}),
            grupos,
        }, { timeout: 0 })).data.data as FlujoConCambios & { guardados: number },

    // --- Expediente ---
    descargarExpediente: async (idMuestreador: number, idCompetencia: number) => {
        const response = await apiClient.get(`${base(idMuestreador)}/${idCompetencia}/expediente`, { responseType: 'blob', timeout: 0 });
        const disposicion: string = response.headers['content-disposition'] || '';
        const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(disposicion);
        const simple = /filename="?([^";]+)"?/i.exec(disposicion);
        let nombre = 'expediente.pdf';
        try { nombre = utf8 ? decodeURIComponent(utf8[1]) : simple ? simple[1] : nombre; } catch { /* nombre por defecto */ }
        const omitidosRaw: string = response.headers['x-omitidos'] || '';
        let omitidos: string[] = [];
        if (omitidosRaw) {
            try { omitidos = decodeURIComponent(omitidosRaw).split(/\s*[|;]\s*|\n/).map((s) => s.trim()).filter(Boolean); } catch { omitidos = [omitidosRaw]; }
        }
        return { blob: response.data as Blob, nombre, omitidos };
    },

    vencimientos: async () =>
        (await apiClient.get('/api/admin/competencias/vencimientos')).data.data as VencimientosResultado,
};

// --- Utilidades compartidas por los componentes del flujo ---

export const formatFechaISO = (iso: string | null | undefined): string => {
    if (!iso) return '';
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
};

export const hoyISO = (): string => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const codigoFormulario = (codigo: string): string => (codigo.startsWith('OI-') ? codigo : `OI-FoGe-${codigo}`);

// Texto del aviso tras un cambio automático (autorización o reinicio).
export const mensajesDeCambios = (cambios: CambioCompetencia[] | undefined, flujo: Flujo): { type: 'success' | 'warning'; message: string }[] =>
    (cambios ?? []).map((c) => {
        const nombre = flujo.competencias.find((x) => x.id_competencia === c.id_competencia)?.nombre_competencia ?? 'La competencia';
        return c.accion === 'AUTORIZADA'
            ? { type: 'success' as const, message: `«${nombre}» quedó autorizada y habilitada` }
            : { type: 'warning' as const, message: `«${nombre}» reprobó el monitoreo: se reinició el proceso desde el Rhu-09` };
    });

const EXT_POR_MIME: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png' };
// Nombre ficticio con extensión: el visor decide PDF/imagen por la extensión.
export const rutaParaVisor = (d: Pick<DocumentoFlujo, 'tipo_mime' | 'nombre_documento'>): string => {
    const ext = EXT_POR_MIME[(d.tipo_mime || '').toLowerCase()];
    return `archivo.${ext ?? 'pdf'}`;
};
