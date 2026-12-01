// Reglas del historial de fichas de entrega que ve en ADL SAMPLING quien recibe el equipo, y las advertencias antes de enviar una a firmar.
// Sin consultas: las usa fichaFirma.service.js.

export const FIRMO_EN_PERSONA = 'Firmó en persona';

/** Estado de la ficha para quien recibe; null = todavía la tiene «Por firmar». */
export const estadoParaQuienRecibe = (estadoFicha, recibe) => {
    if (recibe.estado === 'RECHAZADA') return 'RECHAZADO';
    if (estadoFicha === 'CANCELADA') return 'CANCELADO';
    if (estadoFicha === 'COMPLETA') return 'COMPLETO';
    return recibe.estado === 'PENDIENTE' ? null : 'EN_ESPERA';
};

/** Puede abrir el documento salvo que se haya cancelado la petición antes de que respondiera. */
export const puedeVerQuienRecibe = (recibe) => !!recibe && (recibe.estado !== 'ANULADA' || recibe.motivo === FIRMO_EN_PERSONA);

const TEXTO_ROL = { ENTREGA: 'Responsable de entrega', RESPONSABLE_AREA: 'Responsable de área' };

const pasoDeRecibe = (recibe) => {
    const firmo = recibe.estado === 'ACEPTADA' || (recibe.estado === 'ANULADA' && recibe.motivo === FIRMO_EN_PERSONA);
    const estado = firmo ? 'HECHO' : recibe.estado === 'RECHAZADA' ? 'RECHAZADO' : 'PENDIENTE';
    return { texto: 'Recibe el equipo', nombre: recibe.nombre, estado, fecha: estado === 'PENDIENTE' ? null : recibe.fecha_respuesta || null };
};

/** Enviado → quien recibe → responsables. Las fechas llegan ya como texto «aaaa-mm-dd hh:mm». */
export const pasosDeEntrega = (ficha, firmantes, recibe) => [
    { texto: 'Enviado', nombre: ficha.nombre_crea || null, estado: 'HECHO', fecha: ficha.fecha_creacion || null },
    pasoDeRecibe(recibe),
    ...firmantes.map((f) => ({
        texto: TEXTO_ROL[f.rol] || f.rol, nombre: f.nombre, estado: f.estado === 'FIRMADA' ? 'HECHO' : 'PENDIENTE', fecha: f.estado === 'FIRMADA' ? f.fecha_firma || null : null,
    })),
];

export const faltanPorFirmar = (firmantes) => [...new Set(firmantes.filter((f) => f.estado === 'PENDIENTE').map((f) => f.nombre))];

const normalizar = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const conGuiones = (ymd) => ymd.split('-').reverse().join('-');

/** Motivos para revisar un equipo antes de pedir que alguien firme que lo recibe. `hoy` y `siguiente_verificacion` como «aaaa-mm-dd». */
export const advertenciasDeEquipo = (equipo, responsable, hoy) => {
    if (!equipo) return [];
    const avisos = [];
    const estado = String(equipo.Estado || '').trim();
    if (estado && normalizar(estado) !== 'operativo') avisos.push(`El equipo figura como «${estado}».`);
    if (String(equipo.habilitado || '').trim().toUpperCase() === 'N') avisos.push('El equipo está deshabilitado.');
    const siguiente = String(equipo.siguiente_verificacion || '');
    if (equipo.modalidad_control !== 'SIN_VENCIMIENTO' && siguiente && siguiente < hoy) avisos.push(`Su verificación venció el ${conGuiones(siguiente)}.`);
    const recibe = String(responsable || '').trim();
    if (recibe) {
        const asignado = String(equipo.nombre_asignado || '').trim();
        const sinFirma = 'No se le podrá pedir la firma en ADL SAMPLING.';
        if (!asignado) avisos.push(`El equipo no tiene a nadie asignado en el sistema. ${sinFirma}`);
        else if (normalizar(asignado) !== normalizar(recibe)) avisos.push(`En el sistema el equipo está asignado a ${asignado}, no a ${recibe}. ${sinFirma}`);
    }
    return avisos;
};

/**
 * La «Fecha» bajo el responsable de área en una ficha enviada a firmar: la escrita en el formulario; si no, el día en que firma (`hoy` mientras está
 * firmando); y en blanco mientras no haya firmado. Devuelve solo lo que hay que sobrescribir en los datos de la ficha.
 */
export const fechaDeArea = (datos, area, hoy = null) => {
    if (datos.fecha_area) return {};
    if (area?.estado === 'FIRMADA' && area.fecha_firma) return { fecha_area: new Date(area.fecha_firma).toISOString().slice(0, 10) };
    if (hoy) return { fecha_area: hoy };
    return { fecha_area: '', area_por_firmar: true };
};
