import apiClient from '../../../config/axios.config';

// Documentos protegidos de G. Calidad → Calidad: solo se ven. El servidor entrega una imagen por página (nunca el PDF)
// y el visor la pinta sobre un lienzo con marca de agua.

const BASE = '/api/calidad/documentos-protegidos';

export interface DocumentoProtegido {
    id: string;
    titulo: string;
    paginas: number;
    /** Tamaño de cada página en píxeles (para reservar su espacio antes de cargarla). */
    ancho: number;
    alto: number;
    publicado: string | null;
    publicado_por?: string | null;
}

export interface ListaDocumentos {
    documentos: DocumentoProtegido[];
    /** Informática o administrador: puede agregar y quitar documentos. */
    puede_publicar: boolean;
}

/** Formatos que se pueden subir. ODT/DOCX solo si el servidor tiene LibreOffice; si no, avisa que se suba en PDF. */
export const FORMATOS_DOCUMENTO = '.pdf,.odt,.docx,.doc';

export const documentosProtegidosService = {
    listar: async () => (await apiClient.get(BASE)).data.data as ListaDocumentos,
    /** Publica un documento: el servidor lo convierte en imágenes de página y no guarda el original. */
    publicar: async (titulo: string, archivo: File, alAvanzar?: (porcentaje: number) => void) => {
        const f = new FormData();
        f.append('titulo', titulo);
        f.append('archivo', archivo);
        return (await apiClient.post(BASE, f, {
            headers: { 'Content-Type': 'multipart/form-data' },
            timeout: 5 * 60 * 1000,
            onUploadProgress: (e) => { if (alAvanzar && e.total) alAvanzar(Math.round((e.loaded / e.total) * 100)); },
        })).data.data as DocumentoProtegido;
    },
    eliminar: async (id: string) => (await apiClient.delete(`${BASE}/${encodeURIComponent(id)}`)).data.data as { id: string },
    /** Abre el documento (queda registrado quién lo abrió). */
    abrir: async (id: string) => (await apiClient.get(`${BASE}/${encodeURIComponent(id)}`)).data.data as DocumentoProtegido,
    /** Una página como imagen lista para pintar en un lienzo; no se crea ningún enlace que se pueda abrir o guardar. */
    pagina: async (id: string, n: number, señal?: AbortSignal): Promise<ImageBitmap> => {
        const r = await apiClient.get(`${BASE}/${encodeURIComponent(id)}/paginas/${n}`, { responseType: 'blob', signal: señal });
        return createImageBitmap(r.data as Blob);
    },
};
