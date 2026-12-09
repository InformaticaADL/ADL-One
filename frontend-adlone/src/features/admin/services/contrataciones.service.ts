import apiClient from '../../../config/axios.config';

// Gestión de Calidad › Contrataciones: procesos de contratación paso a paso (ruta de ingreso y capacitación).

// CAPACITADO era el final de la ruta de 7 pasos; con 11 pasos el proceso termina en monitoreo (EN_MONITOREO).
export type EstadoContratacion = 'EN_CURSO' | 'PAUSADO' | 'EN_MONITOREO' | 'NO_CONTINUA' | 'CAPACITADO' | 'ANULADO';

export interface FormularioContratacion {
    id_formulario: number;
    paso: number;
    codigo: string;
    instancia: number;
    datos: Record<string, unknown>;
    estado: 'BORRADOR' | 'COMPLETO';
    fecha_completado: string | null;
    fecha_modificacion: string | null;
}

export interface Contratacion {
    id_contratacion: number;
    id_area: string;
    cargo: string;
    nombre: string;
    rut: string | null;
    correo: string | null;
    paso_actual: number;
    ronda: number;
    /** Año de monitoreo en que va (paso 11). */
    ciclo: number;
    estado: EstadoContratacion;
    fecha_creacion: string;
}

export interface ContratacionDetalle extends Contratacion {
    formularios: FormularioContratacion[];
    /** Formularios del paso en que va el proceso. */
    pendientes: string[];
}

/** Cómo se muestra cada estado. */
export const ESTADO_CONTRATACION: Record<EstadoContratacion, { texto: string; variante: 'success' | 'warning' | 'destructive' | 'outline' | 'secondary' }> = {
    EN_CURSO: { texto: 'En curso', variante: 'outline' },
    PAUSADO: { texto: 'Pausado', variante: 'warning' },
    EN_MONITOREO: { texto: 'Competente · en monitoreo', variante: 'success' },
    NO_CONTINUA: { texto: 'No continúa', variante: 'destructive' },
    CAPACITADO: { texto: 'Capacitado', variante: 'success' },
    ANULADO: { texto: 'Anulado', variante: 'secondary' },
};

/** Documento firmado de un formulario, guardado en la carpeta del proceso. */
export interface DocumentoContratacion {
    id_documento: number;
    paso: number;
    codigo: string;
    instancia: number;
    version: number;
    /** Nombre del archivo en la carpeta (ej. Rhu-05_v2.pdf). */
    archivo: string;
    nombre_original: string | null;
    tipo_mime: string;
    tamano: number;
    fecha_subida: string;
    subido_por: string | null;
}

/** Una ficha registrada de un formulario Rhu, en cualquier proceso (para «Fichas registradas» en Fichas). */
export interface RegistroFormulario {
    id_contratacion: number;
    nombre: string;
    cargo: string;
    paso: number;
    instancia: number;
    estado: 'BORRADOR' | 'COMPLETO';
    fecha_completado: string | null;
    fecha_modificacion: string | null;
    /** Último documento subido de esta ficha, si hay. */
    documento: number | null;
    /** Se llena en ADL One: su PDF se puede generar con lo guardado. */
    digital: boolean;
}

const BASE = '/api/contrataciones';

export const contratacionesService = {
    listar: async (area: string) => (await apiClient.get(BASE, { params: { area } })).data.data as Contratacion[],
    crear: async (cuerpo: { id_area: string; nombre: string; rut?: string; correo?: string }) =>
        (await apiClient.post(BASE, cuerpo)).data.data as ContratacionDetalle,
    obtener: async (id: number) => (await apiClient.get(`${BASE}/${id}`)).data.data as ContratacionDetalle,
    /** Elimina el proceso por completo (formularios, documentos y su registro); no se puede deshacer. */
    eliminar: async (id: number) => { await apiClient.delete(`${BASE}/${id}`); },
    guardar: async (id: number, codigo: string, datos: Record<string, unknown>) =>
        (await apiClient.put(`${BASE}/${id}/formularios/${codigo}`, datos)).data.data as ContratacionDetalle,
    completar: async (id: number, codigo: string, datos: Record<string, unknown>) =>
        (await apiClient.post(`${BASE}/${id}/formularios/${codigo}/completar`, datos)).data.data as ContratacionDetalle,
    /** PDF del formulario con lo que se está llenando (no guarda nada). */
    vistaPreviaUrl: async (codigo: string, datos: Record<string, unknown>) =>
        URL.createObjectURL((await apiClient.post(`${BASE}/vista-previa/${codigo}`, datos, { responseType: 'blob' })).data as Blob),
    /** PDF del formulario con lo guardado. */
    pdfUrl: async (id: number, codigo: string, paso?: number) =>
        URL.createObjectURL((await apiClient.get(`${BASE}/${id}/formularios/${codigo}/pdf`, { params: { paso }, responseType: 'blob' })).data as Blob),

    /** Documentos firmados del proceso. */
    documentos: async (id: number) => (await apiClient.get(`${BASE}/${id}/documentos`)).data.data as DocumentoContratacion[],
    /** Sube el documento firmado de un formulario (PDF, JPG o PNG) al paso indicado. Devuelve los documentos del proceso. */
    subirDocumento: async (id: number, paso: number, codigo: string, archivo: File) => {
        const fd = new FormData();
        fd.append('paso', String(paso));
        fd.append('codigo', codigo);
        fd.append('archivo', archivo);
        return (await apiClient.post(`${BASE}/${id}/documentos`, fd, { timeout: 0 })).data.data as DocumentoContratacion[];
    },
    documentoUrl: async (id: number, idDocumento: number) =>
        URL.createObjectURL((await apiClient.get(`${BASE}/${id}/documentos/${idDocumento}`, { responseType: 'blob' })).data as Blob),
    /** Expediente completo del proceso en un ZIP (lo descarga el navegador). */
    descargarExpediente: async (id: number, nombre: string) => {
        const r = await apiClient.get(`${BASE}/${id}/expediente`, { responseType: 'blob', timeout: 0 });
        const url = URL.createObjectURL(r.data as Blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${nombre}.zip`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
    /** Fichas registradas de un formulario Rhu en todos los procesos. */
    registros: async (codigo: string) => (await apiClient.get(`${BASE}/formularios/${codigo}/registros`)).data.data as RegistroFormulario[],
};
