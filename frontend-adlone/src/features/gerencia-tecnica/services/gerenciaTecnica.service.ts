import axios from 'axios';
import API_CONFIG from '../../../config/api.config';

export interface TiempoRespuestaRegistro {
    id_caso: number;
    caso_adlab: string;
    sede: string;
    rut_empresa: string;
    nombre_empresa: string;
    nombre_centro: string;
    fecha_recepcion: string;
    fecha_analisis: string;
    fecha_muestreo: string;
    fecha_informe: string;
    fecha_envio: string;
    id_programa: number;
    nombre_programa: string;
    id_seccion: number;
    nombre_seccion: string;
    item: number;
    id_tecnica: number;
    nombre_tecnica: string;
    tiemporespuesta_horas: number;
    tipoingreso: string;
    dias_reales: number | null;
    horas_reales: number | null;
    diferencia_horas: number | null;
    estado_sla: 'CUMPLE' | 'EXCEDIDO' | 'PENDIENTE' | 'SIN_SLA';
}

export interface ResumenSede {
    sede: string;
    total: number;
    evaluados: number;
    pendientes: number;
    cumplen: number;
    excedidos: number;
    dias_0: number;
    dias_1: number;
    dias_2: number;
    dias_3_mas: number;
    pct_0: number;
    pct_1: number;
    pct_2: number;
    pct_3_mas: number;
    porcentaje_cumplimiento: number;
    mediana_dias_reales: number | null;
    mediana_horas_reales: number | null;
    promedio_horas_comprometidas: number | null;
}

export interface ResumenPeriodoBase {
    total: number;
    evaluados: number;
    cumplen: number;
    excedidos: number;
    porcentaje_cumplimiento: number;
    p90_dias_reales: number | null;
    p90_horas_reales: number | null;
    [key: string]: string | number | null | undefined;
}

export interface ResumenMensual extends ResumenPeriodoBase {
    mes: string;
}

export interface ResumenSemanal extends ResumenPeriodoBase {
    semana: string;
}

export interface ResumenDiario extends ResumenPeriodoBase {
    dia: string;
}

export interface TiemposRespuestaResponse {
    resumenGlobal: {
        total_registros: number;
        total_evaluados: number;
        total_pendientes: number;
        total_cumplen: number;
        total_excedidos: number;
        porcentaje_cumplimiento: number;
        mediana_dias_reales: number | null;
        mediana_horas_reales: number | null;
        promedio_horas_comprometidas: number | null;
    };
    resumenPorSede: ResumenSede[];
    resumenMensual: ResumenMensual[];
    resumenSemanal?: ResumenSemanal[];
    resumenDiario?: ResumenDiario[];
    registros: TiempoRespuestaRegistro[];
    catalogos: {
        empresas: Array<{ id_empresa: number; nombre_empresa: string }>;
        programas: Array<{ id_programa: number; nombre_programa: string }>;
        sedes: string[];
        secciones?: Array<{ id_seccion: number; nombre_seccion: string }>;
    };
}

const getAuthHeader = () => {
    const token = sessionStorage.getItem('token') || localStorage.getItem('token');
    return token ? { Authorization: `Bearer ${token}` } : {};
};

export const gerenciaTecnicaService = {
    async consultarTiemposRespuesta(params: Record<string, string | number | boolean | undefined>) {
        const clean = Object.fromEntries(
            Object.entries(params).filter(([, v]) => v !== undefined && v !== '')
        );
        const res = await axios.get(`${API_CONFIG.getBaseURL()}/api/gerencia-tecnica/tiempos-respuesta`, {
            headers: getAuthHeader(),
            params: clean,
        });
        return res.data.data as TiemposRespuestaResponse;
    },
};
