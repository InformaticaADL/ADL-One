import apiClient from '../../../config/axios.config';
import type { User, CreateUserData, UpdateUserData } from './rbac.service';

export interface AsignacionGem {
    ve_todas: boolean;
    ids_empresa: number[];
    empresas: { id: number; nombre: string; rut: string }[];
}

export interface ResultadoAsignacionGem {
    ve_todas: boolean;
    ids_empresa: number[];
    web: { aplicado: boolean; clientes?: number; motivo?: string };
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

    /** Empresas que ve la persona: se asignan aquí (por empresa) y se reflejan en ADL WEB GO. */
    async getEmpresas(userId: number): Promise<AsignacionGem> {
        const response = await apiClient.get(`/api/admin/gem-usuarios/${userId}/empresas`);
        return response.data.data;
    }

    async setEmpresas(userId: number, veTodas: boolean, idsEmpresa: number[]): Promise<ResultadoAsignacionGem> {
        const response = await apiClient.put(`/api/admin/gem-usuarios/${userId}/empresas`, { ve_todas: veTodas, ids_empresa: idsEmpresa });
        return response.data.data;
    }

    async toggleStatus(userId: number, habilitado: boolean): Promise<void> {
        await apiClient.put(`/api/admin/gem-usuarios/${userId}/status`, { habilitado });
    }

}

export const gemUsuariosService = new GemUsuariosService();
