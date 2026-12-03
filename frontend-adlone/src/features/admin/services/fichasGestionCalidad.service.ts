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

const BASE = '/api/fichas-gestion-calidad';

export const fichasGestionCalidadService = {
    listar: async () => (await apiClient.get(BASE)).data.data as FichaGestionCalidad[],
    /** Vista en PDF del formulario (para mostrarla en el visor). */
    vista: async (id: string) => (await apiClient.get(`${BASE}/${encodeURIComponent(id)}/vista`, { responseType: 'blob' })).data as Blob,
};
