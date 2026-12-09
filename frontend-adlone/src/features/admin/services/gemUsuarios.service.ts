import apiClient from '../../../config/axios.config';
import type { User, CreateUserData, UpdateUserData } from './rbac.service';

export interface AsignacionGem {
    cuenta: boolean;
    nombre?: string;
    jefatura: boolean;
    acceso_total: boolean;
    puede_asignarse: boolean;
    ids_cliente: number[];
    clientes: { id: number; nombre: string; empresas: number }[];
}

class GemUsuariosService {
    async getUsuarios(): Promise<User[]> {
        const response = await apiClient.get('/api/admin/gem-usuarios');
        return response.data.data;
    }

    async createUsuario(userData: CreateUserData): Promise<User> {
        const response = await apiClient.post('/api/admin/gem-usuarios', userData);
        return response.data.data;
    }

    async updateUsuario(userId: number, userData: UpdateUserData): Promise<void> {
        await apiClient.put(`/api/admin/gem-usuarios/${userId}`, userData);
    }

    async updatePassword(userId: number, newPassword: string): Promise<void> {
        await apiClient.put(`/api/admin/gem-usuarios/${userId}/password`, { new_password: newPassword });
    }

    /** Clientes que ve la persona. La lista vive en ADL WEB GO: aquí se lee y se cambia por su API. */
    async getEmpresas(userId: number): Promise<AsignacionGem> {
        const response = await apiClient.get(`/api/admin/gem-usuarios/${userId}/empresas`);
        return response.data.data;
    }

    async setEmpresas(userId: number, idsCliente: number[]): Promise<void> {
        await apiClient.put(`/api/admin/gem-usuarios/${userId}/empresas`, { ids_cliente: idsCliente });
    }

    async toggleStatus(userId: number, habilitado: boolean): Promise<void> {
        await apiClient.put(`/api/admin/gem-usuarios/${userId}/status`, { habilitado });
    }

}

export const gemUsuariosService = new GemUsuariosService();
