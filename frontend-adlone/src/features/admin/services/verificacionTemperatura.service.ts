import apiClient from '../../../config/axios.config';

// Formulario OI-FoGe-39 "Verificación Intermedia de Temperatura" (Gestión de Calidad).

// PENDIENTE_VOBO: la firmó el muestreador y falta el V°B° de Gestión de Calidad. RECHAZADA: Calidad la rechazó (se creó otra).
export type EstadoVerificacion = 'BORRADOR' | 'PENDIENTE_FIRMA' | 'PENDIENTE_VOBO' | 'VALID_TECNICA' | 'VALIDADA' | 'FIRMADA' | 'ANULADA' | 'RECHAZADA';

export interface AccionesVerifTemp {
    /** Firmar, devolver a borrador y anular. */
    firmar: boolean;
    /** Registrar y corregir errores de los termómetros patrón. */
    patron: boolean;
    /** Dar el V°B° de Gestión de Calidad o rechazar (GC_VERIF_TEMP_VOBO). */
    vobo?: boolean;
}

export interface LecturaTemp {
    tp: number | null;
    tc: number | null;
    hora: string;
    // La TP quedó registrada (bloqueada) al escribirla. La hora se digita aparte, a mano.
    reg?: boolean;
}

export type LecturasTemp = Record<'0' | '15' | '30', LecturaTemp[]>;

export interface VerificacionResumen {
    id_verificacion: number;
    id_equipo: number;
    codigo_equipo: string;
    nombre_equipo: string;
    sede: string;
    periodo: string;
    fecha_verificacion: string;
    patron_codigo: string | null;
    error0: number | null;
    error15: number | null;
    error30: number | null;
    cumple: 'S' | 'N' | null;
    estado: EstadoVerificacion;
    id_muestreador: number | null;
    muestreador_nombre: string | null;
    responsable_nombre: string | null;
    fecha_firma: string | null;
    siguiente_verificacion: string | null;
    pdf_ruta: string | null;
    motivo_anulacion: string | null;
    // V°B° de Gestión de Calidad y rechazo.
    nombre_vobo?: string | null;
    fecha_vobo?: string | null;
    motivo_rechazo?: string | null;
    nombre_rechazo?: string | null;
    fecha_rechazo?: string | null;
}

// "Antecedentes del Termómetro Patrón" (C23:H28 de la hoja Excel).
export interface AntecedentesPatron {
    patron_marca: string | null;
    patron_modelo: string | null;
    patron_serie: string | null;
    patron_identificacion: string | null;
    patron_intervalo: string | null;
    patron_fecha_calibracion: string | null;
    patron_empresa: string | null;
    patron_maxima_division: string | null;
}

export interface VerificacionDetalle extends VerificacionResumen, Partial<AntecedentesPatron> {
    maxima_division: string | null;
    id_patron: number | null;
    patron_nombre: string | null;
    patron_error0: number | null;
    patron_error15: number | null;
    patron_error30: number | null;
    lecturas: LecturasTemp;
    observacion: string | null;
    /** Responsable (muestreador) asignado al equipo, para mostrarlo aunque no firme. */
    equipo_muestreador_nombre?: string | null;
    tiene_firma: boolean;
    muestreador_tiene_firma: number;
    /** Rechazada: la ficha nueva que la reemplaza. */
    id_verificacion_nueva?: number | null;
    /** Nueva por un rechazo: el motivo de la rechazada, para corregirlo. */
    rechazo_anterior?: { id_verificacion: number; motivo: string | null; nombre: string | null; fecha: string | null } | null;
}

export interface EquipoElegible {
    id_equipo: number;
    codigo: string;
    nombre: string;
    tipoequipo: string;
    sede: string;
    estado_equipo: string | null;
    habilitado: string;
    // 1 = el equipo está dado de baja (se lista igual, con advertencia).
    dado_baja: number;
    // 1 = equipo Fuera de Servicio / Dado de Baja aún no habilitado: se muestra pero no se puede verificar.
    requiere_habilitacion?: number;
    id_muestreador: number | null;
    nombre_muestreador: string | null;
    ultima_verificacion: string | null;
    siguiente_verificacion: string | null;
    id_ficha_periodo: number | null;
}

export interface PatronTemp {
    id_equipo: number;
    codigo: string;
    nombre: string;
    sede: string;
    error0: number | null;
    error15: number | null;
    error30: number | null;
    /** Últimos antecedentes registrados para este patrón (null si nunca se ingresaron). */
    antecedentes: AntecedentesPatron | null;
}

export interface MuestreadorFirma {
    id_muestreador: number;
    nombre_muestreador: string;
    habilitado: string;
    tiene_firma: number;
}

// Fila de la hoja "Resumen": cada equipo con su última ficha (o, si aún no
// tiene, lo registrado en el equipo: eq_*).
export interface ResumenEquipo {
    id_equipo: number;
    codigo: string;
    nombre: string;
    tipoequipo: string;
    sede: string;
    estado_equipo: string | null;
    habilitado: string;
    dado_baja: number;
    equipo_asociado: string | null;
    nombre_muestreador: string | null;
    eq_error0: number | null;
    eq_error15: number | null;
    eq_error30: number | null;
    eq_ultima_verificacion: string | null;
    eq_siguiente_verificacion: string | null;
    id_verificacion: number | null;
    periodo: string | null;
    fecha_verificacion: string | null;
    error0: number | null;
    error15: number | null;
    error30: number | null;
    cumple: 'S' | 'N' | null;
    estado: EstadoVerificacion | null;
    del_periodo: number;
    // Ficha (no anulada) del periodo elegido, en el estado que esté.
    id_ficha_periodo: number | null;
}

export interface ResumenPeriodo {
    periodo: string;
    total: number;
    firmadas: number;
    pendientes: number;
    borradores: number;
    cumplen: number;
    no_cumplen: number;
    prom_abs0: number | null;
    prom_abs15: number | null;
    prom_abs30: number | null;
}

export interface ResumenVerificaciones {
    periodo: string;
    tolerancia: number;
    equipos: ResumenEquipo[];
    serie: ResumenPeriodo[];
}

// Tabla "Errores de patrón": por año y termómetro patrón.
export interface ErrorPatronRegistro {
    id_error: number;
    id_equipo: number;
    codigo: string;
    anio: number;
    fecha_calibracion: string | null;
    error0: number | null;
    error15: number | null;
    error30: number | null;
    valido_hasta: string | null;
    fecha_modificacion?: string;
}

export interface ErroresPatron {
    /** false = falta la migración add_errores_termometro_patron.sql */
    disponible: boolean;
    patrones: { id_equipo: number; codigo: string; nombre: string; sede: string; habilitado: string; error0: number | null; error15: number | null; error30: number | null }[];
    registros: ErrorPatronRegistro[];
}

export interface ErrorPatronEntrada {
    id_equipo: number;
    anio: number;
    fecha_calibracion: string | null;
    error0: number | string | null;
    error15: number | string | null;
    error30: number | string | null;
    valido_hasta: string | null;
}

const BASE = '/api/verificaciones-temperatura';

export const verificacionTemperaturaService = {
    // Dirección fija de la página para el celular y su QR (imagen) para imprimir.
    // Solo Informática: elimina una ficha en cualquier estado, sin dejar registro (pruebas).
    eliminarDefinitivo: async (id: number) => { await apiClient.delete(`${BASE}/${id}/definitivo`); },
    qrMovil: async () => (await apiClient.get(`${BASE}/qr-movil`)).data.data as { url: string; qr: string },
    listar: async (params: { periodo?: string; estado?: string; sede?: string; search?: string }) =>
        (await apiClient.get(BASE, { params })).data.data as VerificacionResumen[],
    periodos: async () => (await apiClient.get(`${BASE}/periodos`)).data.data as { periodo: string; total: number; firmadas: number }[],
    elegibles: async (params: { sede?: string; periodo?: string }) =>
        (await apiClient.get(`${BASE}/equipos-elegibles`, { params })).data.data as EquipoElegible[],
    // Habilita un equipo fuera de servicio / dado de baja para la verificación de temperatura.
    habilitarEquipo: async (idEquipo: number) =>
        (await apiClient.post(`${BASE}/equipos/${idEquipo}/habilitar`)).data.data as { id_equipo: number; codigo: string },
    patrones: async () => (await apiClient.get(`${BASE}/patrones`)).data.data as PatronTemp[],
    resumen: async (periodo?: string) =>
        (await apiClient.get(`${BASE}/resumen`, { params: { periodo } })).data.data as ResumenVerificaciones,
    erroresPatron: async () => (await apiClient.get(`${BASE}/errores-patron`)).data.data as ErroresPatron,
    // Agrega un año nuevo (posterior al vigente de cada patrón).
    // Año nuevo de uno o varios patrones. La observación es obligatoria: queda en la
    // ficha del equipo patrón junto con sus errores, calibración y próxima revisión.
    guardarErroresPatron: async (filas: ErrorPatronEntrada[], observacion: string) =>
        (await apiClient.post(`${BASE}/errores-patron`, { filas, observacion })).data.data as ErroresPatron,
    // Solo el registro vigente de cada patrón. El motivo es obligatorio: queda en la auditoría.
    actualizarErrorPatron: async (idError: number, fila: Omit<ErrorPatronEntrada, 'id_equipo'>, motivo: string) =>
        (await apiClient.put(`${BASE}/errores-patron/${idError}`, { ...fila, motivo })).data.data as ErroresPatron,
    // Elimina un año completo en caso de duplicados o casos excepcionales.
    eliminarAnioErroresPatron: async (anio: number) =>
        (await apiClient.delete(`${BASE}/errores-patron/anio/${anio}`)).data.data as ErroresPatron,
    muestreadores: async () => (await apiClient.get(`${BASE}/muestreadores`)).data.data as MuestreadorFirma[],
    // Qué puede hacer el usuario: firmar/anular (GC_VERIF_TEMP_FIRMAR) y errores de patrón (GC_VERIF_TEMP_PATRON).
    acciones: async () => (await apiClient.get(`${BASE}/acciones`)).data.data as AccionesVerifTemp,
    obtener: async (id: number) => (await apiClient.get(`${BASE}/${id}`)).data.data as VerificacionDetalle,
    crear: async (body: { id_equipo: number; fecha: string; periodo: string }) =>
        (await apiClient.post(BASE, body)).data.data as { id_verificacion: number },
    crearLote: async (body: { ids_equipo: number[]; fecha: string; periodo: string }) =>
        (await apiClient.post(`${BASE}/lote`, body)).data.data as { creadas: number; ids: number[]; omitidas: { id_equipo: number; motivo: string }[] },
    actualizar: async (id: number, body: Partial<{ fecha_verificacion: string; maxima_division: string; id_patron: number; lecturas: LecturasTemp; observacion: string; id_muestreador: number | null; patron_antecedentes: AntecedentesPatron }>) =>
        (await apiClient.put(`${BASE}/${id}`, body)).data.data as VerificacionDetalle,
    enviarFirma: async (id: number) => (await apiClient.post(`${BASE}/${id}/enviar-firma`)).data.data as VerificacionDetalle,
    volverBorrador: async (id: number) => (await apiClient.post(`${BASE}/${id}/volver-borrador`)).data.data as VerificacionDetalle,
    firmar: async (id: number, body: { id_muestreador: number; firma?: string; usar_firma_registrada?: boolean }) =>
        (await apiClient.post(`${BASE}/${id}/firmar`, body)).data.data as VerificacionDetalle,
    // Firma de quien REALIZA la verificación (el usuario responsable): queda "pendiente validación técnica" y se aplica al equipo.
    firmarResponsable: async (id: number, body: { firma?: string; usar_firma_perfil?: boolean }) =>
        (await apiClient.post(`${BASE}/${id}/firmar-responsable`, body)).data.data as VerificacionDetalle,
    anular: async (id: number, motivo: string) => (await apiClient.post(`${BASE}/${id}/anular`, { motivo })).data,
    // Validación del Área Técnica: deja «Validada» una ficha que estaba «pendiente validación técnica».
    validarTecnica: async (id: number) => (await apiClient.post(`${BASE}/${id}/validar-tecnica`)).data.data as VerificacionDetalle,
    // V°B° de Gestión de Calidad: se aplica al equipo. Rechazo: queda rechazada y se crea otra en borrador.
    darVobo: async (id: number) => (await apiClient.post(`${BASE}/${id}/vobo`)).data.data as VerificacionDetalle,
    rechazar: async (id: number, motivo: string) =>
        (await apiClient.post(`${BASE}/${id}/rechazar`, { motivo })).data.data as { id_verificacion: number; id_verificacion_nueva: number },
    // Solo fichas en borrador: se borran del todo.
    eliminar: async (id: number) => (await apiClient.delete(`${BASE}/${id}`)).data,
    // Firma registrada del muestreador (imagen), para mostrarla antes de usarla.
    firmaRegistrada: async (idMuestreador: number) =>
        (await apiClient.get(`${BASE}/muestreadores/${idMuestreador}/firma`)).data.data as { id_muestreador: number; nombre_muestreador: string; firma: string | null },
    // Firma desde el celular: genera el QR (enlace de un solo uso, 15 minutos).
    iniciarFirmaRemota: async (id: number, id_muestreador: number) =>
        (await apiClient.post(`${BASE}/${id}/firma-remota`, { id_muestreador })).data.data as { token: string; url: string; qr: string; expira: string },
    estadoFirmaRemota: async (id: number, token: string) =>
        (await apiClient.get(`${BASE}/${id}/firma-remota/${token}`)).data.data as { estado: 'pendiente' | 'firmado'; registrada?: boolean; firma?: string; expira?: string },
    // Exporta a Excel las verificaciones del periodo elegido (con su estado y todo lo correspondiente) y las descarga.
    exportarPeriodo: async (periodo: string) => {
        const res = await apiClient.get(`${BASE}/export`, { params: { periodo }, responseType: 'blob' });
        const cd = String(res.headers['content-disposition'] || '');
        const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd);
        const nombre = m ? decodeURIComponent(m[1]) : `Verificaciones Intermedias T° - ${periodo}.xlsx`;
        const url = URL.createObjectURL(res.data as Blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = nombre;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    // El PDF va con token: se baja como blob y se muestra con una url local.
    pdfUrl: async (id: number) => {
        const res = await apiClient.get(`${BASE}/${id}/pdf`, { responseType: 'blob' });
        return URL.createObjectURL(res.data as Blob);
    },
};
