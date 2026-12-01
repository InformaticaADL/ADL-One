import apiClient from '../../../config/axios.config';
import type { FormatoExportar } from '../components/ExportarDialog';

export interface FilaCalendario {
    fecha: string;
    tipo: string;
    centro: string;
    empresa: string;
    punto: string;
    servicio: string;
    muestreador: string;
    estado: string;
    programa: string;
}

const archivo = async (ruta: string, cuerpo: object): Promise<Blob> =>
    (await apiClient.post(`/api/exportaciones/${ruta}`, cuerpo, { responseType: 'blob' })).data;

export const exportacionesService = {
    /** PDF: las fichas completas. Excel: el listado. */
    fichas: (ids: number[], formato: FormatoExportar) => archivo('fichas', { ids, formato }),
    calendario: (titulo: string, filas: FilaCalendario[], formato: FormatoExportar) => archivo('calendario', { titulo, filas, formato }),
};
