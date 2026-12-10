// Convierte el historial de una ficha en eventos cortos y legibles (sin textos automáticos ni repeticiones).
export type Tono = 'ok' | 'mal' | 'neutro';

export interface TimelineEvent {
    id: string;
    date: Date;
    user: string;
    /** Título corto: qué pasó y quién lo hizo (Comercial, Técnica, Coordinación). */
    titulo: string;
    /** Solo lo que escribió una persona; los textos automáticos del sistema no se muestran. */
    comentario?: string;
    /** Estado en el que quedó la ficha, solo si cambió. */
    estado?: string;
    tono: Tono;
    /** Se usa para unir una edición con su reenvío a Técnica. */
    clave: 'edicion' | 'reenvio' | 'otro';
}


// Línea de tiempo = solo los hitos del recorrido de la ficha. Lo que no esté aquí no se muestra
// (grupos de visita, sincronización de equipos, notas al muestreador, etc.).
const HITOS: Record<string, { titulo: string; tono: Tono }> = {
    CREACION_FICHA: { titulo: 'Ficha creada', tono: 'neutro' },
    CREACION: { titulo: 'Ficha creada', tono: 'neutro' },
    CREAR: { titulo: 'Ficha creada', tono: 'neutro' },
    CREADA: { titulo: 'Ficha creada', tono: 'neutro' },
    'FICHA CREADA': { titulo: 'Ficha creada', tono: 'neutro' },
    APROBACION_TECNICA: { titulo: 'Aprobada por Técnica · pasa a Coordinación', tono: 'ok' },
    RECHAZO_TECNICA: { titulo: 'Rechazada por Técnica · vuelve a Comercial', tono: 'mal' },
    APROBACION_COORDINACION: { titulo: 'Aprobada por Coordinación · lista para agendar', tono: 'ok' },
    RECHAZO_COORDINACION: { titulo: 'Rechazada por Coordinación · vuelve a Comercial', tono: 'mal' },
    EDICION_POR_AREA_COMERCIAL: { titulo: 'Ficha editada', tono: 'neutro' },
    EDICION_COMERCIAL: { titulo: 'Ficha editada', tono: 'neutro' },
    EDICION_PUNTO: { titulo: 'Ficha editada', tono: 'neutro' },
    EDICION_OBSERVACION: { titulo: 'Ficha editada', tono: 'neutro' },
    EDITAR: { titulo: 'Ficha editada', tono: 'neutro' },
    REENVIO_A_TECNICA: { titulo: 'Ficha editada · vuelve a Técnica', tono: 'neutro' },
    // Estos tres se aclaran más abajo según lo que quedó definido (fecha y/o responsable).
    ASIGNACION_MASIVA: { titulo: 'Agendada por Coordinación', tono: 'neutro' },
    ASIGNACION_MUESTREO: { titulo: 'Agendada y con responsable asignado', tono: 'neutro' },
    ASIGNACION_MUESTREADOR: { titulo: 'Agendada por Coordinación', tono: 'neutro' },
    DESASIGNACION_MUESTREO: { titulo: 'Sin agenda ni responsable · vuelve a Coordinación', tono: 'neutro' },
    CANCELACION_FICHA: { titulo: 'Ficha cancelada', tono: 'mal' },
    CANCELACION_MUESTREO: { titulo: 'Muestreo cancelado por Coordinación', tono: 'mal' },
    CANCELAR: { titulo: 'Ficha cancelada', tono: 'mal' },
    ANULAR: { titulo: 'Ficha cancelada', tono: 'mal' },
};

// Textos que genera el sistema: no son un comentario de nadie y solo agregan ruido.
const TEXTOS_DEL_SISTEMA = [
    /^sin observaciones\.?$/i,
    /^no aplica\.?$/i,
    /^edici[oó]n de la visita/i,
    /^visita editada/i,
    /^se (quitaron|agregaron) puntos/i,
    /^puntos de la visita editados/i,
    /^asignaci[oó]n en bloque/i,
    /^ficha agrupada como punto/i,
    /^edici[oó]n del punto de la visita/i,
    /^ficha \d+ asignaci[oó]n de muestreo/i,
];
const esTextoDelSistema = (t: string) => !t.trim() || TEXTOS_DEL_SISTEMA.some((r) => r.test(t.trim()));

const claveDe = (accion: string): TimelineEvent['clave'] => {
    const a = accion.toUpperCase();
    if (a === 'REENVIO_A_TECNICA') return 'reenvio';
    if (a.startsWith('EDICION') || a === 'EDITAR') return 'edicion';
    return 'otro';
};

// Convierte una fila del historial en un hito, o null si no es parte del recorrido de la ficha.
const aEvento = (item: any, idx: number): TimelineEvent | null => {
    const accion = String(item.accion || '');
    const a = accion.toUpperCase();
    const hito = HITOS[a];
    if (!hito) return null;
    let obs = String(item.observacion || '').trim();
    let titulo = hito.titulo;

    // Agendamiento: la marca [agenda:FR] la escribe el sistema (F = fecha, R = responsable)
    const marca = /^\[agenda:([FR]*)\]\s*/i.exec(obs);
    if (marca) {
        obs = obs.slice(marca[0].length).trim();
        const f = /F/i.test(marca[1]); const r = /R/i.test(marca[1]);
        titulo = f && r ? 'Agendada y con responsable asignado'
            : f ? 'Agendada · pendiente de asignar responsable'
            : r ? 'Responsable asignado · pendiente de agendar' : 'Agendada por Coordinación';
    }
    // Asignación individual: solo cuenta lo que escribió la persona después de «Obs:»
    if (a === 'ASIGNACION_MUESTREO') { const m = /Obs:\s*([\s\S]*)$/i.exec(obs); obs = m ? m[1].trim() : ''; }

    return {
        id: `hist-${item.id_historial || idx}`,
        date: new Date(item.fecha),
        user: item.nombre_real || item.nombre_usuario || 'Sistema',
        titulo, tono: hito.tono, clave: claveDe(accion),
        comentario: esTextoDelSistema(obs) ? undefined : obs,
    };
};

// Una edición de Comercial y su reenvío a Técnica son un solo hecho para quien lee: se unen en un evento.
const unirEdiciones = (eventos: TimelineEvent[]): TimelineEvent[] => {
    const salida: TimelineEvent[] = [];
    for (const e of eventos) {
        const previo = salida[salida.length - 1];
        const juntos = previo && previo.user === e.user && Math.abs(e.date.getTime() - previo.date.getTime()) <= 3 * 60 * 1000
            && ((previo.clave === 'edicion' && e.clave === 'reenvio') || (previo.clave === 'reenvio' && e.clave === 'edicion'));
        if (juntos) {
            previo.titulo = 'Ficha editada · vuelve a Técnica';
            previo.estado = e.estado || previo.estado;
            // Si los dos traen un comentario de una persona y son distintos, se muestran ambos (nunca se pierde uno).
            previo.comentario = previo.comentario && e.comentario && previo.comentario !== e.comentario
                ? `${previo.comentario}\n${e.comentario}` : (previo.comentario || e.comentario);
            previo.clave = 'otro';
        } else salida.push({ ...e });
    }
    return salida;
};

export const fechaCorta = (d: Date) => {
    const dos = (n: number) => String(n).padStart(2, '0');
    const anio = d.getFullYear() !== new Date().getFullYear() ? `-${d.getFullYear()}` : '';
    return `${dos(d.getDate())}-${dos(d.getMonth() + 1)}${anio} · ${dos(d.getHours())}:${dos(d.getMinutes())}`;
};

export interface DatosCreacion { date: string; user: string; observation: string }

/** Historial crudo de la base → eventos para la línea de tiempo, del más antiguo al más nuevo. */
export const construirEventos = (items: any[], creationData?: DatosCreacion): TimelineEvent[] => {
    const lista = (items || []).map(aEvento).filter((e): e is TimelineEvent => e !== null);
    // Si la creación no quedó en el historial, se arma con los datos de la ficha
    if (!lista.some((e) => e.titulo === 'Ficha creada') && creationData) {
        lista.push({
            id: 'synth-creation', date: new Date(creationData.date), user: creationData.user || 'Desconocido',
            titulo: 'Ficha creada', tono: 'neutro', clave: 'otro',
            comentario: esTextoDelSistema(creationData.observation || '') ? undefined : creationData.observation,
        });
    }
    lista.sort((a, b) => a.date.getTime() - b.date.getTime());
    return unirEdiciones(lista);
};

export interface NotaMuestreador { id: string; date: Date; user: string; area: string; texto: string }

/** Observaciones que Técnica o Coordinación dejaron para el muestreador (van aparte de la línea de tiempo). */
export const notasParaMuestreador = (items: any[]): NotaMuestreador[] => {
    const notas: NotaMuestreador[] = [];
    (items || []).forEach((item, idx) => {
        if (String(item.accion || '').toUpperCase() !== 'OBSERVACION_MUESTREADOR') return;
        const obs = String(item.observacion || '').trim();
        const m = /agregada por (el [ÁA]rea T[eé]cnica|Coordinaci[oó]n):\s*([\s\S]*)$/i.exec(obs);
        const texto = (m ? m[2] : obs).trim();
        if (esTextoDelSistema(texto)) return;
        notas.push({
            id: `nota-${item.id_historial || idx}`, date: new Date(item.fecha), user: item.nombre_real || item.nombre_usuario || 'Sistema',
            area: m && /t[eé]cnica/i.test(m[1]) ? 'Técnica' : m ? 'Coordinación' : '', texto,
        });
    });
    return notas.sort((a, b) => a.date.getTime() - b.date.getTime());
};
