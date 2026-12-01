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
}

export const documentosProtegidosService = {
    listar: async () => (await apiClient.get(BASE)).data.data as DocumentoProtegido[],
    /** Abre el documento (queda registrado quién lo abrió). */
    abrir: async (id: string) => (await apiClient.get(`${BASE}/${encodeURIComponent(id)}`)).data.data as DocumentoProtegido,
    /** Una página como imagen lista para pintar en un lienzo; no se crea ningún enlace que se pueda abrir o guardar. */
    pagina: async (id: string, n: number, señal?: AbortSignal): Promise<ImageBitmap> => {
        const r = await apiClient.get(`${BASE}/${encodeURIComponent(id)}/paginas/${n}`, { responseType: 'blob', signal: señal });
        return createImageBitmap(r.data as Blob);
    },
};
