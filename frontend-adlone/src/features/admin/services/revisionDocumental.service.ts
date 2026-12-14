import apiClient from '../../../config/axios.config';

export interface RevisionDocumental {
    anio: number;
    fecha_inicio: string;
    fecha_fin: string | null;
    motivo?: string | null;
    vigente: boolean;
}

export interface DocumentoControlado {
    codigo: string;
    nombre: string;
    version: string;
    fecha_vigencia: string;
    /** Revisión propia del documento (modificación a mitad de año); null = rige la anual. */
    fecha_revision: string | null;
    motivo?: string | null;
    /** Lo que sale hoy en el encabezado del PDF. */
    encabezado: { version: string | null; vigencia: string | null; revision: string | null };
    /** Versiones del formato: la vigente primero y luego las obsoletas (de la más nueva a la más vieja). */
    versiones?: VersionDocumento[];
    /** Grupo en que se muestra (Equipos, Auditorías…). */
    grupo?: string;
}

export interface VersionDocumento {
    id_version: number;
    codigo: string;
    version: string;
    fecha_vigencia: string;
    estado: 'VIGENTE' | 'OBSOLETO';
    nombre_archivo: string | null;
    tipo_archivo: string | null;
    con_archivo: boolean;
    /** Si se revisó que el documento trae el código del formato. */
    codigo_verificado: boolean;
    fecha_subida: string;
    subido_por: string | null;
    observacion_obsoleto: string | null;
    fecha_obsoleto: string | null;
    obsoleto_por: string | null;
}

export interface RevisionesDocumentales {
    /** false mientras falte ejecutar la migración: se ven las fechas pero no se pueden cambiar. */
    editable: boolean;
    revisiones: RevisionDocumental[];
    documentos_editables: boolean;
    /** false mientras falte la migración add_documento_control_version.sql: no se pueden dejar formatos obsoletos. */
    versiones_editables?: boolean;
    documentos: DocumentoControlado[];
    /** Fichas de Contrataciones (OI-FoGe-Rhu): su encabezado viene impreso en el PDF. */
    fichas?: FichaContratacion[];
}

export interface FichaContratacion {
    codigo: string; // OI-FoGe-Rhu-16
    nombre: string;
    grupo: string;
    version: string | null;
    fecha_vigencia: string | null;
    fecha_revision: string | null;
    con_vista: boolean;
    /** Contrataciones la llena en ADL One encima de este PDF. */
    llena_en_adlone: boolean;
    versiones: VersionDocumento[];
}

const BASE = '/api/revision-documental';

export const revisionDocumentalService = {
    listar: async () => (await apiClient.get(BASE)).data.data as RevisionesDocumentales,
    guardar: async (anio: number, cuerpo: { fecha_inicio: string; motivo?: string }) =>
        (await apiClient.put(`${BASE}/${anio}`, cuerpo)).data.data as RevisionesDocumentales,
    guardarDocumento: async (codigo: string, cuerpo: { nombre?: string; version: string; fecha_vigencia: string; fecha_revision?: string | null; motivo?: string }) =>
        (await apiClient.put(`${BASE}/documentos/${encodeURIComponent(codigo)}`, cuerpo)).data.data as RevisionesDocumentales,
    /** PDF del formulario en blanco con el encabezado que se está editando (no guarda nada). */
    vistaPreviaUrl: async (codigo: string, cuerpo: { nombre?: string; version?: string; fecha_vigencia?: string; fecha_revision?: string | null }) =>
        URL.createObjectURL((await apiClient.post(`${BASE}/documentos/${encodeURIComponent(codigo)}/vista-previa`, cuerpo, { responseType: 'blob' })).data as Blob),
    /**
     * Deja obsoleto el formato vigente y deja `archivo` como el nuevo, si trae el mismo código en su encabezado (el servidor
     * lo revisa). `verificado: false` si no se pudo revisar (lectura de escaneos apagada en el servidor).
     */
    reemplazar: async (codigo: string, archivo: File, datos: { observacion: string; version: string; fecha_vigencia: string }) => {
        const fd = new FormData();
        fd.append('observacion', datos.observacion);
        fd.append('version', datos.version);
        fd.append('fecha_vigencia', datos.fecha_vigencia);
        fd.append('archivo', archivo);
        return (await apiClient.post(`${BASE}/documentos/${encodeURIComponent(codigo)}/reemplazar`, fd, { timeout: 0 })).data.data as RevisionesDocumentales & {
            verificado: boolean; version: string; fecha_vigencia: string; aviso: string | null;
        };
    },
    /** Formato en blanco de un formulario de Calidad, con su encabezado vigente (blob PDF). */
    formato: async (codigo: string) =>
        (await apiClient.get(`${BASE}/formato/${encodeURIComponent(codigo)}`, { responseType: 'blob' })).data as Blob,
    /** PDF vigente de una ficha de Contrataciones (blob). */
    ficha: async (codigo: string) =>
        (await apiClient.get(`${BASE}/fichas/${encodeURIComponent(codigo)}/vista`, { responseType: 'blob' })).data as Blob,
    /** Archivo de una versión del formato (blob). */
    archivoVersion: async (idVersion: number) =>
        (await apiClient.get(`${BASE}/versiones/${idVersion}/archivo`, { responseType: 'blob' })).data as Blob,
    eliminar: async (anio: number) => (await apiClient.delete(`${BASE}/${anio}`)).data.data as RevisionesDocumentales,
};
