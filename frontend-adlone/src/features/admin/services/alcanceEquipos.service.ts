import apiClient from '../../../config/axios.config';

// Alcance de equipos por usuario: qué equipos ve (por sede, por responsable o los suyos). Sin filas, ve todos.

export type TipoAlcance = 'SEDE' | 'RESPONSABLE' | 'MUESTREADOR';
export interface FilaAlcance { tipo: TipoAlcance; valor: string; nombre?: string | null }
export interface AlcanceUsuario {
    usuario: { id: number; nombre_usuario: string; nombre: string };
    filas: FilaAlcance[];
    opciones: {
        sedes: { sede: string; equipos: number }[];
        muestreadores: { id: number; nombre: string; sede: string | null; habilitado: string | null }[];
    };
}

export const alcanceEquiposService = {
    obtener: async (idUsuario: number) =>
        (await apiClient.get(`/api/rbac/users/${idUsuario}/alcance-equipos`)).data.data as AlcanceUsuario,
    guardar: async (idUsuario: number, filas: { tipo: TipoAlcance; valor: string }[]) =>
        (await apiClient.put(`/api/rbac/users/${idUsuario}/alcance-equipos`, { filas })).data.data as { filas: FilaAlcance[] },
};
