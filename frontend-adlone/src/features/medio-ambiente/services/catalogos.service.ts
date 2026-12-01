import axios, { AxiosError } from 'axios';
import { escucharErrores } from '../../../lib/mensajesError';
import API_CONFIG from '../../../config/api.config';

// Dedicated Axios instance for catalogos — has deduplication and retry logic not present in global apiClient.
// Auth token is injected per-request from localStorage/sessionStorage via the interceptor below.
// Note: 401 auto-logout from AuthContext does not fire for these requests (acceptable: catalogos data is non-sensitive).
const axiosInstance = axios.create({
    baseURL: `${API_CONFIG.getBaseURL()}/api/catalogos`,
    timeout: 15000,
    headers: {
        'Content-Type': 'application/json'
    }
});

escucharErrores(axiosInstance);

// Copy interceptors from apiClient to ensure auth token is sent
axiosInstance.interceptors.request.use(
    config => {
        const token = localStorage.getItem('token') || sessionStorage.getItem('token');
        if (token) {
            config.headers.Authorization = `Bearer ${token}`;
        }
        return config;
    },
    error => Promise.reject(error)
);

// Request deduplication map to prevent duplicate simultaneous requests
const pendingRequests = new Map<string, Promise<any>>();

// Retry logic with exponential backoff
const retryRequest = async (
    fn: () => Promise<any>,
    retries = 3,
    delay = 1000
): Promise<any> => {
    try {
        return await fn();
    } catch (error) {
        if (retries === 0) throw error;

        const axiosError = error as AxiosError;
        const shouldRetry =
            axiosError.code === 'ECONNABORTED' ||
            axiosError.code === 'ETIMEDOUT' ||
            (axiosError.response?.status && axiosError.response.status >= 500);

        if (!shouldRetry) throw error;

        await new Promise(resolve => setTimeout(resolve, delay));
        return retryRequest(fn, retries - 1, delay * 2); // Exponential backoff
    }
};

// Request deduplication wrapper
const deduplicatedRequest = async <T>(
    key: string,
    requestFn: () => Promise<T>
): Promise<T> => {
    // If request is already pending, return the existing promise
    if (pendingRequests.has(key)) {
        return pendingRequests.get(key) as Promise<T>;
    }

    // Create new request promise
    const requestPromise = retryRequest(requestFn)
        .finally(() => {
            // Remove from pending requests when complete
            pendingRequests.delete(key);
        });

    pendingRequests.set(key, requestPromise);
    return requestPromise;
};

// Define types based on expected DB response
export interface LugarAnalisis {
    id: number;
    nombre: string;
}

export interface EmpresaServicio {
    id: number;
    nombre: string;
    email?: string;
    telefono?: string;
    contacto?: string;
    email_contacto?: string;
}

export interface Cliente {
    id: number;
    nombre: string;
    email?: string;
    telefono?: string;
    id_empresaservicio?: number | string;
}

export interface Contacto {
    id: number;
    nombre: string;
    email?: string;
    telefono?: string;
}

export interface Centro {
    id: number;
    nombre: string;
    direccion?: string;
    ubicacion?: string;
    comuna?: string;
    region?: string;
    nombre_comuna?: string;
    nombre_region?: string;
    codigo?: string;
    tipo_agua?: string;
}


export const catalogosService = {
    getLugaresAnalisis: async (): Promise<LugarAnalisis[]> => {
        return deduplicatedRequest('lugares-analisis', async () => {
            const response = await axiosInstance.get('/lugares-analisis');
            return response.data.data;
        });
    },

    getEmpresasServicio: async (sedeId?: number): Promise<EmpresaServicio[]> => {
        const key = `empresas-servicio${sedeId ? `-${sedeId}` : ''}`;
        return deduplicatedRequest(key, async () => {
            const response = await axiosInstance.get('/empresas-servicio', {
                params: { sedeId }
            });
            return response.data.data;
        });
    },

    getClientes: async (empresaId?: number): Promise<Cliente[]> => {
        const key = `clientes${empresaId ? `-${empresaId}` : ''}`;
        return deduplicatedRequest(key, async () => {
            const response = await axiosInstance.get('/clientes', {
                params: { empresaId }
            });
            return response.data.data;
        });
    },

    getContactos: async (clienteId?: number, empresaServicioId?: number): Promise<Contacto[]> => {
        const key = `contactos${clienteId ? `-${clienteId}` : ''}${empresaServicioId ? `-es-${empresaServicioId}` : ''}`;
        return deduplicatedRequest(key, async () => {
            const response = await axiosInstance.get('/contactos', {
                params: { clienteId, empresaServicioId }
            });
            return response.data.data;
        });
    },

    getCentros: async (clienteId?: number, empresaServicioId?: number): Promise<Centro[]> => {
        const key = `centros${clienteId ? `-${clienteId}` : ''}${empresaServicioId ? `-es-${empresaServicioId}` : ''}`;
        return deduplicatedRequest(key, async () => {
            const response = await axiosInstance.get('/centros', {
                params: { clienteId, empresaServicioId }
            });
            return response.data.data;
        });
    },

    // Bloque 2: Datos del Servicio y Muestreo
    // Bloque 2: Datos del Servicio y Muestreo
    getObjetivosMuestreo: async (clienteId?: number, empresaServicioId?: number): Promise<any[]> => {
        const key = `objetivos-muestreo${clienteId ? `-${clienteId}` : ''}${empresaServicioId ? `-es-${empresaServicioId}` : ''}`;
        return deduplicatedRequest(key, async () => {
            const response = await axiosInstance.get('/objetivos-muestreo', { params: { clienteId, empresaServicioId } });
            return response.data.data;
        });
    },

    getComponentesAmbientales: async (): Promise<any[]> => {
        return deduplicatedRequest('componentes-ambientales', async () => {
            const response = await axiosInstance.get('/componentes-ambientales');
            return response.data.data;
        });
    },

    getSubAreas: async (componenteId: string): Promise<any[]> => {
        return deduplicatedRequest(`subareas-${componenteId}`, async () => {
            const response = await axiosInstance.get('/subareas', { params: { componenteId } });
            return response.data.data;
        });
    },

    getInspectores: async (): Promise<any[]> => {
        return deduplicatedRequest('inspectores', async () => {
            const response = await axiosInstance.get('/inspectores');
            return response.data.data;
        });
    },

    getTiposMuestreo: async (): Promise<any[]> => {
        return deduplicatedRequest('tipos-muestreo', async () => {
            const response = await axiosInstance.get('/tipos-muestreo');
            return response.data.data;
        });
    },

    getTiposMuestra: async (tipoMuestreoId: string): Promise<any[]> => {
        return deduplicatedRequest(`tipos-muestra-${tipoMuestreoId}`, async () => {
            const response = await axiosInstance.get('/tipos-muestra', { params: { tipoMuestreoId } });
            return response.data.data;
        });
    },

    getActividadesMuestreo: async (tipoMuestraId: string): Promise<any[]> => {
        return deduplicatedRequest(`actividades-muestreo-${tipoMuestraId}`, async () => {
            const response = await axiosInstance.get('/actividades-muestreo', { params: { tipoMuestraId } });
            return response.data.data;
        });
    },

    getTiposDescarga: async (): Promise<any[]> => {
        return deduplicatedRequest('tipos-descarga', async () => {
            const response = await axiosInstance.get('/tipos-descarga');
            return response.data.data;
        });
    },

    getModalidades: async (): Promise<any[]> => {
        return deduplicatedRequest('modalidades', async () => {
            const response = await axiosInstance.get('/modalidades');
            return response.data.data;
        });
    },

    getCargos: async (): Promise<any[]> => {
        return deduplicatedRequest('cargos', async () => {
            const response = await axiosInstance.get('/cargos');
            return response.data.data;
        });
    },

    getFrecuenciasPeriodo: async (): Promise<any[]> => {
        return deduplicatedRequest('frecuencias-periodo', async () => {
            const response = await axiosInstance.get('/frecuencias-periodo');
            return response.data.data;
        });
    },

    getFormasCanal: async (): Promise<any[]> => {
        return deduplicatedRequest('formas-canal', async () => {
            const response = await axiosInstance.get('/formas-canal');
            return response.data.data;
        });
    },

    getDispositivosHidraulicos: async (): Promise<any[]> => {
        return deduplicatedRequest('dispositivos-hidraulicos', async () => {
            const response = await axiosInstance.get('/dispositivos-hidraulicos');
            return response.data.data;
        });
    },

    getMuestreadores: async (): Promise<any[]> => {
        return deduplicatedRequest('muestreadores', async () => {
            const response = await axiosInstance.get('/muestreadores');
            return response.data.data;
        });
    },

    getCoordinadores: async (): Promise<any[]> => {
        return deduplicatedRequest('coordinadores', async () => {
            const response = await axiosInstance.get('/coordinadores');
            return response.data.data;
        });
    },

    getInstrumentosAmbientales: async (): Promise<any[]> => {
        return deduplicatedRequest('instrumentos-ambientales', async () => {
            const response = await axiosInstance.get('/instrumentos-ambientales');
            return response.data.data;
        });
    },
    getUnidadesMedida: async (): Promise<any[]> => {
        return deduplicatedRequest('unidades-medida', async () => {
            const response = await axiosInstance.get('/unidades-medida');
            return response.data.data;
        });
    },
    getMotivosCancelacion: async (): Promise<any[]> => {
        return deduplicatedRequest('motivos-cancelacion-coordinacion', async () => {
            const response = await axiosInstance.get('/motivos-cancelacion', { params: { para: 'coordinacion' } });
            return response.data.data;
        });
    },
    // Motivos con que se puede cancelar una ficha completa (los «ambos» y los propios de la ficha).
    getMotivosCancelacionFicha: async (): Promise<any[]> => {
        const response = await axiosInstance.get('/motivos-cancelacion', { params: { para: 'ficha' } });
        return response.data.data;
    },
    getEstadosMuestreo: async (): Promise<any[]> => {
        return deduplicatedRequest('estados-muestreo', async () => {
            const response = await axiosInstance.get('/estados-muestreo');
            return response.data.data;
        });
    },
    getEstadosEquipo: async (): Promise<any[]> => {
        return deduplicatedRequest('estados-equipo', async () => {
            const response = await axiosInstance.get('/estados-equipo');
            return response.data.data;
        });
    },

    getRoles: async (): Promise<any[]> => {
        return deduplicatedRequest('roles', async () => {
            const data = await axiosInstance.get('/maestros/mae_rol');
            return data.data.data;
        });
    },

    getEmpresas: async (): Promise<any[]> => {
        return deduplicatedRequest('empresas', async () => {
            const data = await axiosInstance.get('/maestros/mae_empresa');
            return data.data.data;
        });
    },

    getZonasUTM: async (): Promise<any[]> => {
        return deduplicatedRequest('zonas-utm', async () => {
            const data = await axiosInstance.get('/maestros/mae_zonautm');
            // Filter only enabled zones
            return data.data.data.filter((z: any) => z.habilitado === 'S');
        });
    },

    // CRUD Methods for Maestros
    // Cuántos registros usan cada fila del maestro: { referencias: [{ tabla, columna }], usos: { [id]: n } }
    getUsoMaestro: async (tableName: string): Promise<{ referencias: { tabla: string; columna: string }[]; usos: Record<string, number> }> => {
        const response = await axiosInstance.get(`/maestros/${tableName}/uso`);
        return response.data?.data ?? { referencias: [], usos: {} };
    },
    getMaestroData: async (tableName: string): Promise<any[]> => {
        const response = await axiosInstance.get(`/maestros/${tableName}`);
        return response.data.data;
    },

    createMaestro: async (tableName: string, data: any): Promise<any> => {
        const response = await axiosInstance.post('/maestros', { tableName, data });
        return response.data;
    },

    updateMaestro: async (tableName: string, idName: string, idValue: any, data: any): Promise<any> => {
        const response = await axiosInstance.put('/maestros', { tableName, idName, idValue, data });
        return response.data;
    },

    toggleMaestroStatus: async (tableName: string, idName: string, idValue: any, statusColumn: string, newStatus: string): Promise<any> => {
        const response = await axiosInstance.delete('/maestros', { 
            data: { tableName, idName, idValue, statusColumn, newStatus } 
        });
        return response.data;
    },
};
