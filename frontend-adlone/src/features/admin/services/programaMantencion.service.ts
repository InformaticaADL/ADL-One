import apiClient from '../../../config/axios.config';
import type { PdfGenerado } from './fichasEquipo.service';

// OI-FoGe-23 · Programa de Mantención y Calibración Externa de Equipos (Inventario > Plan y Revisión documental).

const BASE = '/api/programa-mantencion';

export interface FilaPrograma {
    id_equipo: number;
    codigo: string;
    equipo: string;
    actividad: string;
    frecuencia: string;
    cv: string;
    frecuencia_cv: string;
    meses: boolean[];
    sin_revisiones: boolean;
    sede: string | null;
    grupo: string;
}
export interface DatosPrograma {
    anio: number;
    filas: FilaPrograma[];
    resumen: { grupo: string; equipos: number; sin_revisiones: number }[];
}
export interface VersionPrograma {
    id_documento: number;
    anio: number;
    actualizacion: string | null;
    estado: string;
    nombre_usuario: string | null;
    fecha_creacion: string;
    equipos: number | null;
}

export const programaMantencionService = {
    datos: async (anio: number) => (await apiClient.get(`${BASE}/datos`, { params: { anio } })).data.data as DatosPrograma,
    pdf: async (anio: number, actualizacion: string): Promise<PdfGenerado> => {
        const r = await apiClient.get(`${BASE}/pdf`, { params: { anio, actualizacion }, responseType: 'blob' });
        return { url: URL.createObjectURL(r.data as Blob), nombre: `OI-FoGe-23 Programa ${anio}.pdf` };
    },
    guardar: async (anio: number, actualizacion: string) =>
        (await apiClient.post(`${BASE}/guardar`, { anio, actualizacion })).data.data as { id_documento: number },
    versiones: async (anio?: number) => (await apiClient.get(`${BASE}/versiones`, { params: anio ? { anio } : {} })).data.data as VersionPrograma[],
    versionPdfUrl: async (id: number) =>
        URL.createObjectURL((await apiClient.get(`${BASE}/versiones/${id}/pdf`, { responseType: 'blob' })).data as Blob),
};
