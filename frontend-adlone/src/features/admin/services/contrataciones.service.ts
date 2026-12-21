import apiClient from '../../../config/axios.config';

// Gestión de Calidad › Contrataciones: procesos de contratación paso a paso (ruta de ingreso y capacitación).

// CAPACITADO era el final de la ruta de 7 pasos; con 11 pasos el proceso termina en monitoreo (EN_MONITOREO).
export type EstadoContratacion = 'EN_CURSO' | 'PAUSADO' | 'EN_MONITOREO' | 'NO_CONTINUA' | 'CAPACITADO' | 'ANULADO';

export interface FormularioContratacion {
    id_formulario: number;
    paso: number;
    codigo: string;
    instancia: number;
    datos: Record<string, unknown>;
    estado: 'BORRADOR' | 'COMPLETO';
    fecha_completado: string | null;
    fecha_modificacion: string | null;
}

export interface Contratacion {
    id_contratacion: number;
    id_area: string;
    cargo: string;
    nombre: string;
    rut: string | null;
    correo: string | null;
    paso_actual: number;
    ronda: number;
    /** Año de monitoreo en que va (paso 11). */
    ciclo: number;
    estado: EstadoContratacion;
    fecha_creacion: string;
    /** NUEVO: proceso que se llena en ADL One. REGISTRO_PREVIO: muestreador que ya trabajaba, traído del registro. */
    origen?: 'NUEVO' | 'REGISTRO_PREVIO';
    /** Paso 7: qué evaluación se hace (null: sin elegir). No viene si la base aún no guarda la elección. */
    evaluacion_tp?: 'TEORICA' | 'PRACTICA' | 'AMBAS' | null;
    id_muestreador?: number | null;
    /** Formularios distintos con al menos un documento cargado (solo en la lista). */
    documentos?: number;
}

/** Estado de una carga por código (varias hojas que se reparten solas en sus formularios). */
export interface EstadoCarga {
    estado: 'LEYENDO' | 'REVISION' | 'GUARDANDO' | 'LISTO' | 'ERROR';
    /** En revisión: el reparto que propone el sistema y todas las hojas (miniatura y código leído). */
    propuesta?: {
        grupos: { codigo: string; hojas: number[] }[];
        sinAsignar: { hoja: number; codigoLeido: string | null; motivo: string }[];
        hojas: { hoja: number; miniatura: string | null; codigoLeido: string | null }[];
    } | null;
    total: number;
    leidas: number;
    mensaje: string | null;
    /** Formularios guardados: cuántas hojas y qué firmas o huellas se pasaron al formulario digital. */
    guardados: { codigo: string; paso: number; hojas: number; firmas: string[] }[];
    /** Hojas sin código legible o de un formulario fuera de la ruta: la persona elige dónde van o las descarta. */
    sinAsignar: { hoja: number; codigoLeido: string | null; motivo: string; miniatura: string | null }[];
    /** Códigos de la ruta del cargo, para elegir a mano. */
    formularios: string[];
}

/** Corrección de un formulario ya completado, hecha por Gestión de Calidad con su motivo. */
export interface EnmiendaContratacion {
    id_enmienda: number;
    id_formulario: number;
    paso: number;
    codigo: string;
    instancia: number;
    motivo: string;
    /** Claves de los campos que cambiaron. */
    campos: string[];
    fecha_enmienda: string;
    enmendado_por: string | null;
}

export interface ContratacionDetalle extends Contratacion {
    formularios: FormularioContratacion[];
    /** Formularios del paso en que va el proceso. */
    pendientes: string[];
    /** Enmiendas de formularios completados, la más reciente primero. */
    enmiendas?: EnmiendaContratacion[];
}

/** Cómo se muestra cada estado. */
export const ESTADO_CONTRATACION: Record<EstadoContratacion, { texto: string; variante: 'success' | 'warning' | 'destructive' | 'outline' | 'secondary' }> = {
    EN_CURSO: { texto: 'En curso', variante: 'outline' },
    PAUSADO: { texto: 'Pausado', variante: 'warning' },
    EN_MONITOREO: { texto: 'Competente · en monitoreo', variante: 'success' },
    NO_CONTINUA: { texto: 'No continúa', variante: 'destructive' },
    CAPACITADO: { texto: 'Capacitado', variante: 'success' },
    ANULADO: { texto: 'Anulado', variante: 'secondary' },
};

/** Documento firmado de un formulario, guardado en la carpeta del proceso. */
export interface DocumentoContratacion {
    id_documento: number;
    paso: number;
    codigo: string;
    instancia: number;
    version: number;
    /** Nombre del archivo en la carpeta (ej. Rhu-05_v2.pdf). */
    archivo: string;
    nombre_original: string | null;
    tipo_mime: string;
    tamano: number;
    fecha_subida: string;
    subido_por: string | null;
    /** CARGA = escaneo (solo el documento, sin copia digital); SUBIDO = documento subido; ESCANEO = escaneado con el celular. */
    origen?: string | null;
}

/** Una ficha registrada de un formulario Rhu, en cualquier proceso (para «Fichas registradas» en Fichas). */
export interface RegistroFormulario {
    id_contratacion: number;
    nombre: string;
    cargo: string;
    paso: number;
    instancia: number;
    estado: 'BORRADOR' | 'COMPLETO';
    fecha_completado: string | null;
    fecha_modificacion: string | null;
    /** Último documento subido de esta ficha, si hay. */
    documento: number | null;
    /** Se llena en ADL One: su PDF se puede generar con lo guardado. */
    digital: boolean;
}

// Esquema de llenado de un formulario OI-FoGe-Rhu (api-backend-adlone/src/services/formatosRhu/Rhu-XX.json), sin las
// posiciones en el PDF: lo que la pantalla necesita para mostrar sus campos.
export type TipoCampo = 'texto' | 'numero' | 'fecha' | 'area' | 'opcion' | 'marca' | 'firma' | 'tabla' | 'lista';
export interface CampoEsquema {
    clave: string;
    etiqueta?: string;
    tipo: TipoCampo;
    max?: number;
    requerido?: boolean;
    confidencial?: boolean;
    /** Con qué se prellena: nombre, rut, cargo, hoy, usuario, fecha_ingreso. */
    prellenar?: string;
    ayuda?: string;
    /** Firma: clave del campo con el nombre de quien firma. */
    nombreDe?: string;
    opciones?: { valor: string; texto: string }[];
    filas?: { clave: string; texto: string }[];
    columnas?: { clave: string; etiqueta?: string; tipo?: 'texto' | 'fecha' }[];
    /** Lista: el texto impreso de cada fila (tema, actividad). Con esto las filas son fijas y llevan su nombre. */
    etiquetasFilas?: string[];
    /** Tabla con una observación por fila. */
    conObservacion?: boolean;
}
export interface EsquemaFormulario {
    codigo: string;
    titulo?: string;
    nota?: string;
    secciones: { titulo: string; nota?: string; campos: CampoEsquema[] }[];
}

const BASE = '/api/contrataciones';

export const contratacionesService = {
    /** Esquemas de los formularios que se llenan campo por campo (por código Rhu). */
    formatos: async () => (await apiClient.get(`${BASE}/formatos`)).data.data as Record<string, EsquemaFormulario>,
    listar: async (area: string) => (await apiClient.get(BASE, { params: { area } })).data.data as Contratacion[],
    crear: async (cuerpo: { id_area: string; nombre: string; rut?: string; correo?: string }) =>
        (await apiClient.post(BASE, cuerpo)).data.data as ContratacionDetalle,
    obtener: async (id: number) => (await apiClient.get(`${BASE}/${id}`)).data.data as ContratacionDetalle,
    /** Elimina el proceso por completo (formularios, documentos y su registro); no se puede deshacer. */
    eliminar: async (id: number) => { await apiClient.delete(`${BASE}/${id}`); },
    guardar: async (id: number, codigo: string, datos: Record<string, unknown>) =>
        (await apiClient.put(`${BASE}/${id}/formularios/${codigo}`, datos)).data.data as ContratacionDetalle,
    completar: async (id: number, codigo: string, datos: Record<string, unknown>) =>
        (await apiClient.post(`${BASE}/${id}/formularios/${codigo}/completar`, datos)).data.data as ContratacionDetalle,
    /** Registro previo: llena a mano un formulario de un paso anterior (borrador o completo), sin mover el proceso. */
    llenarPrevio: async (id: number, codigo: string, paso: number, datos: Record<string, unknown>, completar: boolean) =>
        (await apiClient.put(`${BASE}/${id}/formularios/${codigo}/previo`, { paso, datos, completar })).data.data as ContratacionDetalle,
    /** Datos básicos de la persona (nombre, RUT y correo); el RUT se revisa con su dígito verificador. */
    actualizarDatos: async (id: number, datos: { nombre: string; rut: string; correo: string }) =>
        (await apiClient.put(`${BASE}/${id}/datos`, datos)).data.data as ContratacionDetalle,
    /** Paso 7: elige la evaluación que se hace (teórica, práctica o ambas). */
    elegirEvaluacionTp: async (id: number, tipo: 'TEORICA' | 'PRACTICA' | 'AMBAS') =>
        (await apiClient.put(`${BASE}/${id}/evaluacion-tp`, { tipo })).data.data as ContratacionDetalle,
    /**
     * Completa un formulario del paso actual subiendo su documento ya firmado, sin llenarlo: el servidor revisa que traiga
     * impreso su código. `decision`: la definición, si aprueba o si cumple, cuando el formulario decide el camino.
     */
    completarConDocumento: async (id: number, codigo: string, archivo: File, decision: { definicion?: string; aprueba?: string; cumple?: string } = {}) => {
        const fd = new FormData();
        Object.entries(decision).forEach(([k, v]) => { if (v) fd.append(k, v); });
        fd.append('archivo', archivo);
        return (await apiClient.post(`${BASE}/${id}/formularios/${codigo}/documento`, fd, { timeout: 0, headers: { 'Content-Type': 'multipart/form-data' } })).data.data as {
            proceso: ContratacionDetalle; documentos: DocumentoContratacion[];
        };
    },
    /** Enmienda un formulario completado (solo Gestión de Calidad): los datos corregidos y el motivo, obligatorio. */
    enmendar: async (id: number, idFormulario: number, datos: Record<string, unknown>, motivo: string) =>
        (await apiClient.post(`${BASE}/${id}/formularios/${idFormulario}/enmendar`, { datos, motivo })).data.data as ContratacionDetalle,
    /** PDF del formulario con lo que se está llenando (no guarda nada). */
    vistaPreviaUrl: async (codigo: string, datos: Record<string, unknown>) =>
        URL.createObjectURL((await apiClient.post(`${BASE}/vista-previa/${codigo}`, datos, { responseType: 'blob' })).data as Blob),
    /** PDF del formulario con lo guardado. */
    pdfUrl: async (id: number, codigo: string, paso?: number) =>
        URL.createObjectURL((await apiClient.get(`${BASE}/${id}/formularios/${codigo}/pdf`, { params: { paso }, responseType: 'blob' })).data as Blob),

    /** Documentos firmados del proceso. */
    documentos: async (id: number) => (await apiClient.get(`${BASE}/${id}/documentos`)).data.data as DocumentoContratacion[],
    /** Sube el documento firmado de un formulario (PDF, JPG o PNG) al paso indicado. Devuelve los documentos del proceso. */
    subirDocumento: async (id: number, paso: number, codigo: string, archivo: File) => {
        const fd = new FormData();
        fd.append('paso', String(paso));
        fd.append('codigo', codigo);
        fd.append('archivo', archivo);
        return (await apiClient.post(`${BASE}/${id}/documentos`, fd, { timeout: 0, headers: { 'Content-Type': 'multipart/form-data' } })).data.data as DocumentoContratacion[];
    },
    /** Escanear el documento firmado con el celular: crea la sesión y entrega el QR. */
    escaneo: async (id: number, paso: number, codigo: string, titulo: string) =>
        (await apiClient.post(`${BASE}/${id}/escaneo`, { paso, codigo, titulo })).data.data as { token: string; url: string; qr: string; expira: string },
    /** Si el celular ya envió el documento (LISTO trae la lista de documentos del proceso actualizada). */
    estadoEscaneo: async (token: string) =>
        (await apiClient.get(`${BASE}/escaneo/${token}`)).data.data as {
            estado: 'PENDIENTE' | 'SUBIENDO' | 'LISTO' | 'VENCIDO'; paginas?: number; documentos?: DocumentoContratacion[] | null;
            /** Por qué se rechazó el último envío (documento de otro formulario o sin código legible). */
            mensaje?: string | null;
        },
    /** Elimina un documento subido o escaneado por error. Devuelve los documentos del proceso. */
    eliminarDocumento: async (id: number, idDocumento: number) =>
        (await apiClient.delete(`${BASE}/${id}/documentos/${idDocumento}`)).data.data as DocumentoContratacion[],
    documentoUrl: async (id: number, idDocumento: number) =>
        URL.createObjectURL((await apiClient.get(`${BASE}/${id}/documentos/${idDocumento}`, { responseType: 'blob' })).data as Blob),
    /** Expediente completo del proceso en un ZIP (lo descarga el navegador). */
    descargarExpediente: async (id: number, nombre: string) => {
        const r = await apiClient.get(`${BASE}/${id}/expediente`, { responseType: 'blob', timeout: 0 });
        const url = URL.createObjectURL(r.data as Blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${nombre}.zip`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
    /** Trae a los muestreadores habilitados como registros previos (solo Gestión de Calidad e Informática). */
    /** Agrega a una persona que ya trabaja en ADL, en cualquier cargo, como registro previo (solo Gestión de Calidad). */
    crearRegistrado: async (cuerpo: { id_area: string; nombre: string; rut?: string; correo?: string }) =>
        (await apiClient.post(`${BASE}/registrado`, cuerpo)).data.data as ContratacionDetalle,
    importarRegistrados: async () => (await apiClient.post(`${BASE}/importar-registrados`)).data.data as { agregados: number },
    /** Una hoja de la carga en tamaño grande (blob JPEG). */
    imagenHojaCarga: async (id: number, token: string, hoja: number) =>
        (await apiClient.get(`${BASE}/${id}/documentos/carga/${token}/hoja/${hoja}`, { responseType: 'blob' })).data as Blob,
    /** Carga por código: sube varias fotos o PDF y devuelve el token para seguir el avance. */
    iniciarCarga: async (id: number, archivos: File[]) => {
        const fd = new FormData();
        archivos.forEach((a) => fd.append('archivos', a));
        return (await apiClient.post(`${BASE}/${id}/documentos/carga`, fd, { timeout: 0, headers: { 'Content-Type': 'multipart/form-data' } })).data.data as { token: string };
    },
    estadoCarga: async (id: number, token: string) =>
        (await apiClient.get(`${BASE}/${id}/documentos/carga/${token}`)).data.data as EstadoCarga,
    /** Confirma el reparto (puede venir cambiado): { 'Rhu-35': [1, 2, 5], … }. Guarda en segundo plano. */
    confirmarCarga: async (id: number, token: string, grupos: Record<string, number[]>) =>
        (await apiClient.post(`${BASE}/${id}/documentos/carga/${token}/confirmar`, { grupos }, { timeout: 0 })).data.data as EstadoCarga,
    asignarHojas: async (id: number, token: string, hojas: number[], codigo: string) =>
        (await apiClient.post(`${BASE}/${id}/documentos/carga/${token}/asignar`, { hojas, codigo }, { timeout: 0 })).data.data as EstadoCarga,
    descartarHojas: async (id: number, token: string, hojas: number[]) =>
        (await apiClient.post(`${BASE}/${id}/documentos/carga/${token}/descartar`, { hojas })).data.data as EstadoCarga,
    /** Fichas registradas de un formulario Rhu en todos los procesos. */
    registros: async (codigo: string) => (await apiClient.get(`${BASE}/formularios/${codigo}/registros`)).data.data as RegistroFormulario[],
};
