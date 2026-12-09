import apiClient from '../../../config/axios.config';

// Número de informe de laboratorio por parámetro de un muestreo completado (lo escribe GEM).

export interface ParametroInforme { id_referenciaanalisis: number; parametro: string; laboratorio: string; numero: string }
export interface PuntoInforme { id_agendamam: number; punto: string; parametros: ParametroInforme[] }
export interface CambioInforme { parametro: string; laboratorio?: string; punto?: string; antes: string; despues: string }
export interface EventoInforme {
    fecha: string;
    usuario: string | null;
    oi_visible: string;
    es_modificacion: boolean;
    cambiaOi?: boolean;
    asignaOi?: boolean;
    oiAnterior?: string;
    oiNuevo?: string;
    cambios?: CambioInforme[];
}
export interface InformeLaboratorio {
    id_agendamam: number;
    oi: string;
    version: number;
    oi_visible: string;
    ultimo_evento: number;
    puntos: PuntoInforme[];
    historial: EventoInforme[];
    /** El OI cambió: el FoMa y la Cadena de Custodia se están regenerando con el nuevo (en segundo plano). */
    documentos_regenerandose?: boolean;
}
export interface GuardarInforme { oi?: string; ultimo_evento: number; numeros: { id_agendamam: number; id_referenciaanalisis: number; numero: string }[] }

const BASE = '/api/informe-laboratorio';

export const informeLabService = {
    obtener: async (idAgendamam: number) => (await apiClient.get(`${BASE}/${idAgendamam}`)).data.data as InformeLaboratorio,
    guardar: async (idAgendamam: number, cuerpo: GuardarInforme) => (await apiClient.put(`${BASE}/${idAgendamam}`, cuerpo)).data.data as InformeLaboratorio,
};

/** El OI como se muestra en ADL ONE: con el sufijo de las veces que se modificó el informe. */
export const oiConSufijo = (oi?: string | null, version?: number | null) => (oi && Number(version) > 0 ? `${oi}-${Number(version)}` : oi || '');
