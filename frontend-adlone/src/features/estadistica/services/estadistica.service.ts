import apiClient from '../../../config/axios.config';

const BASE = '/api/estadistica';

export interface SernapescaCatalogos {
    sedes: Array<{ id_lugaranalisis: number; nombre_lugaranalisis: string }>;
    programas: Array<{ id_programa: number; nombre_programa: string }>;
    tecnicas: Array<{ id_tecnica: number; nombre_tecnica: string }>;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type CasoSernapesca = Record<string, any>;

export interface CasosSernapescaResponse {
    resumen: {
        fechaDesde: string;
        fechaHasta: string;
        total_casos: number;
        total_muestras: number;
        total_centros: number;
        total_empresas: number;
    };
    registros: CasoSernapesca[];
    total_truncado: boolean;
}

export interface SrsEstadioItem {
    caso_adlab: string;
    sernapesca_especie: string;
    sernapesca_estadio: string;
    muestras_x_estadio: number;
}

export interface ConfirmacionSifaCatalogos {
    empresasFacturar: Array<{ id_empresaservicio: number; nombre_empresaservicios: string }>;
    empresasServicio: Array<{ id_empresa: number; nombre_empresa: string }>;
    centros: Array<{ id_centro: number; nombre_centro: string; codigo_centro: string }>;
    programas: Array<{ id_programa: number; nombre_programa: string }>;
    sedes: Array<{ id_lugaranalisis: number; nombre_lugaranalisis: string }>;
    tecnicas: Array<{ id_tecnica: number; nombre_tecnica: string }>;
    estados: string[];
}

export interface ConfirmacionSifaResponse {
    total_casos: number;
    total_truncado: boolean;
    registros: CasoSernapesca[];
}

export const estadisticaService = {
    async getCatalogosSernapesca(): Promise<SernapescaCatalogos> {
        const { data } = await apiClient.get<{ success: boolean; data: SernapescaCatalogos }>(
            `${BASE}/sernapesca/catalogos`
        );
        return data.data;
    },

    async consultarCasosSernapesca(params: {
        fechaDesde: string;
        fechaHasta: string;
        idLugaranalisis?: string;
        idPrograma?: string;
        idTecnica?: string;
        busqueda?: string;
        fresco?: boolean;
    }): Promise<CasosSernapescaResponse> {
        const q = new URLSearchParams();
        Object.entries(params).forEach(([k, v]) => {
            if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
        });
        const { data } = await apiClient.get<{ success: boolean; data: CasosSernapescaResponse }>(
            `${BASE}/sernapesca/casos?${q.toString()}`
        );
        return data.data;
    },

    async consultarSrsEstadio(params: {
        casoAdlab?: string;
        fechaDesde?: string;
        fechaHasta?: string;
        idLugaranalisis?: string;
    }): Promise<SrsEstadioItem[]> {
        const q = new URLSearchParams();
        Object.entries(params).forEach(([k, v]) => {
            if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
        });
        const { data } = await apiClient.get<{ success: boolean; data: SrsEstadioItem[] }>(
            `${BASE}/sernapesca/srs-estadio?${q.toString()}`
        );
        return data.data;
    },

    async getCatalogosConfirmacionSifa(): Promise<ConfirmacionSifaCatalogos> {
        const { data } = await apiClient.get<{ success: boolean; data: ConfirmacionSifaCatalogos }>(
            `${BASE}/confirmacion-sifa/catalogos`
        );
        return data.data;
    },

    async consultarConfirmacionSifa(params: {
        casoAdlab?: string;
        idEmpresaservicio?: string;
        idEmpresa?: string;
        idCentro?: string;
        estadoCaso?: string;
        idPrograma?: string;
        idLugaranalisis?: string;
        idTecnica?: string;
        fechaDesde?: string;
        fechaHasta?: string;
        sinFecha?: boolean;
        fresco?: boolean;
    }): Promise<ConfirmacionSifaResponse> {
        const q = new URLSearchParams();
        Object.entries(params).forEach(([k, v]) => {
            if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
        });
        const { data } = await apiClient.get<{ success: boolean; data: ConfirmacionSifaResponse }>(
            `${BASE}/confirmacion-sifa/casos?${q.toString()}`
        );
        return data.data;
    },

    async obtenerInformesPositivosPorCaso(casos: string[], idPrograma?: string): Promise<{
        archivos: Array<{ caso: string; filename: string; base64: string }>;
        noEncontrados: string[];
    }> {
        const { data } = await apiClient.post<{
            success: boolean;
            data: {
                archivos: Array<{ caso: string; filename: string; base64: string }>;
                noEncontrados: string[];
            };
        }>(`${BASE}/sernapesca/informes-positivos-pdf`, { casos, idPrograma, formato: 'json' });
        return data.data;
    },

    async descargarInformesPositivosZip(casos: string[], carpeta: string, idPrograma?: string): Promise<Blob> {
        const response = await apiClient.post<Blob>(
            `${BASE}/sernapesca/informes-positivos-pdf`,
            { casos, idPrograma, formato: 'zip', carpeta },
            { responseType: 'blob' }
        );
        return response.data;
    },

    async listarFirmas(): Promise<UsuarioFirmaSernapesca[]> {
        const { data } = await apiClient.get<{
            success: boolean;
            data: UsuarioFirmaSernapesca[];
        }>(`${BASE}/firmas`);
        return data.data;
    },

    async guardarFirma(
        idUsuario: number,
        payload: { imagen: string; origen: 'DIBUJADA' | 'IMPORTADA'; cargo?: string }
    ): Promise<{ guardada: boolean }> {
        const { data } = await apiClient.put<{ success: boolean; data: { guardada: boolean } }>(
            `${BASE}/firmas/${idUsuario}`,
            payload
        );
        return data.data;
    },

    async quitarFirma(idUsuario: number): Promise<{ guardada: boolean }> {
        const { data } = await apiClient.delete<{ success: boolean; data: { guardada: boolean } }>(
            `${BASE}/firmas/${idUsuario}`
        );
        return data.data;
    },
};

export interface UsuarioFirmaSernapesca {
    id_usuario: number;
    sede?: string;
    nombre_usuario: string;
    usuario: string;
    cargo: string;
    habilitado: string;
    firma: {
        id_firma: number;
        imagen: string;
        origen: 'DIBUJADA' | 'IMPORTADA';
        fecha_creacion: string;
    } | null;
}
