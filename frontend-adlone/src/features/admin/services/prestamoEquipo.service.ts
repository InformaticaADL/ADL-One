import apiClient from '../../../config/axios.config';

/** Lo que se muestra de un préstamo (se calcula con su estado y el de sus puestas en marcha). */
export type EstadoPrestamo = 'EN_PUESTA_MARCHA' | 'EN_PRESTAMO' | 'DEVUELTO_PM' | 'FINALIZADO';

export interface PrestamoEquipo {
    id_prestamo: number;
    id_solicitud: number | null;
    id_equipo: number;
    codigo_equipo: string | null;
    codigo_actual: string | null;
    nombre_equipo: string | null;
    sede_equipo: string | null;
    estado_equipo_previo: string | null;
    estado_equipo_actual: string | null;
    id_muestreador_original: number | null;
    nombre_original: string | null;
    sede_original: string | null;
    id_muestreador_destino: number;
    nombre_destino: string | null;
    sede_destino: string | null;
    entre_sedes: boolean;
    dias: number;
    motivo: string | null;
    observacion_aprobacion: string | null;
    estado: 'ACTIVO' | 'DEVUELTO';
    estado_visible: EstadoPrestamo;
    /** «aaaa-mm-dd hh:mi» */
    fecha_inicio: string;
    fecha_vencimiento: string;
    fecha_devolucion: string | null;
    tipo_devolucion: 'ANTICIPADA' | 'AUTOMATICA' | null;
    observacion_devolucion: string | null;
    id_pm_inicio: number | null;
    estado_pm_inicio: string | null;
    id_pm_devolucion: number | null;
    estado_pm_devolucion: string | null;
    solicitado_por: string | null;
    aprobado_por: string | null;
    devuelto_por: string | null;
}

/** Máximo de días de un tipo de equipo: el propio, o el por defecto si no tiene. */
export interface TipoEquipoPrestamo {
    tipo: string;
    equipos: number;
    dias_maximo: number;
    propio: boolean;
    /** Prefijos de código de sus equipos (MPA, PHP…), para buscar por código. */
    prefijos: string[];
}

export interface RegistroPrestamos {
    /** false mientras falte la migración add_equipo_prestamo.sql */
    disponible: boolean;
    /** Máximo por defecto (tipos sin máximo propio). */
    dias_maximo: number;
    tipos: TipoEquipoPrestamo[];
    prestamos: PrestamoEquipo[];
}

const BASE = '/api/prestamos-equipo';

export const prestamoEquipoService = {
    listar: async () => (await apiClient.get(BASE)).data.data as RegistroPrestamos,
    devolver: async (id: number, observacion: string) => (await apiClient.post(`${BASE}/${id}/devolver`, { observacion })).data.data as PrestamoEquipo,
    /** Máximo de días de un tipo de equipo; sin `tipo`, el por defecto. */
    guardarDiasMaximo: async (tipo: string | null, dias: number) =>
        (await apiClient.put(`${BASE}/configuracion`, { tipo, dias_maximo: dias })).data.data as { dias_maximo: number; tipo: string | null },
};
