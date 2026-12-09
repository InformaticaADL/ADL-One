import apiClient from '../../../config/axios.config';

// Fichas Gestión de Calidad: formularios OI-FoGe-Rhu tal como los entregó Gestión de Calidad (solo ver).
export interface FichaGestionCalidad {
    id: string;
    codigo: string;
    /** Tema al que pertenece (Contratación e ingreso, Capacitación, Seguridad…); la lista llega ordenada por grupo. */
    grupo: string;
    nombre: string;
    version: string | null;
    archivo: string;
    formato: string;
    tamano: number;
    tiene_vista: boolean;
}

/** Un formulario cuyo contenido incluye lo buscado: cuántas veces y un extracto de la primera. */
export interface CoincidenciaFicha {
    id: string;
    veces: number;
    extracto: string;
}

const BASE = '/api/fichas-gestion-calidad';

export const fichasGestionCalidadService = {
    listar: async () => (await apiClient.get(BASE)).data.data as FichaGestionCalidad[],
    /** Vista en PDF del formulario (para mostrarla en el visor). */
    vista: async (id: string) => (await apiClient.get(`${BASE}/${encodeURIComponent(id)}/vista`, { responseType: 'blob' })).data as Blob,
    /** Busca dentro del contenido de todos los formularios (mínimo 3 letras; sin distinguir mayúsculas ni tildes). */
    buscar: async (q: string, signal?: AbortSignal) =>
        (await apiClient.get(`${BASE}/buscar`, { params: { q }, signal })).data.data as CoincidenciaFicha[],
};
