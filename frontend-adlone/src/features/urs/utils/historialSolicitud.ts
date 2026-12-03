// Historial de acciones de una solicitud: cambios de estado (mensajes del sistema) y derivaciones, con la misma forma y en orden de fecha.

export type TipoAccion = 'aceptada' | 'rechazada' | 'revision' | 'realizada' | 'cancelada' | 'pendiente' | 'derivada' | 'estado' | 'nota';

export interface EntradaHistorial {
    fecha: string;
    usuario: string;
    tipo: TipoAccion;
    /** Lo que hizo, a continuación del nombre: «rechazó la solicitud». */
    accion: string;
    /** Observación o motivo escrito por la persona, tal como lo escribió. */
    detalle: string;
}

const ESTADOS: Record<string, { tipo: TipoAccion; accion: string }> = {
    PENDIENTE: { tipo: 'pendiente', accion: 'dejó la solicitud pendiente' },
    EN_REVISION: { tipo: 'revision', accion: 'puso la solicitud en revisión' },
    ACEPTADA: { tipo: 'aceptada', accion: 'aceptó la solicitud' },
    RECHAZADA: { tipo: 'rechazada', accion: 'rechazó la solicitud' },
    REALIZADA: { tipo: 'realizada', accion: 'marcó la solicitud como realizada' },
    CANCELADA: { tipo: 'cancelada', accion: 'canceló la solicitud' },
};

// El estado va antes del primer «:»; la observación es todo lo que sigue, con sus saltos de línea.
const CAMBIO_DE_ESTADO = /^\s*Cambio de estado a ([^:\n]+?)\s*(?::([\s\S]*))?$/i;

export const leerMensajeDeSistema = (mensaje: string): Pick<EntradaHistorial, 'tipo' | 'accion' | 'detalle'> => {
    const texto = String(mensaje ?? '');
    const cambio = CAMBIO_DE_ESTADO.exec(texto);
    // Otros avisos del sistema (por ejemplo, el resultado de anular un muestreo) se muestran completos.
    if (!cambio) return { tipo: 'nota', accion: 'registró un aviso', detalle: texto.trim() };
    const estado = cambio[1].trim().toUpperCase().replace(/\s+/g, '_');
    const conocido = ESTADOS[estado];
    return {
        tipo: conocido?.tipo ?? 'estado',
        accion: conocido?.accion ?? `cambió el estado a ${cambio[1].trim()}`,
        detalle: (cambio[2] ?? '').trim(),
    };
};

const sinMarcaDeRol = (texto: string) => texto.replace(/\[ROL\]\s*/gi, '').trim();

export const historialDeSolicitud = (solicitud: any): EntradaHistorial[] => {
    if (!solicitud) return [];
    const entradas: EntradaHistorial[] = [];
    (solicitud.conversacion || []).forEach((m: any) => {
        if (m.es_sistema) entradas.push({ fecha: m.fecha, usuario: m.nombre_usuario || 'Sistema', ...leerMensajeDeSistema(m.mensaje) });
    });
    (solicitud.historial_derivaciones || []).forEach((d: any) => {
        const destino = sinMarcaDeRol(String(d.usuario_destino || d.rol_destino || d.area_destino || ''));
        entradas.push({
            fecha: d.fecha,
            usuario: d.usuario_origen || 'Sistema',
            tipo: 'derivada',
            accion: destino ? `derivó la solicitud a ${destino}` : 'derivó la solicitud',
            detalle: String(d.motivo || '').trim(),
        });
    });
    return entradas.sort((a, b) => new Date(a.fecha).getTime() - new Date(b.fecha).getTime());
};

/** «01-12-2026 16:31», en la hora del equipo de quien mira. */
export const fechaHoraHistorial = (valor: string): string => {
    const f = new Date(valor);
    if (Number.isNaN(f.getTime())) return '';
    const dos = (n: number) => String(n).padStart(2, '0');
    return `${dos(f.getDate())}-${dos(f.getMonth() + 1)}-${f.getFullYear()} ${dos(f.getHours())}:${dos(f.getMinutes())}`;
};

/**
 * Presenta un valor guardado como código («TRASPASO_EQUIPO» → «Traspaso Equipo»). Solo se reformatea si son mayúsculas, espacios y «_»: un texto con
 * minúsculas lo escribió una persona («Gestión» quedaba «GestióN») y uno con números o puntos es el código de un equipo («MCA.41/MA.PM»).
 */
export const presentarCodigo = (valor: string): string => {
    const texto = String(valor).trim();
    if (!/^[\p{Lu}_ ]+$/u.test(texto)) return texto;
    return texto
        .replace(/_/g, ' ')
        .toLowerCase()
        .replace(/(^|\s)(\p{L})/gu, (_, antes, letra) => antes + letra.toUpperCase())
        .replace(/(?<=\s)(De|Del|Y|En|A)(?=\s|$)/g, (palabra) => palabra.toLowerCase());
};
