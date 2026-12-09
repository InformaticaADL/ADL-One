import apiClient from '../../../config/axios.config';

export interface CentroBusqueda {
    id_centro: number;
    nombre_centro: string;
    codigo_centro: string | null;
    id_empresa: number;
    nombre_empresa: string;
    confirmados: number;
    por_confirmar: number;
}
export type EstadoContacto = 'confirmado' | 'por_confirmar' | 'inactivo';
export interface ContactoCentro {
    id_contacto_centro: number;
    id_centro: number;
    email: string;
    nombre: string | null;
    estado: EstadoContacto;
    origen: 'excel' | 'app' | 'adl_one';
    creado_en: string;
}
export interface ContactoPorConfirmar extends ContactoCentro {
    nombre_centro: string;
    nombre_empresa: string;
    agregado_por: string | null;
}
export interface CopiaFoma { id_copia: number; email: string; nombre: string | null; activo: boolean }

const base = '/api/admin';

export const contactosCentroService = {
    async buscarCentros(q: string): Promise<CentroBusqueda[]> {
        return (await apiClient.get(`${base}/contactos-centro/buscar`, { params: { q } })).data.data;
    },
    async porConfirmar(): Promise<ContactoPorConfirmar[]> {
        return (await apiClient.get(`${base}/contactos-centro/por-confirmar`)).data.data;
    },
    async listar(idCentro: number): Promise<ContactoCentro[]> {
        return (await apiClient.get(`${base}/contactos-centro/centro/${idCentro}`)).data.data;
    },
    async agregar(idCentro: number, email: string, nombre?: string): Promise<void> {
        await apiClient.post(`${base}/contactos-centro/centro/${idCentro}`, { email, nombre });
    },
    async cambiarEstado(id: number, estado: EstadoContacto): Promise<void> {
        await apiClient.put(`${base}/contactos-centro/${id}/estado`, { estado });
    },
    async listarCopia(): Promise<CopiaFoma[]> {
        return (await apiClient.get(`${base}/foma-copia`)).data.data;
    },
    async agregarCopia(email: string, nombre?: string): Promise<void> {
        await apiClient.post(`${base}/foma-copia`, { email, nombre });
    },
    async cambiarCopia(id: number, activo: boolean): Promise<void> {
        await apiClient.put(`${base}/foma-copia/${id}`, { activo });
    },
    async quitarCopia(id: number): Promise<void> {
        await apiClient.delete(`${base}/foma-copia/${id}`);
    },
};
